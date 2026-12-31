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
pub mod resto;
pub mod xml;

use crate::inteiro::Inteiro;
use lopdf::Document;
use std::collections::BTreeSet;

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
    /// O número da norma: 2 ou, num PDF que diz ser o PDF/A-3, 3.
    parte: u8,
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
    match Document::load_mem(bytes) {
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
    if pdf.paginas().is_empty() {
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

#[cfg(test)]
mod testes {
    use super::*;

    /// Confere os arquivos da variável CONFERIR, um por linha, como o veraPDF os diz: para comparar os dois à mão.
    #[test]
    #[ignore = "à mão"]
    fn conferir_estes() {
        let lista = std::fs::read_to_string(std::env::var("CONFERIR").unwrap()).unwrap();
        let mut saida = String::new();
        for caminho in lista.lines() {
            let faltas = conferir(&std::fs::read(caminho).unwrap());
            let regras: BTreeSet<_> = faltas.iter().map(|f| f.regra).collect();
            saida += &format!("{caminho}\t{}\n", regras.into_iter().collect::<Vec<_>>().join(" "));
        }
        std::fs::write(std::env::var("SAIDA").unwrap(), saida).unwrap();
    }
}
