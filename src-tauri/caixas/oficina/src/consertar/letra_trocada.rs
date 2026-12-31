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
            for novo in b"q7 ".iter().copied().filter(|c| *c != sao[i]) {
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

/// Onde há um algarismo que é o último do número de um objeto apontado.
fn apontados(b: &[u8]) -> Vec<usize> {
    memchr::memmem::find_iter(b, b" 0 R").filter(|i| *i > 0 && b[i - 1].is_ascii_digit()).map(|i| i - 1).collect()
}

fn com_outro_algarismo(b: &[u8], onde: usize, mais: u8) -> Vec<u8> {
    let mut b = b.to_vec();
    b[onde] = b'0' + (b[onde] - b'0' + mais) % 10;
    b
}

/// Um algarismo trocado em cada número que aponta para um objeto: o campo passa a apontar para outra coisa.
/// `PARTE=0/4` faz um quarto, para correrem quatro ao mesmo tempo.
#[test]
#[ignore]
fn um_algarismo_em_cada_numero() {
    let parte = std::env::var("PARTE").unwrap_or("0/1".into());
    let (parte, de) = parte.split_once('/').map(|(a, b)| (a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
    let (mut vezes, mut na_pagina, mut de_fora, mut certas) = (0, 0, 0, 0);
    for (nome, sao, senha) in provas().into_iter().filter(|(n, b, _)| !JA_ESTRAGADOS.iter().any(|r| n.contains(r)) && b.len() <= 400_000) {
        let textos: Vec<String> = {
            let motor = motor().unwrap();
            let pdf = motor.abrir(&sao, Some(senha)).unwrap();
            (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
        };
        let retrato = if senha.is_empty() { Retrato::de(&sao) } else { None };
        for (onde, mais) in apontados(&sao).into_iter().flat_map(|i| [1, 3, 5, 7].map(|m| (i, m))).skip(parte).step_by(de) {
            let b = com_outro_algarismo(&sao, onde, mais);
            let p = provar((&sao, &textos), &b, senha);
            let contexto = || format!("{nome} em {onde}: {:?} {}", String::from_utf8_lossy(&b[onde.saturating_sub(24)..onde + 5]), p.motivo.chars().take(120).collect::<String>());
            vezes += 1;
            certas += usize::from(p.certas == textos.len());
            if !p.caladas.is_empty() {
                na_pagina += 1;
                println!("página: {:?} {}", p.caladas, contexto());
            } else if let (Some(sao), true) = (&retrato, p.motivo.contains("em-ordem")) {
                let mudou = Retrato::de(&p.pdf).map_or(vec!["tudo"], |r| sao.mudou(&r));
                if !mudou.is_empty() {
                    de_fora += 1;
                    println!("fora: {mudou:?} {}", contexto());
                }
            }
        }
    }
    println!("TUDO {vezes} números; em {certas} todas as páginas saem iguais; calados: {na_pagina} na página, {de_fora} fora dela");
}

/// O que a página perdeu, porque um número aponta para outra coisa, volta para ela, e a tela avisa.
#[test]
fn o_numero_com_um_algarismo_trocado_volta() {
    for nome in ["inteiro", "listas"] {
        let sao = super::testes::prova(nome);
        let antes = super::testes::textos(&sao, "");
        let textos: Vec<String> = {
            let motor = motor().unwrap();
            let pdf = motor.abrir(&sao, None).unwrap();
            (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
        };
        for campo in ["/Contents ", "/Font ", "/F1 ", "/Kids [ ", "/FontDescriptor ", "/FontFile2 ", "/ToUnicode ", "/Resources ", "/DescendantFonts [ "] {
            for onde in memchr::memmem::find_iter(&sao, campo.as_bytes()).filter_map(|i| {
                let fim = i + campo.len() + sao[i + campo.len()..].iter().take_while(|c| c.is_ascii_digit()).count();
                sao[fim..].starts_with(b" 0 R").then_some(fim - 1)
            }) {
                for mais in [1, 5] {
                    let b = com_outro_algarismo(&sao, onde, mais);
                    let p = provar((&sao, &textos), &b, "");
                    assert!(p.caladas.is_empty(), "{nome}, {campo}em {onde}, +{mais}: {:?} {}", p.caladas, p.motivo);
                    // Duas páginas com o mesmo desenho, e outro que não é de ninguém: não se sabe de qual delas ele é.
                    assert!(campo == "/Contents " || super::testes::textos(&p.pdf, "") == antes, "{nome}, {campo}em {onde}, +{mais}");
                }
            }
        }
    }
}

/// O nome da letra numa página aponta para um jeito de desenhar que a outra usa. A letra volta, porque na outra página ela tem o
/// mesmo nome, e o que a outra usa não muda.
#[test]
fn a_outra_pagina_nao_muda() {
    let sao = super::testes::prova("dia-a-dia/folheto");
    let antes = super::testes::textos(&sao, "");
    let textos: Vec<String> = {
        let motor = motor().unwrap();
        let pdf = motor.abrir(&sao, None).unwrap();
        (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
    };
    let onde = memchr::memmem::rfind(&sao, b"/F6 6 0 R").unwrap() + 4;
    let p = provar((&sao, &textos), &com_outro_algarismo(&sao, onde, 1), "");
    assert!(p.caladas.is_empty() && p.motivo.contains("\"pagina\":2"), "{:?} {}", p.caladas, p.motivo);
    assert_eq!(super::testes::textos(&p.pdf, ""), antes);
    // Na mesma página, dois nomes para uma letra só, e na outra cada nome tem a sua.
    let onde = memchr::memmem::rfind(&sao, b"/F5 5 0 R").unwrap() + 4;
    let p = provar((&sao, &textos), &com_outro_algarismo(&sao, onde, 1), "");
    assert_eq!((p.caladas.len(), p.certas), (0, 2), "{}", p.motivo);
}

/// Se não se sabe o que era, o campo sai: há leitores que não abrem a página por causa dele.
#[test]
fn o_que_nao_serve_sai() {
    let sao = super::testes::prova("ficha-com-contas");
    let onde = memchr::memmem::find(&sao, b"/Annots ").unwrap() + 8;
    let fim = onde + sao[onde..].iter().take_while(|c| c.is_ascii_digit()).count();
    assert!(sao[fim..].starts_with(b" 0 R"));
    for mais in 1..10 {
        let Ok((Conserto::Consertado(_), novo)) = consertar(&com_outro_algarismo(&sao, fim - 1, mais), "", None) else { panic!("+{mais}: em ordem") };
        let doc = lopdf::Document::load_mem(&novo).unwrap();
        for (_, id) in doc.get_pages() {
            let pagina = doc.get_dictionary(id).unwrap();
            assert!(pagina.get(b"Annots").is_err() || doc.get_dict_in_dict(pagina, b"Annots").is_err() && pagina.get(b"Annots").and_then(|o| doc.dereference(o)).is_ok_and(|(_, o)| o.as_array().is_ok()), "+{mais}");
        }
    }
}

/// Uma página que a lista tem duas vezes: o que falta nela falta nas duas.
#[test]
fn a_pagina_que_aparece_duas_vezes() {
    let sao = super::testes::prova("pagina-repetida");
    let textos: Vec<String> = {
        let motor = motor().unwrap();
        let pdf = motor.abrir(&sao, None).unwrap();
        (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
    };
    for (campo, onde) in [&b"/Contents "[..], b"/Font "].into_iter().map(|c| (c, memchr::memmem::find(&sao, c).unwrap() + c.len())) {
        for mais in 1..10 {
            let p = provar((&sao, &textos), &com_outro_algarismo(&sao, onde, mais), "");
            assert!(p.caladas.is_empty(), "{} +{mais}: {:?} {}", String::from_utf8_lossy(campo), p.caladas, p.motivo);
        }
    }
}

/// O mesmo com o que não está em página nenhuma: volta, ou a tela diz que pode faltar.
#[test]
fn o_numero_do_sumario_do_formulario_e_dos_links_tambem() {
    let sao = super::testes::prova("inteiro");
    let antes = Retrato::de(&sao).unwrap();
    for (campo, onde_diz) in [("/Outlines ", 0), ("/First ", 0), ("/Last ", 0), ("/Next ", 0), ("/Fields [ ", 1), ("/Info ", 4), ("/Pages ", 5)] {
        let achados: Vec<usize> = memchr::memmem::find_iter(&sao, campo.as_bytes()).filter_map(|i| {
            let fim = i + campo.len() + sao[i + campo.len()..].iter().take_while(|c| c.is_ascii_digit()).count();
            sao[fim..].starts_with(b" 0 R").then_some(fim - 1)
        }).collect();
        assert!(!achados.is_empty(), "{campo}");
        for (onde, mais) in achados.into_iter().flat_map(|i| [1, 3, 5].map(|m| (i, m))) {
            let b = com_outro_algarismo(&sao, onde, mais);
            let Ok((Conserto::Consertado(c), novo)) = consertar(&b, "", None) else { panic!("{campo}em {onde}, +{mais}: em ordem") };
            let ditas = [c.sumario, c.formulario, c.anexos, c.links, c.escondido, false];
            let mudou = Retrato::de(&novo).map_or(vec!["tudo"], |r| antes.mudou(&r));
            assert!(ditas[onde_diz] || mudou.is_empty(), "{campo}em {onde}, +{mais}: {mudou:?} {c:?}");
        }
    }
}

/// O PDF sem uma página, apagada como manda o formato: a lista de antes fica no arquivo, e a página também. `solta`: o índice não
/// diz que ela saiu, como fazem muitos programas. Devolve também onde começa a lista nova, e o que havia na de antes.
fn sem_a_pagina(sao: &[u8], qual: usize, solta: bool) -> Option<(Vec<u8>, usize, Vec<u32>)> {
    let doc = Document::load_mem(sao).ok()?;
    let numero = doc.catalog().ok()?.get(b"Pages").ok()?.as_reference().ok()?.0;
    let lista = doc.get_dictionary((numero, 0)).ok()?;
    let filhos: Vec<u32> = lista.get(b"Kids").ok()?.as_array().ok()?.iter().map(|o| o.as_reference().map(|r| r.0)).collect::<Result<_, _>>().ok()?;
    if qual >= filhos.len() || filhos.len() < 3 || lista.get(b"Count").ok()?.as_i64().ok()? != filhos.len() as i64 {
        return None;
    }
    let ficam: String = filhos.iter().enumerate().filter(|(i, _)| *i != qual).map(|(_, n)| format!("{n} 0 R ")).collect();
    let onde = memchr::memmem::rfind(sao, b"startxref")? + 9;
    let antes: String = sao[onde..].iter().skip_while(|c| c.is_ascii_whitespace()).take_while(|c| c.is_ascii_digit()).map(|c| *c as char).collect();
    let mut b = sao.to_vec();
    b.extend(b"\n");
    let lugar = b.len();
    b.extend(format!("{numero} 0 obj\n<< /Type /Pages /Count {} /Kids [ {ficam}] >>\nendobj\n", filhos.len() - 1).bytes());
    let indice = b.len();
    let livre = if solta { String::new() } else { format!("{} 1\n0000000000 00001 f \n", filhos[qual]) };
    let raiz = doc.trailer.get(b"Root").ok()?.as_reference().ok()?.0;
    b.extend(format!("xref\n{numero} 1\n{lugar:010} 00000 n \n{livre}trailer\n<< /Size {} /Root {raiz} 0 R /Prev {antes} >>\nstartxref\n{indice}\n%%EOF\n", doc.max_id + 1).bytes());
    Some((b, lugar, filhos))
}

/// Troca cada algarismo da lista de um PDF que já teve páginas apagadas, uma de cada vez, e diz no que deu cada troca, com o motivo.
fn na_lista(inteiro: &[u8], senha: &str, quais: &[usize], solta: bool) -> Option<Vec<(&'static str, String)>> {
    let (primeira, outras) = quais.split_first()?;
    let (sao, lista, havia) = outras.iter().try_fold(sem_a_pagina(inteiro, *primeira, solta)?, |(b, ..), q| sem_a_pagina(&b, *q, solta))?;
    let r = consertar(&sao, senha, None).unwrap().0;
    if !matches!(r, Conserto::EmOrdem { .. }) {
        return Some(vec![("SÃO, E NÃO EM ORDEM", format!("{r:?}"))]);
    }
    let textos: Vec<String> = {
        let motor = motor().unwrap();
        let pdf = motor.abrir(&sao, Some(senha)).unwrap();
        (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
    };
    let comeco = lista + memchr::memchr(b'[', &sao[lista..])? + 1;
    let fim = comeco + memchr::memchr(b']', &sao[comeco..])?;
    let trocas = apontados(&sao).into_iter().filter(|i| (comeco..fim).contains(i)).flat_map(|i| (1..10).map(move |m| (i, m)));
    Some(trocas.map(|(onde, mais)| {
        let b = com_outro_algarismo(&sao, onde, mais);
        let p = provar((&sao, &textos), &b, senha);
        let avisou = ["incerta", "ultimaMudanca", "semOrdem", "listaAntiga"].iter().any(|a| p.motivo.contains(&format!("\"{a}\":true"))) || !p.motivo.contains("\"faltas\":[]") || !p.motivo.contains("\"semLugar\":0");
        // A lista ficou igual à de quem apagou a página vizinha: não há o que notar, a não ser que o índice diga qual saiu.
        let ficou = String::from_utf8_lossy(&b[comeco..fim]).into_owned();
        let mut antes = havia.iter();
        let de_outra = ficou.split(" 0 R").filter_map(|n| n.trim().parse::<u32>().ok()).all(|n| antes.any(|a| *a == n));
        let deu = match () {
            () if p.certas == textos.len() => "tudo certo",
            () if p.motivo.contains("em-ordem") && de_outra && solta => "em ordem, como se fosse outra a apagada",
            () if p.motivo.contains("em-ordem") => "EM ORDEM, E NÃO",
            () if !avisou => "SEM AVISO",
            () => "avisou",
        };
        (deu, format!("{ficou} {}", p.motivo.chars().take(200).collect::<String>()))
    }).collect())
}

/// Num PDF que já teve uma página apagada, a que falta e a que saiu parecem a mesma coisa.
#[test]
fn depois_de_apagar_uma_pagina_a_lista_com_um_numero_trocado_avisa() {
    let uma = (0..3).flat_map(|i| [(vec![i], true), (vec![i], false)]);
    // Apagadas em duas vezes, e o índice diz quais foram.
    let duas = [(vec![2, 0], false), (vec![0, 1], false)];
    let casos: Vec<(Vec<usize>, bool)> = uma.chain(duas).collect();
    for (nome, inteiro, senha) in provas().into_iter().filter(|(n, _, _)| ["misturado", "giradas", "moderno"].contains(&n.as_str())) {
        for (quais, solta) in &casos {
            // Uma lista de menos de três não perde mais nenhuma.
            let Some(v) = na_lista(&inteiro, senha, quais, *solta) else {
                assert!(quais.len() > 1 && nome != "giradas", "{nome}, sem {quais:?}");
                continue;
            };
            assert!(v.iter().any(|(deu, _)| *deu == "avisou"), "{nome}");
            for (deu, motivo) in v {
                assert!(deu.starts_with(char::is_lowercase), "{nome}, sem {quais:?}, {solta}: {deu} {motivo}");
            }
        }
    }
}

/// O mesmo em todos os PDFs de prova. `PARTE=0/4`, como acima.
#[test]
#[ignore]
fn um_algarismo_na_lista_depois_de_apagar() {
    let parte = std::env::var("PARTE").unwrap_or("0/1".into());
    let (parte, de) = parte.split_once('/').map(|(a, b)| (a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
    let mut contas: BTreeMap<String, usize> = BTreeMap::new();
    for (nome, inteiro, senha) in provas().into_iter().filter(|(n, b, s)| s.is_empty() && !JA_ESTRAGADOS.iter().any(|r| n.contains(r)) && b.len() <= 400_000) {
        let quais = (0..12).map(|i| vec![i]).chain((0..4).flat_map(|i| (0..4).map(move |j| vec![i, j])));
        for (quais, solta) in quais.flat_map(|v| [(v.clone(), true), (v, false)]).skip(parte).step_by(de) {
            let como = format!("{} {}", if quais.len() == 1 { "uma," } else { "duas," }, if solta { "solta" } else { "livre" });
            for (deu, motivo) in na_lista(&inteiro, senha, &quais, solta).unwrap_or_default() {
                *contas.entry(format!("{como}: tudo")).or_default() += 1;
                *contas.entry(format!("{como}: {deu}")).or_default() += 1;
                if deu.starts_with(char::is_uppercase) {
                    println!("{deu}: {nome}, sem {quais:?}, {como}: {motivo}");
                }
            }
        }
    }
    println!("TUDO {contas:?}");
}
