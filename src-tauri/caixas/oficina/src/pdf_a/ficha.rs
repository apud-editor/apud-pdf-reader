//! A ficha do arquivo (XMP), escrita de novo: diz que é um PDF/A-2b e repete o título, o autor e as datas do PDF.

use super::conferir::ficha::{campos, DC, PDF, PDFA, RDF, XMP};
use super::conferir::xml;
use crate::cobrir::limpo::{aberto, texto};
use crate::datas;
use crate::inteiro::Inteiro;
use lopdf::{dictionary, text_string, Dictionary, Object, Stream};

/// O nome no PDF, a família e o nome na ficha.
const CAMPOS: [(&str, &str, &str); 8] = [
    ("Title", DC, "title"),
    ("Author", DC, "creator"),
    ("Subject", DC, "description"),
    ("Keywords", PDF, "Keywords"),
    ("Creator", XMP, "CreatorTool"),
    ("Producer", PDF, "Producer"),
    ("CreationDate", XMP, "CreateDate"),
    ("ModDate", XMP, "ModifyDate"),
];

pub fn e_data(chave: &str) -> bool {
    chave.ends_with("Date")
}

/// O que o PDF diz de si. O que só a ficha antiga dizia vale também.
pub fn dito(pdf: &Inteiro, info: Option<&Dictionary>) -> Vec<(&'static str, String)> {
    let velha = pdf.catalogo().and_then(|c| pdf.campo(c, "Metadata")).and_then(|o| o.as_stream().ok()).and_then(|s| aberto(pdf, s)).and_then(|b| xml::ler(&String::from_utf8_lossy(&b)));
    let velha = velha.as_ref().and_then(|(raiz, _)| campos(raiz)).unwrap_or_default();
    CAMPOS.iter().filter_map(|(chave, familia, nome)| {
        let no_pdf = info.and_then(|i| pdf.campo(i, chave)).and_then(|o| match o {
            Object::String(t, _) => Some(texto(t)),
            _ => None,
        });
        let certo = |t: String| {
            // A ficha é XML, e há sinais que não cabem nele.
            let t: String = t.chars().filter(|c| matches!(c, '\t' | '\n' | '\r') || (*c >= ' ' && !matches!(c, '\u{fffe}' | '\u{ffff}'))).collect();
            let t = t.trim().to_string();
            if e_data(chave) { Some(datas::para_iso(&t)).filter(|t| !t.is_empty()) } else { Some(t).filter(|t| !t.is_empty()) }
        };
        let da_velha = || velha.iter().find(|c| c.familia == *familia && c.nome == *nome).and_then(|c| c.primeiro()).map(str::to_string).filter(|t| !t.is_empty());
        let valor = match no_pdf.and_then(certo) {
            Some(t) => t,
            None if e_data(chave) => datas::para_pdf(&da_velha()?).map(|d| datas::para_iso(&d))?,
            None => da_velha()?,
        };
        Some((*chave, valor))
    }).collect()
}

/// Põe a ficha nova no lugar da antiga, e o PDF passa a dizer o mesmo que ela.
pub fn por_ficha(pdf: &mut Inteiro) {
    let velha = pdf.info().cloned();
    let dito = dito(pdf, velha.as_ref());
    let ficha = pdf.por(Stream::new(dictionary! { "Type" => "Metadata", "Subtype" => "XML" }, escrita(&dito).into_bytes()));
    let raiz = pdf.raiz();
    if let Some(Object::Dictionary(c)) = pdf.objetos_mut().get_mut(&raiz) {
        c.set("Metadata", ficha);
    }
    let mut info = velha.unwrap_or_default();
    CAMPOS.iter().for_each(|(chave, _, _)| drop(info.remove(chave.as_bytes())));
    for (chave, valor) in &dito {
        let escrito = if e_data(chave) { datas::para_pdf(valor).unwrap_or_default() } else { valor.clone() };
        info.set(*chave, text_string(&escrito));
    }
    pdf.por_info(info);
}

fn escrita(dito: &[(&'static str, String)]) -> String {
    let limpo = |t: &str| t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let mut s = format!(
        "<?xpacket begin=\"\u{feff}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">\n <rdf:RDF xmlns:rdf=\"{RDF}\">\n  \
         <rdf:Description rdf:about=\"\" xmlns:dc=\"{DC}\" xmlns:xmp=\"{XMP}\" xmlns:pdf=\"{PDF}\" xmlns:pdfaid=\"{PDFA}\">\n   \
         <pdfaid:part>2</pdfaid:part>\n   <pdfaid:conformance>B</pdfaid:conformance>\n"
    );
    for (chave, valor) in dito {
        let Some((_, familia, nome)) = CAMPOS.iter().find(|c| c.0 == *chave) else { continue };
        let v = limpo(valor);
        let prefixo = match *familia {
            DC => "dc",
            XMP => "xmp",
            _ => "pdf",
        };
        let v = match *nome {
            "title" | "description" => format!("<rdf:Alt><rdf:li xml:lang=\"x-default\">{v}</rdf:li></rdf:Alt>"),
            "creator" => format!("<rdf:Seq><rdf:li>{v}</rdf:li></rdf:Seq>"),
            _ => v,
        };
        s.push_str(&format!("   <{prefixo}:{nome}>{v}</{prefixo}:{nome}>\n"));
    }
    s.push_str("  </rdf:Description>\n </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end=\"w\"?>");
    s
}
