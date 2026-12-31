//! Uma letra trocada em cada nome de cada PDF de prova, um por vez: o que some, na página e fora dela, volta ou se diz.
//! Demora: só roda quando se pede.
//!
//!     cargo test --config profile.dev.opt-level=2 letra_trocada -- --ignored --nocapture

use super::medida::{escritas, provar, provas, JA_ESTRAGADOS};
use super::{consertar, Conserto};
use crate::pdfium::motor;
use lopdf::{Dictionary, Document, Object};
use std::collections::{BTreeMap, BTreeSet};

/// O que o PDF tem fora do desenho das páginas, escrito por extenso: o que muda aqui se perdeu.
pub struct Retrato(BTreeMap<&'static str, String>);

impl Retrato {
    pub fn de(b: &[u8]) -> Option<Self> {
        let doc = Document::load_mem(b).ok()?;
        let paginas: BTreeMap<(u32, u16), u32> = doc.get_pages().into_iter().map(|(i, n)| (n, i)).collect();
        let visto = Visto { doc: &doc, paginas };
        let mut v: BTreeMap<&'static str, String> = BTreeMap::new();
        let catalogo = doc.catalog().ok()?;
        for (chave, onde) in [("Outlines", "sumario"), ("AcroForm", "formulario"), ("Dests", "links"), ("Names", "nomes"), ("PageLabels", "resto"), ("OpenAction", "resto"), ("PageMode", "resto"), ("Lang", "resto"), ("ViewerPreferences", "resto"), ("OCProperties", "resto"), ("Metadata", "resto")] {
            if let Ok(o) = catalogo.get(chave.as_bytes()) {
                let escrito = visto.escrever(o, 0, &mut BTreeSet::new());
                v.entry(onde).or_default().push_str(&format!("{chave}={escrito};"));
            }
        }
        for n in visto.paginas.iter().map(|(n, i)| (*i, *n)).collect::<BTreeMap<_, _>>().values() {
            let anotacoes = doc.get_dictionary(*n).ok().and_then(|d| visto.seguir(d.get(b"Annots").ok()?).as_array().ok());
            for a in anotacoes.into_iter().flatten().filter_map(|a| visto.seguir(a).as_dict().ok()) {
                let onde = match a.get(b"Subtype").and_then(Object::as_name) {
                    Ok(b"Link") => "links",
                    Ok(b"Widget") => "formulario",
                    Ok(b"FileAttachment") => "nomes",
                    _ => "comentarios",
                };
                let escrito = visto.dicionario(a, 0, &mut BTreeSet::new());
                v.entry(onde).or_default().push_str(&format!("{escrito};"));
            }
        }
        if let Some(info) = doc.trailer.get(b"Info").ok().and_then(|o| visto.seguir(o).as_dict().ok()) {
            v.insert("sobre", visto.dicionario(info, 0, &mut BTreeSet::new()));
        }
        Some(Self(v))
    }

    fn mudou(&self, outro: &Self) -> Vec<&'static str> {
        self.0.iter().filter(|(c, v)| outro.0.get(*c) != Some(v)).map(|(c, _)| *c).collect()
    }
}

struct Visto<'d> {
    doc: &'d Document,
    paginas: BTreeMap<(u32, u16), u32>,
}

impl<'d> Visto<'d> {
    fn seguir(&self, o: &'d Object) -> &'d Object {
        self.doc.dereference(o).map_or(&Object::Null, |(_, o)| o)
    }

    fn dicionario(&self, d: &Dictionary, fundo: usize, ja: &mut BTreeSet<(u32, u16)>) -> String {
        // O desenho já se compara na página, e estas voltam para cima.
        let fora: [&[u8]; 17] = [b"SE", b"Type", b"Border", b"C", b"H", b"StructParent", b"ID", b"AP", b"Parent", b"P", b"Prev", b"Length", b"Filter", b"DecodeParms", b"StructParents", b"Limits", b"Pg"];
        let mut campos: Vec<(&Vec<u8>, &Object)> = d.iter().filter(|(c, _)| !fora.contains(&&c[..])).collect();
        campos.sort_by_key(|(c, _)| *c);
        let v: Vec<String> = campos.into_iter().map(|(c, o)| format!("{}:{}", String::from_utf8_lossy(c), self.escrever(o, fundo + 1, ja))).filter(|s| !s.ends_with(":null")).collect();
        format!("<{}>", v.join(" "))
    }

    fn escrever(&self, o: &Object, fundo: usize, ja: &mut BTreeSet<(u32, u16)>) -> String {
        if fundo > 60 {
            return "…".into();
        }
        match o {
            Object::Reference(n) => match self.paginas.get(n) {
                Some(i) => format!("página {i}"),
                None if !ja.insert(*n) => "outra vez".into(),
                None => self.doc.get_object(*n).map_or("null".into(), |o| self.escrever(o, fundo + 1, ja)),
            },
            Object::Dictionary(d) => self.dicionario(d, fundo, ja),
            Object::Stream(s) => format!("{}{:x}", self.dicionario(&s.dict, fundo, ja), s.decompressed_content().unwrap_or_else(|_| s.content.clone()).iter().fold(7u64, |n, b| n.wrapping_mul(31).wrapping_add(u64::from(*b)))),
            Object::Array(v) => format!("[{}]", v.iter().map(|o| self.escrever(o, fundo + 1, ja)).collect::<Vec<_>>().join(" ")),
            Object::Real(n) => format!("{n:.3}"),
            Object::Integer(n) => format!("{n}"),
            Object::Null => "null".into(),
            outro => format!("{outro:?}"),
        }
    }
}

/// Onde há um nome, fora dos fluxos e dos textos.
fn nomes(b: &[u8]) -> Vec<std::ops::Range<usize>> {
    let mut v = Vec::new();
    let mut i = 0;
    let mut fundo = 0;
    while i < b.len() {
        match b[i] {
            b'\\' if fundo > 0 => i += 1,
            b'(' => fundo += 1,
            b')' if fundo > 0 => fundo -= 1,
            _ if fundo > 0 => {}
            b's' if b[i..].starts_with(b"stream") && !b[..i].ends_with(b"end") => match memchr::memmem::find(&b[i..], b"endstream") {
                Some(p) => i += p + 8,
                None => return v,
            },
            b'%' => i += b[i..].iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(0),
            b'/' => {
                let fim = b[i + 1..].iter().position(|c| !c.is_ascii_alphanumeric() && !matches!(c, b'-' | b'_' | b'.' | b'+' | b'#')).map_or(b.len(), |p| i + 1 + p);
                if fim > i + 1 {
                    v.push(i + 1..fim);
                }
                i = fim - 1;
            }
            _ => {}
        }
        i += 1;
    }
    v
}

#[test]
#[ignore]
fn uma_letra_em_cada_nome() {
    let so = std::env::var("SO").unwrap_or_default();
    let mut contas: BTreeMap<String, [usize; 4]> = BTreeMap::new();
    let (mut vezes, mut em_ordem, mut na_pagina, mut de_fora) = (0, 0, 0, 0);
    for (nome, sao, senha) in provas() {
        if JA_ESTRAGADOS.iter().any(|r| nome.contains(r)) || !so.is_empty() && !so.split(',').any(|s| nome == s) || sao.len() > 400_000 {
            continue;
        }
        let textos: Vec<String> = {
            let motor = motor().unwrap();
            let pdf = motor.abrir(&sao, Some(senha)).unwrap();
            (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
        };
        let retrato = if senha.is_empty() { Retrato::de(&sao) } else { None };
        let mut quantas: BTreeMap<Vec<u8>, usize> = BTreeMap::new();
        for onde in nomes(&sao) {
            let que = sao[onde.clone()].to_vec();
            let vez = quantas.entry(que.clone()).or_default();
            *vez += 1;
            if *vez > 4 {
                continue;
            }
            // Cada vez, outra letra dele.
            let i = onde.start + (*vez * 7 + onde.start) % onde.len();
            let mut b = sao.clone();
            b[i] = if b[i] == b'q' { b'k' } else { b'q' };
            vezes += 1;
            let deu = consertar(&b, senha, None);
            em_ordem += usize::from(matches!(deu, Ok((Conserto::EmOrdem { .. }, _))));
            let p = provar((&sao, &textos), &b, senha);
            let conta = contas.entry(String::from_utf8_lossy(&que).into_owned()).or_default();
            conta[0] += 1;
            if !p.caladas.is_empty() {
                na_pagina += 1;
                conta[1] += 1;
                println!("página: {nome}, /{} em {}: {:?} {}", String::from_utf8_lossy(&que), onde.start, p.caladas, p.motivo.chars().take(160).collect::<String>());
            }
            let ditas = match &deu {
                Ok((Conserto::EmOrdem { .. }, _)) => [false; 5],
                Ok((Conserto::Consertado(c), _)) => [c.sumario, c.formulario, c.anexos, c.links, c.escondido || c.assinado],
                _ => continue,
            };
            let Some(sao) = &retrato else { continue };
            let mudou = Retrato::de(&p.pdf).map_or(vec!["tudo"], |r| sao.mudou(&r));
            let calou: Vec<_> = mudou.into_iter().filter(|q| !ditas[4] && match *q { "sumario" => !ditas[0], "formulario" => !ditas[1], "nomes" => !ditas[2] && !ditas[3], "links" => !ditas[3], "comentarios" => p.motivo.contains("\"faltas\":[]") || p.motivo.contains("em-ordem"), _ => true }).collect();
            if !calou.is_empty() {
                de_fora += 1;
                if std::env::var("VER").is_ok() { if let Some(r) = Retrato::de(&p.pdf) { for q in &calou { let (a, b) = (&sao.0[q], r.0.get(q).cloned().unwrap_or_default()); let i = a.char_indices().zip(b.chars()).find(|((_, x), y)| x != y).map_or(a.len().min(b.len()), |((i, _), _)| i); let c = |t: &str| t.chars().skip(t.get(..i).map_or(0, |t| t.chars().count()).saturating_sub(30)).take(90).collect::<String>(); println!("  {q}: {} ||| {}", c(a), c(&b)); } } }
                conta[2] += 1;
                println!("fora: {nome}, /{} em {}: {calou:?} {}", String::from_utf8_lossy(&que), onde.start, p.motivo.chars().take(60).collect::<String>());
            }
        }
    }
    let mut piores: Vec<_> = contas.into_iter().filter(|(_, c)| c[1] + c[2] > 0).collect();
    piores.sort_by_key(|(_, c)| std::cmp::Reverse(c[1] + c[2]));
    piores.iter().for_each(|(n, c)| println!("CONTA /{n}: {} vezes, {} na página, {} fora", c[0], c[1], c[2]));
    println!("TUDO {vezes} nomes, {em_ordem} em ordem; calados: {na_pagina} na página, {de_fora} fora dela");
}

/// Um byte trocado no que guarda a senha, com a senha certa.
#[test]
#[ignore]
fn um_byte_no_que_guarda_a_senha() {
    for (nome, sao, senha) in provas().into_iter().filter(|(n, _, senha)| n.starts_with("cifra") && !senha.is_empty()) {
        let textos: Vec<String> = {
            let motor = motor().unwrap();
            let pdf = motor.abrir(&sao, Some(senha)).unwrap();
            (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
        };
        let filtro = memchr::memmem::find(&sao, b"/Standard").unwrap();
        let de = memchr::memmem::rfind(&sao[..filtro], b" obj").unwrap() + 4;
        let ate = filtro + memchr::memmem::find(&sao[filtro..], b"endobj").unwrap();
        let mut conta: BTreeMap<String, usize> = BTreeMap::new();
        for i in (de..ate).filter(|i| !sao[*i].is_ascii_whitespace()) {
            for novo in [b'q', b'7', b' '].into_iter().filter(|c| *c != sao[i]) {
                let mut b = sao.clone();
                b[i] = novo;
                let deu = match consertar(&b, senha, None) {
                    Err(f) => format!("{:?}", f.motivo),
                    Ok((c, _)) => {
                        let p = provar((&sao, &textos), &b, senha);
                        let calou = if p.caladas.is_empty() { "" } else { ", calado" };
                        format!("{}{calou}", match c { Conserto::EmOrdem { .. } => "em ordem", Conserto::Consertado(c) if c.faltas.is_empty() => "consertado inteiro", Conserto::Consertado(_) => "consertado com faltas", _ => "não deu" })
                    }
                };
                if std::env::var("VER").is_ok() && (deu.contains("calado") || deu == "em ordem") {
                    println!("{deu}: {nome}, {:?}", String::from_utf8_lossy(&b[i.saturating_sub(12)..(i + 12).min(b.len())]));
                }
                *conta.entry(deu).or_default() += 1;
            }
        }
        println!("{nome}: {conta:?}");
    }
}

/// Uma letra trocada em cada um destes nomes, nas primeiras vezes em que ele aparece.
#[test]
fn o_nome_com_uma_letra_trocada_volta() {
    let sao = super::testes::prova("inteiro");
    let antes = Retrato::de(&sao).unwrap();
    let paginas = super::testes::textos(&sao, "");
    let achados = nomes(&sao);
    for nome in ["V", "URI", "A", "First", "EF", "F", "Dest", "GoTo", "FT", "Title", "Names", "Kids", "Fields", "XYZ", "Image", "DeviceRGB", "ImDaFicha", "Subtype", "OFF", "OCG"] {
        let vezes: Vec<_> = achados.iter().filter(|r| &sao[(*r).clone()] == nome.as_bytes()).take(3).collect();
        assert!(!vezes.is_empty(), "/{nome}");
        for r in vezes {
            let mut b = sao.clone();
            b[r.end - 1] = b'q';
            let (c, novo) = super::testes::feito(&b, "");
            let contexto = String::from_utf8_lossy(&b[r.start.saturating_sub(30)..r.end + 20]).into_owned();
            let ditas = [c.sumario, c.formulario, c.anexos, c.links, c.escondido];
            // Ou voltou tudo, ou se diz o que pode faltar.
            let mudou = Retrato::de(&novo).map_or(vec!["tudo"], |r| antes.mudou(&r));
            assert!(mudou.is_empty() || ditas.contains(&true), "/{nome}: {mudou:?} {contexto}");
            assert!(c.faltas.is_empty() || nome == "FT", "/{nome}: {contexto} {:?}", c.faltas);
            assert_eq!(super::testes::textos(&novo, ""), paginas, "/{nome}");
        }
    }
}
