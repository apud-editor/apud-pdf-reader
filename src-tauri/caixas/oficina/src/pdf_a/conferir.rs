//! A conferência: o leitor só diz que um arquivo é PDF/A depois de passar por aqui. As regras são as do PDF/A-2b (ISO
//! 19005-2), com os números do veraPDF, e os testes provam que os dois dizem o mesmo de centenas de PDFs. O que não se
//! entende conta como defeito: dizer que é sem ser faz a pessoa perder o prazo.

mod arquivo;
mod assinaturas;
mod bruto;
pub mod desenhos;
pub mod ficha;
pub mod letras;
pub mod objetos;
pub mod ordens;
pub mod resto;
pub mod tipos;
pub mod xml;

use crate::cobrir::limpo::nome;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Document, LoadOptions, Object, ObjectId};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Falta {
    /// O número da regra no PDF/A, ou uma palavra quando o defeito é não se entender.
    pub regra: &'static str,
    /// Contada a partir de zero. `None`: é do arquivo todo.
    pub pagina: Option<usize>,
    /// Está numa anotação ou num campo, e não no desenho da página.
    pub na_anotacao: bool,
}

/// O que se achou até agora, e onde se está olhando.
#[derive(Default)]
pub struct Olhar {
    faltas: BTreeSet<Falta>,
    pub pagina: Option<usize>,
    pub na_anotacao: bool,
    /// Os números dos pacotes de objetos miúdos.
    pacotes: BTreeSet<u32>,
}

impl Olhar {
    pub fn falta(&mut self, regra: &'static str) {
        self.faltas.insert(Falta { regra, pagina: self.pagina, na_anotacao: self.na_anotacao });
    }

    fn se(&mut self, errado: bool, regra: &'static str) {
        if errado {
            self.falta(regra);
        }
    }
}

/// As regras que este pedaço de desenho quebra pelo jeito de se escrever.
pub fn defeitos(b: &[u8]) -> impl Iterator<Item = &'static str> + '_ {
    bruto::Bruto { b, i: 0 }.filter_map(|p| bruto::defeito(&p))
}

/// Os anexos também têm de ser PDF/A, e podem ter anexos.
const ANEXOS_DENTRO_DE_ANEXOS: usize = 3;

/// O que falta para este arquivo ser um PDF/A-2b. Vazio: ele é.
pub fn conferir(bytes: &[u8]) -> Vec<Falta> {
    ate(bytes, ANEXOS_DENTRO_DE_ANEXOS)
}

fn ate(bytes: &[u8], fundo: usize) -> Vec<Falta> {
    let mut o = Olhar::default();
    // Sem consertar nada: o que uma biblioteca adivinha, outra pode não adivinhar.
    match Document::load_mem_with_options(bytes, LoadOptions { strict: true, ..LoadOptions::default() }) {
        Ok(pdf) => {
            arquivo::conferir(&mut o, bytes, &pdf);
            // De um arquivo cifrado não se lê o resto.
            if pdf.encryption_state.is_none() && !pdf.trailer.has(b"Encrypt") {
                por_dentro(&mut o, bytes, &Inteiro::como_esta(pdf), fundo);
            }
        }
        Err(_) => o.falta("não abre"),
    }
    o.faltas.into_iter().collect()
}

fn por_dentro(o: &mut Olhar, bytes: &[u8], pdf: &Inteiro, fundo: usize) {
    let Some(catalogo) = pdf.catalogo() else { return o.falta("não abre") };
    if pdf.paginas().is_empty() || !arvore(pdf, catalogo) {
        o.falta("não abre");
    }
    objetos::conferir(o, pdf, fundo);
    ficha::conferir(o, pdf, catalogo);
    resto::catalogo(o, bytes, pdf, catalogo);
    let mut d = desenhos::Desenhos::novo(pdf, catalogo, o);
    for i in 0..pdf.paginas().len() {
        d.pagina(i);
    }
    d.letras();
}

/// A lista de páginas só tem páginas e outras listas, cada uma no seu lugar, com quem a chama e com quantas são.
pub fn arvore(pdf: &Inteiro, catalogo: &Dictionary) -> bool {
    let Ok(Object::Reference(raiz)) = catalogo.get(b"Pages") else { return false };
    let (mut por_ver, mut vistas, mut folhas, mut ordem) = (vec![(*raiz, None)], BTreeSet::new(), Vec::new(), Vec::new());
    while let Some((id, mae)) = por_ver.pop() {
        let Some(Object::Dictionary(d)) = pdf.objetos().get(&id).filter(|_| vistas.insert(id)) else { return false };
        if d.get(b"Parent").ok().map(|m| m.as_reference().ok()) != mae.map(Some) {
            return false;
        }
        let quantas = match (nome(pdf, d, "Type"), pdf.campo(d, "Kids")) {
            (b"Page", None) => {
                folhas.push(id);
                Some(1)
            }
            (b"Pages", Some(Object::Array(v))) => {
                let filhas: Option<Vec<_>> = v.iter().rev().map(|o| Some((o.as_reference().ok()?, Some(id)))).collect();
                let Some(filhas) = filhas else { return false };
                por_ver.extend(filhas);
                pdf.campo(d, "Count").and_then(|n| n.as_i64().ok())
            }
            _ => return false,
        };
        ordem.push((id, mae, quantas));
    }
    // De baixo para cima, a conta de cada lista tem de bater.
    let mut achadas: BTreeMap<ObjectId, i64> = folhas.iter().map(|f| (*f, 1)).collect();
    let bate = ordem.into_iter().rev().all(|(id, mae, dita)| {
        let n = achadas.get(&id).copied().unwrap_or(0);
        if let Some(m) = mae {
            *achadas.entry(m).or_default() += n;
        }
        dita == Some(n)
    });
    bate && folhas == pdf.paginas()
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::io::{Cursor, Read};
    use std::path::Path;

    /// Aqui a nossa é mais dura que ele, de propósito: na dúvida, não é.
    const MAIS_DURA: [&str; 7] = [
        // Um número escrito como texto, e uma ordem com um número a mais: cada leitor entende de um jeito.
        "um-defeito/acaso-bits-como-texto.pdf",
        "um-defeito/acaso-ordem-com-numero-a-mais.pdf",
        // Um mapa que manda usar outro mapa, escrito ali mesmo.
        "um-defeito/composta-mapa-dentro-usa.pdf",
        // Uma ficha com letras que não são do alfabeto que ela diz usar.
        "um-defeito/ficha-latin-1.pdf",
        // Dois espaços onde a norma pede um.
        "um-defeito/indice-com-dois-espacos.pdf",
        // Tinta de impressora numa máscara: ele não olha lá dentro.
        "um-defeito/mascara-macia-com-cmyk.pdf",
        // JavaScript guardado numa lista de nomes, sem ninguém que o chame.
        "um-defeito/nomes-js.pdf",
    ];

    /// O que o veraPDF, o validador de referência, diz de cada PDF de prova está em veraPDF.json
    /// (scripts/o-que-o-verapdf-diz.py). O que ele recusa não pode passar por aqui.
    #[test]
    fn diz_o_mesmo_que_o_verapdf() {
        let raiz = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let provas = raiz.join("testes/pdfs/pdf-a");
        let dele: BTreeMap<String, String> = serde_json::from_slice(&std::fs::read(provas.join("veraPDF.json")).unwrap()).unwrap();
        let mut fora = zip::ZipArchive::new(Cursor::new(std::fs::read(provas.join("um-defeito.zip")).unwrap())).unwrap();
        let mut dentro = Vec::new();
        fora.by_name("um-defeito.zip").unwrap().read_to_end(&mut dentro).unwrap();
        let mut dentro = zip::ZipArchive::new(Cursor::new(dentro)).unwrap();
        let mut todos = Vec::new();
        for (nome, regras) in &dele {
            let bytes = match nome.strip_prefix("um-defeito/") {
                Some(n) => {
                    let mut b = Vec::new();
                    dentro.by_name(n).unwrap().read_to_end(&mut b).unwrap();
                    b
                }
                // Outra parte pode ter tirado ou trocado o nome de um PDF que é dela.
                None => match std::fs::read(raiz.join(nome)) {
                    Ok(b) => b,
                    Err(_) if !nome.contains("/pdf-a/") => continue,
                    Err(e) => panic!("{nome}: {e}"),
                },
            };
            todos.push((nome, bytes, regras.is_empty()));
        }
        assert!(todos.len() > 600, "{}", todos.len());
        let ditos = crate::diminuir::em_paralelo(&todos, |(_, b, _)| Some(conferir(b)));
        let mut mais_dura = Vec::new();
        for ((nome, _, para_ele), nosso) in todos.iter().zip(ditos) {
            let nosso = nosso.unwrap_or_else(|| panic!("{nome}: caiu"));
            assert!(*para_ele || !nosso.is_empty(), "{nome}: o veraPDF recusa ({}), e aqui passou", dele[*nome]);
            if *para_ele && !nosso.is_empty() {
                mais_dura.push(&nome[..]);
            }
        }
        assert_eq!(mais_dura, MAIS_DURA);
    }
}
