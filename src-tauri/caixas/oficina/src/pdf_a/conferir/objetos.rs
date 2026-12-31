//! As regras que valem para qualquer objeto do arquivo, usado ou não.

use super::{tipos, Olhar};
use crate::cobrir::limpo::{aberto, inteiro, nome, texto};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, Stream};

/// Um nome escrito em UTF-8.
pub fn em_utf8(n: &[u8]) -> bool {
    std::str::from_utf8(n).is_ok()
}

/// O nome de uma letra. O veraPDF recusa o que só tem sinais do Latim com acento ("Hortaliça"), mesmo em UTF-8, e quem
/// recebe o arquivo costuma conferir com ele: aqui também não vale.
pub fn em_utf8_na_letra(n: &[u8]) -> bool {
    std::str::from_utf8(n).is_ok_and(|n| {
        let como_ele_ve: Vec<u8> = n.chars().map(|c| u8::try_from(c).unwrap_or(b'?')).collect();
        em_utf8(&como_ele_ve)
    })
}

/// O mesmo nome, só com letras que passam.
pub fn sem_acentos(n: &[u8]) -> Vec<u8> {
    let texto = std::str::from_utf8(n).map_or_else(|_| texto(n), str::to_string);
    texto.chars().map(|c| match c {
        'à'..='å' => 'a',
        'À'..='Å' => 'A',
        'ç' => 'c',
        'Ç' => 'C',
        'è'..='ë' => 'e',
        'È'..='Ë' => 'E',
        'ì'..='ï' => 'i',
        'Ì'..='Ï' => 'I',
        'ñ' => 'n',
        'Ñ' => 'N',
        'ò'..='ö' => 'o',
        'Ò'..='Ö' => 'O',
        'ù'..='ü' => 'u',
        'Ù'..='Ü' => 'U',
        c if c.is_ascii() => c,
        _ => '_',
    } as u8).collect()
}

/// As compressões que o PDF/A aceita.
pub const FILTROS: [&[u8]; 8] = [b"ASCIIHexDecode", b"ASCII85Decode", b"FlateDecode", b"RunLengthDecode", b"CCITTFaxDecode", b"JBIG2Decode", b"DCTDecode", b"JPXDecode"];

pub fn conferir(o: &mut Olhar, pdf: &Inteiro, fundo: usize) {
    for objeto in pdf.objetos().values() {
        match objeto {
            Object::Stream(s) => {
                fluxo(o, pdf, s);
                dentro(o, pdf, objeto, fundo);
            }
            _ => dentro(o, pdf, objeto, fundo),
        }
    }
}

fn fluxo(o: &mut Olhar, pdf: &Inteiro, s: &Stream) {
    let d = &s.dict;
    // Num pedaço de anexo ou de letra, "F" não quer dizer isto; mas nenhum deles é um "Filespec".
    o.se(d.has(b"F") || d.has(b"FFilter") || d.has(b"FDecodeParms"), "6.1.7.1-3");
    // De uma figura cortada, os leitores mostram o que veio. Do resto, cada um entende uma coisa.
    o.se(nome(pdf, d, "Subtype") != b"Image" && !inteiro(pdf, s), "cortado");
    let (filtros, parametros) = (lista(pdf, d, "Filter"), lista(pdf, d, "DecodeParms"));
    for (i, f) in filtros.iter().enumerate() {
        let f = f.as_name().unwrap_or_default();
        let da_cifra = f == b"Crypt" && parametros.get(i).and_then(|p| p.as_dict().ok()).is_none_or(|p| matches!(nome(pdf, p, "Name"), b"" | b"Identity"));
        o.se(!FILTROS.contains(&f) && !da_cifra, "6.1.7.2-1");
    }
}

fn lista<'a>(pdf: &'a Inteiro, d: &'a Dictionary, chave: &str) -> Vec<&'a Object> {
    match pdf.campo(d, chave) {
        Some(Object::Array(v)) => v.iter().filter_map(|o| pdf.seguir(o)).collect(),
        Some(o) => vec![o],
        None => Vec::new(),
    }
}

fn dentro(o: &mut Olhar, pdf: &Inteiro, objeto: &Object, fundo: usize) {
    let d = match objeto {
        Object::Dictionary(d) => d,
        Object::Stream(s) => &s.dict,
        Object::Array(v) => return v.iter().for_each(|x| dentro(o, pdf, x, fundo)),
        _ => return,
    };
    d.iter().for_each(|(_, x)| dentro(o, pdf, x, fundo));
    o.se(tipos::trocados(pdf, d, false).next().is_some(), "tipo");
    // Só estes nomes se escrevem em UTF-8 por obrigação: os das letras, os das tintas e os da estrutura.
    for chave in ["BaseFont", "FontName"] {
        o.se(!em_utf8_na_letra(nome(pdf, d, chave)), "6.1.8-1");
    }
    if nome(pdf, d, "Type") == b"StructElem" {
        o.se(!em_utf8(nome(pdf, d, "S")), "6.1.8-1");
    }
    if let Some(m) = pdf.dicionario(d, "RoleMap") {
        o.se(m.iter().any(|(c, v)| !em_utf8(c) || !em_utf8(v.as_name().unwrap_or_default())), "6.1.8-1");
    }
    if d.has(b"EF") {
        o.se(!d.has(b"F") || !d.has(b"UF"), "6.8-2");
        for (_, f) in pdf.dicionario(d, "EF").into_iter().flatten() {
            let Some(Object::Stream(s)) = pdf.seguir(f) else { continue };
            let bom = fundo > 0 && aberto(pdf, s).is_some_and(|b| super::ate(&b, fundo - 1).is_empty());
            o.se(!bom, "6.8-5");
        }
    }
}
