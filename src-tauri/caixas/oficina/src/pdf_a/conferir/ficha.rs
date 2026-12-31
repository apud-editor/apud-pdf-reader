//! A ficha do arquivo (XMP): um texto em XML que diz o título, o autor e, num PDF/A, qual é o nível. Só vale o que está
//! numa lista de campos conhecidos ou o que a própria ficha explica o que é.

use super::xml::{ler, Atributo, No};
use super::Olhar;
use crate::cobrir::limpo::{aberto, nome};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, Stream};
use std::collections::{HashMap, HashSet};

pub const RDF: &str = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
pub const DC: &str = "http://purl.org/dc/elements/1.1/";
pub const XMP: &str = "http://ns.adobe.com/xap/1.0/";
pub const PDF: &str = "http://ns.adobe.com/pdf/1.3/";
pub const PDFA: &str = "http://www.aiim.org/pdfa/ns/id/";
const MM: &str = "http://ns.adobe.com/xap/1.0/mm/";
const REF: &str = "http://ns.adobe.com/xap/1.0/sType/ResourceRef#";
const EVENTO: &str = "http://ns.adobe.com/xap/1.0/sType/ResourceEvent#";
const EXTENSAO: &str = "http://www.aiim.org/pdfa/ns/extension/";
const ESQUEMA: &str = "http://www.aiim.org/pdfa/ns/schema#";
const CAMPO: &str = "http://www.aiim.org/pdfa/ns/property#";
const XML: &str = "http://www.w3.org/XML/1998/namespace";

#[derive(Debug, Clone, Copy, PartialEq)]
enum Tipo {
    Texto,
    Data,
    Inteiro,
    Logico,
    Linguas,
    Bag,
    Seq,
    SeqDeDatas,
    /// Um conjunto de textos desta família, ou uma fila deles.
    Conjunto(&'static str),
    Fila(&'static str),
}

use Tipo::{Bag, Conjunto, Data, Fila, Inteiro as Numero, Linguas, Logico, Seq, SeqDeDatas, Texto};

const CONHECIDOS: [(&str, &[(&str, Tipo)]); 7] = [
    (DC, &[
        ("contributor", Bag), ("coverage", Texto), ("creator", Seq), ("date", SeqDeDatas), ("description", Linguas), ("format", Texto), ("identifier", Texto),
        ("language", Bag), ("publisher", Bag), ("relation", Bag), ("rights", Linguas), ("source", Texto), ("subject", Bag), ("title", Linguas), ("type", Bag),
    ]),
    (XMP, &[
        ("BaseURL", Texto), ("CreateDate", Data), ("CreatorTool", Texto), ("Identifier", Bag), ("Label", Texto), ("MetadataDate", Data), ("ModifyDate", Data),
        ("Nickname", Texto),
    ]),
    ("http://ns.adobe.com/xap/1.0/rights/", &[("Certificate", Texto), ("Marked", Logico), ("Owner", Bag), ("UsageTerms", Linguas), ("WebStatement", Texto)]),
    (MM, &[
        ("DocumentID", Texto), ("InstanceID", Texto), ("OriginalDocumentID", Texto), ("RenditionClass", Texto), ("VersionID", Texto), ("DerivedFrom", Conjunto(REF)),
        ("History", Fila(EVENTO)),
    ]),
    (PDF, &[("Keywords", Texto), ("PDFVersion", Texto), ("Producer", Texto)]),
    ("http://ns.adobe.com/photoshop/1.0/", &[
        ("AuthorsPosition", Texto), ("CaptionWriter", Texto), ("City", Texto), ("Country", Texto), ("Credit", Texto), ("DateCreated", Data), ("Headline", Texto),
        ("Instructions", Texto), ("Source", Texto), ("State", Texto), ("TransmissionReference", Texto),
    ]),
    (PDFA, &[("part", Numero), ("conformance", Texto), ("amd", Texto), ("corr", Texto)]),
];

/// Um campo da ficha: escrito por extenso ou como atributo.
enum Dito<'a> {
    No(&'a No),
    Solto(&'a str),
}

pub struct Campo<'a> {
    pub familia: &'a str,
    pub nome: &'a str,
    pub prefixo: &'a str,
    dito: Dito<'a>,
}

impl<'a> Campo<'a> {
    /// O valor, quando é um texto só.
    pub fn texto(&self) -> Option<&'a str> {
        match self.dito {
            Dito::Solto(t) => Some(t),
            Dito::No(n) => (n.filhos.is_empty()).then_some(n.texto.trim()),
        }
    }

    /// O primeiro texto, numa lista ou sozinho.
    pub fn primeiro(&self) -> Option<&'a str> {
        self.texto().or_else(|| match self.dito {
            Dito::No(n) => Some(n.filhos.first()?.filhos.first()?.texto.trim()),
            Dito::Solto(_) => None,
        })
    }
}

/// Os campos de uma ficha já lida. `None`: não é uma ficha.
pub fn campos(raiz: &No) -> Option<Vec<Campo<'_>>> {
    let rdf = if raiz.e(RDF, "RDF") { raiz } else { raiz.filhos.iter().find(|f| f.e(RDF, "RDF")).filter(|_| raiz.e("adobe:ns:meta/", "xmpmeta"))? };
    let mut achados = Vec::new();
    // De quem a ficha fala: do arquivo, e sempre do mesmo.
    let de_quem = |a: &Atributo| a.nome == "about" && (a.familia == RDF || a.familia.is_empty());
    let mut sobre = None;
    if !rdf.atributos.is_empty() || !rdf.texto.trim().is_empty() {
        return None;
    }
    for d in &rdf.filhos {
        let estranho = |a: &Atributo| (a.familia == RDF && a.nome != "about") || (a.familia == XML && a.nome != "lang");
        if !d.e(RDF, "Description") || !d.texto.trim().is_empty() || d.atributos.iter().any(estranho) {
            return None;
        }
        let este = d.atributos.iter().find(|a| de_quem(a)).map_or("", |a| &a.valor[..]);
        if *sobre.get_or_insert(este) != este {
            return None;
        }
        achados.extend(d.atributos.iter().filter(|a| a.familia != RDF && a.familia != XML && !de_quem(a)).map(|a| Campo { familia: &a.familia, nome: &a.nome, prefixo: &a.prefixo, dito: Dito::Solto(&a.valor) }));
        achados.extend(d.filhos.iter().map(|n| Campo { familia: &n.familia, nome: &n.nome, prefixo: &n.prefixo, dito: Dito::No(n) }));
    }
    Some(achados)
}

type Explicados = HashMap<(String, String), Tipo>;

pub fn conferir(o: &mut Olhar, pdf: &Inteiro, catalogo: &Dictionary) {
    let Some(Object::Stream(s)) = pdf.campo(catalogo, "Metadata").filter(|m| matches!(m, Object::Stream(s) if e_ficha(pdf, s))) else { return o.falta("6.6.2.1-1") };
    let mut explicados = Explicados::new();
    ficha(o, pdf, s, true, &mut explicados);
    // As de cada foto, letra ou página.
    let principal = std::ptr::from_ref(s);
    let mut vistas = HashSet::from([principal]);
    for objeto in pdf.objetos().values() {
        outras(o, pdf, objeto, &mut vistas, &mut explicados);
    }
}

fn outras(o: &mut Olhar, pdf: &Inteiro, objeto: &Object, vistas: &mut HashSet<*const Stream>, explicados: &mut Explicados) {
    let d = match objeto {
        Object::Dictionary(d) => d,
        Object::Stream(s) => &s.dict,
        Object::Array(v) => return v.iter().for_each(|x| outras(o, pdf, x, vistas, explicados)),
        _ => return,
    };
    if let Some(Object::Stream(s)) = pdf.campo(d, "Metadata") {
        if vistas.insert(std::ptr::from_ref(s)) {
            ficha(o, pdf, s, false, &mut explicados.clone());
        }
    }
    d.iter().for_each(|(_, x)| outras(o, pdf, x, vistas, explicados));
}

fn e_ficha(pdf: &Inteiro, s: &Stream) -> bool {
    nome(pdf, &s.dict, "Type") == b"Metadata" && nome(pdf, &s.dict, "Subtype") == b"XML"
}

fn ficha(o: &mut Olhar, pdf: &Inteiro, s: &Stream, principal: bool, explicados: &mut Explicados) {
    let texto = aberto(pdf, s).and_then(|b| String::from_utf8(b).ok());
    if texto.as_ref().is_some_and(|t| t.trim().is_empty()) && principal {
        return o.falta("6.6.4-1");
    }
    let Some((raiz, instrucoes)) = texto.as_deref().and_then(ler) else { return o.falta("6.6.2.1-4") };
    let pacote = instrucoes.iter().find(|i| i.0 == "xpacket").map(|i| &i.1[..]).unwrap_or_default();
    o.se(pacote.contains("bytes"), "6.6.2.1-2");
    o.se(pacote.contains("encoding"), "6.6.2.1-3");
    let Some(campos) = campos(&raiz) else { return o.falta("6.6.2.1-4") };
    let mut vistos = HashSet::new();
    o.se(campos.iter().any(|c| !vistos.insert((c.familia, c.nome))), "6.6.2.1-4");
    for c in campos.iter().filter(|c| c.familia == EXTENSAO) {
        match &c.dito {
            Dito::No(n) if c.nome == "schemas" => extensao(o, n, explicados),
            _ => o.falta("6.6.2.3.3-1"),
        }
    }
    for c in campos.iter().filter(|c| c.familia != EXTENSAO) {
        let conhecido = CONHECIDOS.iter().find(|f| f.0 == c.familia).and_then(|f| f.1.iter().find(|p| p.0 == c.nome)).map(|p| p.1);
        match conhecido.or_else(|| explicados.get(&(c.familia.into(), c.nome.into())).copied()) {
            Some(tipo) => o.se(!serve(&c.dito, tipo), "6.6.2.3.1-2"),
            None => {
                o.falta("6.6.2.3.1-1");
                o.falta("6.6.2.3.1-2");
            }
        }
    }
    if principal {
        identidade(o, &campos);
    }
}

fn identidade(o: &mut Olhar, campos: &[Campo]) {
    let de = |nome: &str| campos.iter().find(|c| c.familia == PDFA && c.nome == nome);
    if !campos.iter().any(|c| c.familia == PDFA) {
        return o.falta("6.6.4-1");
    }
    o.se(de("part").and_then(Campo::texto) != Some("2"), "6.6.4-2");
    o.se(!matches!(de("conformance").and_then(Campo::texto), Some("B" | "U" | "A")), "6.6.4-3");
    for (nome, regra) in [("part", "6.6.4-4"), ("conformance", "6.6.4-5"), ("amd", "6.6.4-6"), ("corr", "6.6.4-7")] {
        o.se(de(nome).is_some_and(|c| c.prefixo != "pdfaid"), regra);
    }
}

fn data(t: &str) -> bool {
    let b = t.as_bytes();
    let modelo = |m: &str, b: &[u8]| m.len() == b.len() && m.bytes().zip(b).all(|(m, c)| if m == b'0' { c.is_ascii_digit() } else { m == *c });
    let fuso = |b: &[u8]| b == b"Z" || modelo("+00:00", b) || modelo("-00:00", b);
    match b.len() {
        0 => true,
        4 => modelo("0000", b),
        7 => modelo("0000-00", b),
        10 => modelo("0000-00-00", b),
        17.. if modelo("0000-00-00T00:00", &b[..16]) => {
            let mut resto = &b[16..];
            if resto.len() > 3 && modelo(":00", &resto[..3]) {
                resto = &resto[3..];
                if let Some(fracao) = resto.strip_prefix(b".") {
                    resto = &fracao[fracao.iter().take_while(|c| c.is_ascii_digit()).count()..];
                }
            }
            fuso(resto)
        }
        _ => false,
    }
}

fn solto(t: &str, tipo: Tipo) -> bool {
    match tipo {
        Texto => true,
        Data => data(t),
        Numero => t.strip_prefix(['+', '-']).unwrap_or(t).parse::<u64>().is_ok(),
        Logico => matches!(t, "True" | "False"),
        _ => false,
    }
}

/// Os itens de uma lista deste jeito (Bag, Seq ou Alt).
fn itens<'a>(n: &'a No, jeito: &str) -> Option<&'a [No]> {
    match &n.filhos[..] {
        [lista] if lista.e(RDF, jeito) && n.texto.trim().is_empty() && lista.filhos.iter().all(|i| i.e(RDF, "li")) => Some(&lista.filhos),
        _ => None,
    }
}

fn serve(c: &Dito, tipo: Tipo) -> bool {
    let n = match c {
        Dito::Solto(t) => return solto(t, tipo),
        Dito::No(n) => *n,
    };
    let so_texto = |n: &No| n.filhos.is_empty() && n.atributos.iter().all(|a| a.familia == XML);
    let lista = |jeito, tipo| itens(n, jeito).is_some_and(|v| v.iter().all(|i| so_texto(i) && solto(i.texto.trim(), tipo)));
    match tipo {
        Bag => lista("Bag", Texto),
        Seq => lista("Seq", Texto),
        SeqDeDatas => lista("Seq", Data),
        Linguas => itens(n, "Alt").is_some_and(|v| v.iter().all(|i| so_texto(i) && i.atributo(XML, "lang").is_some())),
        Conjunto(familia) => conjunto(n, familia),
        Fila(familia) => itens(n, "Seq").is_some_and(|v| v.iter().all(|i| conjunto(i, familia))),
        _ => so_texto(n) && solto(n.texto.trim(), tipo),
    }
}

/// Um conjunto de textos simples, todos da mesma família.
fn conjunto(n: &No, familia: &str) -> bool {
    const CAMPOS: [&str; 16] = ["documentID", "instanceID", "originalDocumentID", "renditionClass", "versionID", "manager", "managerVariant", "manageTo", "manageUI", "action", "changed", "parameters", "softwareAgent", "when", "renditionParams", "lastModifyDate"];
    let dentro = match &n.filhos[..] {
        [d] if d.e(RDF, "Description") => d,
        _ => n,
    };
    dentro.atributos.iter().filter(|a| a.familia != RDF).all(|a| a.familia == familia && CAMPOS.contains(&&a.nome[..]))
        && dentro.filhos.iter().all(|f| f.familia == familia && f.filhos.is_empty() && CAMPOS.contains(&&f.nome[..]))
}

/// A ficha explica campos que não estão na lista: como se chamam, o que são e para quê.
fn extensao(o: &mut Olhar, n: &No, explicados: &mut Explicados) {
    let Some(esquemas) = itens(n, "Bag").filter(|_| n.prefixo == "pdfaExtension") else { return o.falta("6.6.2.3.3-1") };
    for e in esquemas {
        let e = dentro(e);
        let texto = |nome: &str| campo(e, ESQUEMA, "pdfaSchema", nome).filter(|c| c.filhos.is_empty()).map(|c| c.texto.trim());
        o.se(e.filhos.iter().any(|f| f.familia != ESQUEMA || !["schema", "namespaceURI", "prefix", "property"].contains(&&f.nome[..])), "6.6.2.3.2-1");
        o.se(texto("schema").is_none(), "6.6.2.3.3-2");
        o.se(texto("prefix").is_none(), "6.6.2.3.3-4");
        let Some(familia) = texto("namespaceURI") else { return o.falta("6.6.2.3.3-3") };
        let Some(propriedades) = campo(e, ESQUEMA, "pdfaSchema", "property").and_then(|p| itens(p, "Seq")) else { return o.falta("6.6.2.3.3-5") };
        for p in propriedades {
            let p = dentro(p);
            let texto = |nome: &str| campo(p, CAMPO, "pdfaProperty", nome).filter(|c| c.filhos.is_empty()).map(|c| c.texto.trim());
            o.se(texto("description").is_none(), "6.6.2.3.3-10");
            o.se(!matches!(texto("category"), Some("external" | "internal")), "6.6.2.3.3-9");
            let tipo = match texto("valueType").unwrap_or_default().to_lowercase().as_str() {
                "text" | "uri" | "url" | "propername" | "agentname" | "mimetype" | "guid" => Texto,
                "integer" => Numero,
                "boolean" => Logico,
                "date" => Data,
                "bag text" => Bag,
                "seq text" => Seq,
                "lang alt" => Linguas,
                _ => {
                    o.falta("6.6.2.3.3-8");
                    continue;
                }
            };
            match texto("name") {
                Some(nome) => drop(explicados.insert((familia.into(), nome.into()), tipo)),
                None => o.falta("6.6.2.3.3-7"),
            }
        }
    }
}

fn dentro(n: &No) -> &No {
    match &n.filhos[..] {
        [d] if d.e(RDF, "Description") => d,
        _ => n,
    }
}

fn campo<'a>(n: &'a No, familia: &str, prefixo: &str, nome: &str) -> Option<&'a No> {
    n.filhos.iter().find(|f| f.e(familia, nome) && f.prefixo == prefixo)
}
