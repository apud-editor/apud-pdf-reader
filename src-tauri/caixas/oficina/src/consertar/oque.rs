//! O que é um arquivo que se chama .pdf e não é um PDF.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OQue {
    /// Sem nada, ou só com zeros.
    Vazio,
    PaginaDaInternet,
    Word,
    Excel,
    PowerPoint,
    Zip,
    Foto,
    Outro,
}

/// `None`: é um PDF, ou o que sobrou de um. `tem_objetos`: achou-se nele algum pedaço de PDF.
pub fn olhar(b: &[u8], tem_objetos: bool) -> Option<OQue> {
    let Some(comeco) = b.iter().position(|c| *c != 0 && !c.is_ascii_whitespace()) else { return Some(OQue::Vazio) };
    let tem = |que: &[u8]| memchr::memmem::find(b, que).is_some();
    let largo = |que: &str| tem(&que.bytes().flat_map(|c| [c, 0]).collect::<Vec<_>>());
    // Um Word e um ZIP podem trazer um PDF dentro, e continuam a não ser um.
    if b.starts_with(b"PK\x03\x04") {
        let dentro = [(&b"word/document"[..], OQue::Word), (b"xl/workbook", OQue::Excel), (b"ppt/presentation", OQue::PowerPoint)];
        return Some(dentro.into_iter().find(|(nome, _)| tem(nome)).map_or(OQue::Zip, |(_, o)| o));
    }
    if b.starts_with(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") {
        let dentro = [("WordDocument", OQue::Word), ("Workbook", OQue::Excel), ("Book", OQue::Excel), ("PowerPoint Document", OQue::PowerPoint)];
        return Some(dentro.into_iter().find(|(nome, _)| largo(nome)).map_or(OQue::Outro, |(_, o)| o));
    }
    if tem_objetos || memchr::memmem::find(b, b"%PDF-").is_some() {
        return None;
    }
    let inicio = &b[comeco..];
    let inicio = inicio.strip_prefix(b"\xef\xbb\xbf").unwrap_or(inicio).trim_ascii_start();
    if [&b"\xff\xd8\xff"[..], b"\x89PNG", b"GIF8", b"II*\0", b"MM\0*", b"BM"].iter().any(|m| b.starts_with(m)) || (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP")) {
        return Some(OQue::Foto);
    }
    if inicio.starts_with(b"{\\rtf") {
        return Some(OQue::Word);
    }
    let texto = inicio[..inicio.len().min(2048)].to_ascii_lowercase();
    let marca = |m: &[u8]| memchr::memmem::find(&texto, m).is_some();
    if texto.starts_with(b"<") && [&b"<!doctype html"[..], b"<html", b"<head", b"<body", b"<script", b"<meta"].into_iter().any(marca) {
        return Some(OQue::PaginaDaInternet);
    }
    Some(OQue::Outro)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn diz_o_que_o_arquivo_e() {
        let e = |b: &[u8]| olhar(b, false);
        assert_eq!(e(b""), Some(OQue::Vazio));
        assert_eq!(e(&[0; 5000]), Some(OQue::Vazio));
        assert_eq!(e(b"\xef\xbb\xbf\r\n<!DOCTYPE HTML><html>"), Some(OQue::PaginaDaInternet));
        assert_eq!(e(b"<?xml version='1.0'?>\n<html xmlns=''>"), Some(OQue::PaginaDaInternet));
        assert_eq!(e(b"PK\x03\x04....word/document.xml"), Some(OQue::Word));
        assert_eq!(e(b"PK\x03\x04....xl/workbook.xml"), Some(OQue::Excel));
        assert_eq!(e(b"PK\x03\x04....fotos/praia.jpg"), Some(OQue::Zip));
        assert_eq!(e(b"\x89PNG\r\n"), Some(OQue::Foto));
        assert_eq!(e(b"um texto qualquer"), Some(OQue::Outro));
        assert_eq!(e(b"%PDF-1.7 e mais nada"), None);
        assert_eq!(olhar(b"\0\0\0 1 0 obj", true), None);
    }
}
