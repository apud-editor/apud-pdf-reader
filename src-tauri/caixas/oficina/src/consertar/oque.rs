//! O que é um arquivo que se chama .pdf e não é um PDF.

use serde::{Deserialize, Serialize};
use std::io::Cursor;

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
    // Um Word e um ZIP podem trazer um PDF dentro, e continuam a não ser um.
    if b.starts_with(b"PK\x03\x04") {
        return Some(do_zip(b));
    }
    if b.starts_with(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") {
        return Some(do_office_antigo(b));
    }
    let inicio = &b[comeco..];
    let inicio = inicio.strip_prefix(b"\xef\xbb\xbf").unwrap_or(inicio).trim_ascii_start();
    let texto = inicio[..inicio.len().min(2048)].to_ascii_lowercase();
    let marca = |m: &[u8]| memchr::memmem::find(&texto, m).is_some();
    let pagina = texto.starts_with(b"<") && [&b"<!doctype html"[..], b"<html", b"<head", b"<body", b"<script", b"<meta"].into_iter().any(marca);
    let capa = memchr::memmem::find(b, b"%PDF-");
    if (tem_objetos || capa.is_some()) && !(pagina && capa.is_none_or(|p| !tem_objetos || so_citado(b, p))) {
        return None;
    }
    if [&b"\xff\xd8\xff"[..], b"\x89PNG", b"GIF8", b"II*\0", b"MM\0*", b"BM"].iter().any(|m| b.starts_with(m)) || (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP")) {
        return Some(OQue::Foto);
    }
    if inicio.starts_with(b"{\\rtf") {
        return Some(OQue::Word);
    }
    Some(if pagina { OQue::PaginaDaInternet } else { OQue::Outro })
}

/// Uma página da internet pode falar de PDFs, e mostrar um pedaço de um. O PDF que veio depois de uma página não tem o fim dela
/// atrás de si.
fn so_citado(b: &[u8], capa: usize) -> bool {
    let depois = &b[capa..];
    memchr::memmem::rfind_iter(depois, b"</").any(|i| depois[i + 2..].get(..4).is_some_and(|t| t.eq_ignore_ascii_case(b"html") || t.eq_ignore_ascii_case(b"body")))
}

/// O que há na raiz do ZIP. Uma apresentação pode ter um Word dentro, e um ZIP comum, vários.
fn do_zip(b: &[u8]) -> OQue {
    let nomes: Vec<Vec<u8>> = match zip::read::ZipArchive::new(Cursor::new(b)) {
        Ok(z) if z.offset() == 0 => z.file_names().filter_map(|n| Some(n.ok()?.as_bytes().to_vec())).collect(),
        // Cortado, ele perdeu a lista do fim. Antes de cada arquivo também vem o nome dele.
        _ => memchr::memmem::find_iter(b, b"PK\x03\x04").filter_map(|i| Some(b.get(i + 30..i + 30 + usize::from(u16::from_le_bytes(b.get(i + 26..i + 28)?.try_into().ok()?)))?.to_vec())).collect(),
    };
    let do_office = |n: &[u8]| [&b"[Content_Types].xml"[..], b"_rels/", b"docProps/", b"customXml/", b"word/", b"xl/", b"ppt/"].iter().any(|c| n.starts_with(c));
    if nomes.first().is_none_or(|n| !do_office(n)) {
        return OQue::Zip;
    }
    let primeiro = nomes.iter().find_map(|n| [(&b"word/"[..], OQue::Word), (b"xl/", OQue::Excel), (b"ppt/", OQue::PowerPoint)].into_iter().find(|(pasta, _)| n.starts_with(pasta)));
    primeiro.map_or(OQue::Zip, |(_, o)| o)
}

/// Os arquivos do Office de antes de 2007 são pastas de fluxos, e cada programa tem o seu na raiz.
fn do_office_antigo(b: &[u8]) -> OQue {
    let dentro = [("PowerPoint Document", OQue::PowerPoint), ("WordDocument", OQue::Word), ("Workbook", OQue::Excel), ("Book", OQue::Excel)];
    let tem: Box<dyn Fn(&str) -> bool> = match cfb::CompoundFile::open(Cursor::new(b)) {
        Ok(pasta) => Box::new(move |nome| pasta.exists(std::path::Path::new("/").join(nome))),
        Err(_) => Box::new(|nome| memchr::memmem::find(b, &nome.bytes().flat_map(|c| [c, 0]).collect::<Vec<_>>()).is_some()),
    };
    dentro.into_iter().find(|(nome, _)| tem(nome)).map_or(OQue::Outro, |(_, o)| o)
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::io::Write;

    #[test]
    fn diz_o_que_o_arquivo_e() {
        let e = |b: &[u8]| olhar(b, false);
        assert_eq!(e(b""), Some(OQue::Vazio));
        assert_eq!(e(&[0; 5000]), Some(OQue::Vazio));
        assert_eq!(e(b"\xef\xbb\xbf\r\n<!DOCTYPE HTML><html>"), Some(OQue::PaginaDaInternet));
        assert_eq!(e(b"<?xml version='1.0'?>\n<html xmlns=''>"), Some(OQue::PaginaDaInternet));
        assert_eq!(e(b"\x89PNG\r\n"), Some(OQue::Foto));
        assert_eq!(e(b"um texto qualquer"), Some(OQue::Outro));
        assert_eq!(e(b"%PDF-1.7 e mais nada"), None);
        assert_eq!(olhar(b"\0\0\0 1 0 obj", true), None);
    }

    fn zip(nomes: &[(&str, &[u8])]) -> Vec<u8> {
        let mut z = zip::write::ZipWriter::new(Cursor::new(Vec::new()));
        for (nome, dentro) in nomes {
            // Sem apertar: o que vai dentro fica à vista.
            z.start_file(*nome, zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).unwrap();
            z.write_all(dentro).unwrap();
        }
        z.finish().unwrap().into_inner()
    }

    #[test]
    fn o_que_vai_dentro_de_outro_nao_confunde() {
        let word = zip(&[("[Content_Types].xml", b"<Types/>"), ("word/document.xml", b"<w:document/>")]);
        let excel = zip(&[("[Content_Types].xml", b"<Types/>"), ("_rels/.rels", b""), ("xl/workbook.xml", b"<workbook/>"), ("xl/embeddings/carta.docx", &word)]);
        let aula = zip(&[("[Content_Types].xml", b"<Types/>"), ("ppt/embeddings/carta.docx", &word), ("ppt/presentation.xml", b"<p:presentation/>")]);
        let varios = zip(&[("carta.docx", &word), ("aula.pptx", &aula), ("nota.pdf", b"%PDF-1.7 1 0 obj")]);
        for (b, e) in [(&word, OQue::Word), (&excel, OQue::Excel), (&aula, OQue::PowerPoint), (&varios, OQue::Zip)] {
            assert_eq!(olhar(b, true), Some(e));
            // Um download que parou.
            assert_eq!(olhar(&b[..b.len() - 30], true), Some(e));
        }
    }

    #[test]
    fn o_office_antigo_se_ve_pela_raiz() {
        let com = |nomes: &[&str]| {
            let mut pasta = cfb::CompoundFile::create(Cursor::new(Vec::new())).unwrap();
            for nome in nomes {
                if let Some((dentro, _)) = nome.rsplit_once('/').filter(|(d, _)| !d.is_empty()) {
                    pasta.create_storage_all(dentro).unwrap();
                }
                pasta.create_stream(nome).unwrap().write_all(&[7; 5000]).unwrap();
            }
            pasta.into_inner().into_inner()
        };
        assert_eq!(olhar(&com(&["/WordDocument", "/ObjectPool/Workbook"]), false), Some(OQue::Word));
        assert_eq!(olhar(&com(&["/MBD0001/WordDocument", "/Workbook"]), false), Some(OQue::Excel));
        assert_eq!(olhar(&com(&["/MBD0001/WordDocument", "/PowerPoint Document"]), false), Some(OQue::PowerPoint));
        assert_eq!(olhar(&com(&["/Desenho"]), false), Some(OQue::Outro));
    }

    #[test]
    fn a_pagina_que_fala_de_pdf_continua_uma_pagina() {
        let citado = b"<!DOCTYPE html><html><body><pre>%PDF-1.7\n1 0 obj\n<</Type/Page>>\nendobj</pre></body></html>";
        assert_eq!(olhar(citado, true), Some(OQue::PaginaDaInternet));
        assert_eq!(olhar(b"<html><p>o arquivo tem de come\xc3\xa7ar por %PDF-", false), Some(OQue::PaginaDaInternet));
        // O servidor escreveu um aviso, e o PDF veio logo depois.
        assert_eq!(olhar(b"<html><body>Warning</body></html>\n%PDF-1.7\n1 0 obj\n<</Type/Page>>\nendobj", true), None);
        assert_eq!(olhar(b"<br />\n<b>Notice</b>\n%PDF-1.7\n1 0 obj\n<</Type/Page>>\nendobj", true), None);
    }
}
