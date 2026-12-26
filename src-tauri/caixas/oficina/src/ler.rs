//! Do PDF para a interface: todas as anotações do arquivo, as nossas e as dos outros programas.
//!
//! As nossas levam um dicionário só delas, `/APUDLeitor`, com o que o PDF não sabe guardar: o trecho grifado, os quadros
//! do trecho só comentado e a nota que é do PDF todo. O resto (cor, comentário, lugar) se lê dos campos que qualquer
//! programa entende, para valer o que a pessoa tiver mudado num deles.

use crate::documento::Documento;
use crate::folha::Folha;
use crate::{cores, datas, Anotacao, Cor, Quadro};
use lopdf::{decode_text_string, Dictionary, Object, ObjectId};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

pub const NOSSA: &str = "APUDLeitor";

const ESCONDIDA: i64 = 2; // Hidden
const SEM_VER: i64 = 32; // NoView

/// Uma anotação e onde ela está no arquivo.
#[derive(Debug, Clone)]
pub struct Achada {
    pub anotacao: Anotacao,
    /// A página em que está, a partir de zero.
    pub indice: usize,
    /// `None` quando ela está escrita dentro da própria lista da página, sem número.
    pub objeto: Option<ObjectId>,
    /// A posição na lista da página.
    pub posicao: usize,
    /// O código que ela teria sem o /NM. Uma anotação com o /NM repetido muda de código quando a outra some.
    pub outro_codigo: String,
}

impl Achada {
    pub fn atende_por(&self, id: &str) -> bool {
        self.anotacao.comum().id == id || self.outro_codigo == id
    }
}

/// A lista de anotações da página, como está escrita.
pub fn lista_da_pagina(doc: &Documento, indice: usize) -> Vec<Object> {
    match doc.pagina(indice).and_then(|p| doc.campo(p, "Annots")) {
        Some(Object::Array(v)) => v.clone(),
        _ => Vec::new(),
    }
}

/// Sem o trecho das que são de fora: esse só o PDFium sabe ler (`pedidos.rs`).
pub fn ler(doc: &Documento) -> Vec<Achada> {
    let mut achadas = Vec::new();
    let mut codigos = HashSet::new();
    let mut vistas = HashSet::new();
    for indice in 0..doc.paginas().len() {
        for (posicao, item) in lista_da_pagina(doc, indice).iter().enumerate() {
            let objeto = item.as_reference().ok();
            // A mesma página pode aparecer duas vezes no PDF; a anotação é uma só.
            if objeto.is_some_and(|o| !vistas.insert(o)) {
                continue;
            }
            let Some(Object::Dictionary(d)) = doc.seguir(item) else { continue };
            let outro_codigo = match objeto {
                Some((n, g)) => format!("fora-{n}-{g}"),
                None => sem_repetir(&codigos, format!("fora-p{}-{}", indice + 1, resumo(d))),
            };
            let nm = texto(doc, d, "NM");
            let id = if nm.is_empty() || codigos.contains(&nm) { outro_codigo.clone() } else { nm };
            let Some(anotacao) = entender(doc, d, indice as u32 + 1, id) else { continue };
            codigos.insert(anotacao.comum().id.to_string());
            achadas.push(Achada { anotacao, indice, objeto, posicao, outro_codigo });
        }
    }
    let primeiras = primeiras(a_quem_respondem(&achadas, |a| dicionario_de(doc, a)));
    for (i, primeira) in primeiras.into_iter().enumerate() {
        let quem = primeira.map(|p| achadas[p].anotacao.comum().id.to_string());
        achadas[i].anotacao.responder_a(quem);
    }
    achadas
}

/// Como ela está escrita no arquivo.
pub fn dicionario_de<'d>(doc: &'d Documento, a: &Achada) -> Option<&'d Dictionary> {
    match a.objeto {
        Some(o) => doc.objeto(o)?.as_dict().ok(),
        None => {
            let Some(Object::Array(lista)) = doc.campo(doc.pagina(a.indice)?, "Annots") else { return None };
            lista.get(a.posicao)?.as_dict().ok()
        }
    }
}

/// A posição da anotação a que cada uma responde. Só uma nota responde, e só a uma que também se mostra: a resposta a uma
/// escondida ou apagada é uma nota solta, para nunca sumir com ela.
pub fn a_quem_respondem<'d>(achadas: &[Achada], dicionario: impl Fn(&Achada) -> Option<&'d Dictionary>) -> Vec<Option<usize>> {
    let onde: HashMap<ObjectId, usize> = achadas.iter().enumerate().filter_map(|(i, a)| Some((a.objeto?, i))).collect();
    let de = |a: &Achada| {
        if !matches!(a.anotacao, Anotacao::Nota { .. }) {
            return None;
        }
        onde.get(&aponta_para(dicionario(a)?)?).copied()
    };
    achadas.iter().map(de).collect()
}

/// A que esta diz responder. Num grupo, o mesmo campo junta as partes de uma anotação só, e não é resposta.
pub fn aponta_para(d: &Dictionary) -> Option<ObjectId> {
    let grupo = matches!(d.get(b"RT"), Ok(Object::Name(n)) if n == b"Group");
    d.get(b"IRT").ok()?.as_reference().ok().filter(|_| !grupo)
}

/// Os objetos das que começaram uma conversa, pelo id: é por eles, e não pelo id, que se sabe se uma ligação é a mesma.
pub fn numeros_por_id(achadas: &[Achada]) -> HashMap<&str, ObjectId> {
    achadas.iter().filter_map(|a| Some((a.anotacao.comum().id, a.objeto?))).collect()
}

/// De cada uma, a que começou a conversa. Quem está numa volta sem fim (uma responde à outra, que responde à primeira)
/// não responde a ninguém.
pub fn primeiras(mut respondem: Vec<Option<usize>>) -> Vec<Option<usize>> {
    let mut vista_na_subida_de = vec![None; respondem.len()];
    for i in 0..respondem.len() {
        let mut aqui = i;
        while vista_na_subida_de[aqui].is_none() {
            vista_na_subida_de[aqui] = Some(i);
            match respondem[aqui] {
                Some(acima) => aqui = acima,
                None => break,
            }
        }
        if vista_na_subida_de[aqui] == Some(i) {
            // Voltou a uma desta mesma subida. Quem não responde a ninguém passa por aqui sem mudar.
            while let Some(acima) = respondem[aqui].take() {
                aqui = acima;
            }
        }
    }
    for i in 0..respondem.len() {
        let mut primeira = i;
        while let Some(acima) = respondem[primeira] {
            primeira = acima;
        }
        // Quem estava no caminho passa a apontar direto: uma conversa de milhares não se sobe duas vezes.
        let mut aqui = i;
        while let Some(acima) = respondem[aqui].filter(|_| aqui != primeira) {
            respondem[aqui] = Some(primeira);
            aqui = acima;
        }
    }
    respondem
}

fn sem_repetir(codigos: &HashSet<String>, codigo: String) -> String {
    if !codigos.contains(&codigo) {
        return codigo;
    }
    (2..).map(|n| format!("{codigo}-{n}")).find(|c| !codigos.contains(c)).unwrap_or(codigo)
}

fn resumo(d: &Dictionary) -> String {
    let mut bytes = Vec::new();
    let _ = lopdf::Writer::write_object(&mut bytes, &Object::Dictionary(d.clone()));
    Sha256::digest(&bytes)[..6].iter().map(|b| format!("{b:02x}")).collect()
}

/// O dicionário de uma anotação, na forma do contrato. `None` para o que não é anotação de leitura (links, campos de
/// formulário, sons…) e para o que está escondido.
pub fn entender(doc: &Documento, d: &Dictionary, pagina: u32, id: String) -> Option<Anotacao> {
    let subtipo = doc.campo(d, "Subtype")?.as_name().ok()?;
    let bandeiras = doc.campo(d, "F").and_then(|o| o.as_i64().ok()).unwrap_or(0);
    // "Aceita", "Rejeitada" e afins são respostas guardadas como se fossem notas.
    if bandeiras & (ESCONDIDA | SEM_VER) != 0 || d.has(b"StateModel") {
        return None;
    }
    let nossa = match doc.campo(d, NOSSA) {
        Some(Object::Dictionary(n)) => Some(n),
        _ => None,
    };
    let de_fora = match nossa {
        Some(n) => matches!(doc.campo(n, "DeFora"), Some(Object::Boolean(true))),
        None => true,
    };
    let autor = texto(doc, d, "T");
    let (m, c) = (datas::para_iso(&texto(doc, d, "M")), datas::para_iso(&texto(doc, d, "CreationDate")));
    let mudada_em = if m.is_empty() { c.clone() } else { m.clone() };
    let criada_em = if c.is_empty() { m } else { c };
    let comentario = texto(doc, d, "Contents");
    let quadro = numeros(doc, doc.campo(d, "Rect")).chunks_exact(4).next().map(ao_menos_um_ponto);
    let tipo = nossa.and_then(|n| doc.campo(n, "Tipo")).and_then(|o| o.as_name().ok());
    let trecho = nossa.map(|n| texto(doc, n, "Trecho")).unwrap_or_default();

    Some(match (tipo, subtipo) {
        // O trecho e a área só comentados: para os outros programas, uma nota ao lado.
        (Some(b"Grifo"), b"Text") => {
            let guardados = numeros(doc, nossa.and_then(|n| doc.campo(n, "Quadros")));
            let quadros = guardados.chunks_exact(4).filter_map(quadro_de_quatro).collect();
            Anotacao::Grifo { id, autor, criada_em, mudada_em, de_fora, pagina, cor: None, quadros, trecho, comentario }
        }
        (Some(b"Area"), b"Text") => {
            let quadro = nossa.and_then(|n| um_quadro(doc, doc.campo(n, "Quadro")))?;
            Anotacao::Area { id, autor, criada_em, mudada_em, de_fora, pagina, cor: None, quadro, comentario }
        }
        (_, b"Highlight") => {
            // Grifo sem cor escrita é amarelo em todos os leitores.
            let cor = cor(doc, d).and_then(cores::mais_parecida).or(Some(Cor::Amarelo));
            let quadros = quadros(doc, d, quadro);
            Anotacao::Grifo { id, autor, criada_em, mudada_em, de_fora, pagina, cor, quadros, trecho, comentario }
        }
        (_, b"Underline" | b"Squiggly" | b"StrikeOut") => {
            let quadros = quadros(doc, d, quadro);
            Anotacao::Sublinhado { id, autor, criada_em, mudada_em, de_fora, pagina, quadros, trecho, comentario }
        }
        (_, b"Square" | b"Circle" | b"Line" | b"Polygon" | b"PolyLine" | b"Ink" | b"Stamp" | b"Caret" | b"Redact") => {
            let cor = cor(doc, d).and_then(cores::mais_parecida);
            Anotacao::Area { id, autor, criada_em, mudada_em, de_fora, pagina, cor, quadro: quadro?, comentario }
        }
        (_, b"FreeText") => {
            let giro = giro_do_escrito(doc, d, de_fora).filter(|g| *g != giro_da_pagina(doc, pagina));
            Anotacao::Texto { id, autor, criada_em, mudada_em, de_fora, pagina, quadro: quadro?, texto: comentario, giro }
        }
        (_, b"Text" | b"FileAttachment") => {
            let do_pdf_todo = matches!(nossa.and_then(|n| doc.campo(n, "PdfTodo")), Some(Object::Boolean(true)));
            let pagina = (!do_pdf_todo).then_some(pagina);
            // A quem ela responde só se sabe com todas lidas (`ler`).
            Anotacao::Nota { id, autor, criada_em, mudada_em, de_fora, pagina, texto: comentario, responde_a: None }
        }
        _ => return None,
    })
}

pub fn giro_da_pagina(doc: &Documento, pagina: u32) -> i64 {
    (pagina as usize).checked_sub(1).and_then(|i| doc.pagina(i)).map_or(0, |p| Folha::de(doc, p).giro)
}

/// O nosso, sem nada escrito, foi feito numa página em pé. Do de outro programa, sem nada escrito, não se sabe.
fn giro_do_escrito(doc: &Documento, d: &Dictionary, de_fora: bool) -> Option<i64> {
    match doc.campo(d, "Rotate").and_then(|o| o.as_i64().ok()) {
        Some(g) => (g % 90 == 0).then(|| g.rem_euclid(360)),
        None => (!de_fora).then_some(0),
    }
}

pub fn texto(doc: &Documento, d: &Dictionary, chave: &str) -> String {
    d.get(chave.as_bytes()).map(|o| texto_de(doc, o)).unwrap_or_default()
}

pub fn texto_de(doc: &Documento, o: &Object) -> String {
    let Some(o @ Object::String(bytes, _)) = doc.seguir(o) else { return String::new() };
    let t = decode_text_string(o).unwrap_or_else(|_| bytes.iter().map(|b| *b as char).collect());
    arrumar(&t)
}

/// O PDF separa as linhas com `\r`; a interface, com `\n`. Os outros sinais invisíveis (que vêm junto num texto
/// copiado) não sobrevivem à ida e volta, e não fazem falta.
pub fn arrumar(t: &str) -> String {
    t.replace("\r\n", "\n").replace('\r', "\n").chars().filter(|c| matches!(c, '\n' | '\t') || !c.is_control()).collect()
}

fn numeros(doc: &Documento, o: Option<&Object>) -> Vec<f64> {
    let Some(Object::Array(v)) = o else { return Vec::new() };
    v.iter().filter_map(|n| doc.seguir(n)).filter_map(|n| n.as_float_f64().ok()).filter(|n| n.is_finite()).map(arredondar).collect()
}

/// Três casas: um milésimo de ponto não se vê, e o PDF guarda os números com pouca precisão.
pub fn arredondar(n: f64) -> f64 {
    (n * 1000.0).round() / 1000.0
}

pub fn um_quadro(doc: &Documento, o: Option<&Object>) -> Option<Quadro> {
    numeros(doc, o).chunks_exact(4).next().and_then(quadro_de_quatro)
}

fn quadro_de_quatro(v: &[f64]) -> Option<Quadro> {
    let q = Quadro { x1: v[0].min(v[2]), y1: v[1].min(v[3]), x2: v[0].max(v[2]), y2: v[1].max(v[3]) };
    (q.x1 < q.x2 && q.y1 < q.y2).then_some(q)
}

/// Uma linha reta de outro programa pode não ter altura nenhuma, e um quadro do contrato tem sempre.
fn ao_menos_um_ponto(v: &[f64]) -> Quadro {
    let (x1, y1) = (v[0].min(v[2]), v[1].min(v[3]));
    Quadro { x1, y1, x2: v[0].max(v[2]).max(x1 + 1.0), y2: v[1].max(v[3]).max(y1 + 1.0) }
}

/// Um quadro por linha. Cada um vem como quatro cantos, e cada programa os escreve numa ordem.
fn quadros(doc: &Documento, d: &Dictionary, inteiro: Option<Quadro>) -> Vec<Quadro> {
    let cantos = numeros(doc, doc.campo(d, "QuadPoints"));
    let v: Vec<_> = cantos
        .chunks_exact(8)
        .filter_map(|c| {
            let lado = |de: usize, f: fn(f64, f64) -> f64| c[de + 2..].iter().step_by(2).fold(c[de], |a, b| f(a, *b));
            quadro_de_quatro(&[lado(0, f64::min), lado(1, f64::min), lado(0, f64::max), lado(1, f64::max)])
        })
        .collect();
    if v.is_empty() { inteiro.into_iter().collect() } else { v }
}

fn cor(doc: &Documento, d: &Dictionary) -> Option<[f32; 3]> {
    let c: Vec<f32> = [doc.campo(d, "C"), doc.campo(d, "IC")]
        .into_iter()
        .map(|o| numeros(doc, o).iter().map(|n| *n as f32).collect::<Vec<_>>())
        .find(|v| !v.is_empty())?;
    match c[..] {
        [cinza] => Some([cinza; 3]),
        [r, g, b] => Some([r, g, b]),
        [c, m, y, k] => Some([c, m, y].map(|t| (1.0 - t) * (1.0 - k))),
        _ => None,
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn a_primeira_da_conversa() {
        // 0 ← 1 ← 2, e 3 também responde à 0.
        assert_eq!(primeiras(vec![None, Some(0), Some(1), Some(0)]), [None, Some(0), Some(0), Some(0)]);
        // Do fim para o começo dá no mesmo.
        assert_eq!(primeiras(vec![Some(1), Some(2), None]), [Some(2), Some(2), None]);
        assert_eq!(primeiras(vec![]), []);
    }

    #[test]
    fn a_volta_sem_fim_se_desfaz_e_quem_responde_a_ela_continua_respondendo() {
        assert_eq!(primeiras(vec![Some(1), Some(0)]), [None, None]);
        assert_eq!(primeiras(vec![Some(0)]), [None]);
        assert_eq!(primeiras(vec![Some(1), Some(2), Some(0), Some(1), Some(3)]), [None, None, None, Some(1), Some(1)]);
        assert_eq!(primeiras(vec![Some(3), Some(0), Some(1), Some(1)]), [None, None, Some(1), None]);
    }

    #[test]
    fn uma_conversa_enorme_nao_demora() {
        let n = 300_000;
        let fila: Vec<_> = (0..n).map(|i| (i + 1 < n).then_some(i + 1)).collect();
        assert!(primeiras(fila)[..n - 1].iter().all(|p| *p == Some(n - 1)));
        let volta: Vec<_> = (0..n).map(|i| Some((i + 1) % n)).collect();
        assert!(primeiras(volta).iter().all(Option::is_none));
    }
}
