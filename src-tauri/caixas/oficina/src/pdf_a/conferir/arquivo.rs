//! As regras de como o arquivo se escreve: o começo, o fim, o índice e o jeito de cada objeto.

use super::bruto::{defeito, Bruto, Pedaco};
use super::Olhar;
use lopdf::xref::XrefEntry;
use crate::cobrir::limpo::{abrir_com, chega_ao_fim};
use lopdf::{dictionary, Dictionary, Document, Object};
use std::collections::BTreeSet;

fn quebra(b: &[u8]) -> usize {
    match b {
        [b'\r', b'\n', ..] => 2,
        [b'\r' | b'\n', ..] => 1,
        _ => 0,
    }
}

/// `antes`: o byte de antes é o fim de uma linha.
fn depois_de_quebra(b: &[u8], i: usize) -> bool {
    i == 0 || matches!(b[i - 1], b'\n' | b'\r')
}

pub fn conferir(o: &mut Olhar, b: &[u8], pdf: &Document) {
    // O começo: a versão sozinha na linha, e uma linha que diz que o arquivo não é texto.
    let cabeca = b.starts_with(b"%PDF-1.") && matches!(b.get(7), Some(b'0'..=b'7'));
    let salto = quebra(b.get(8..).unwrap_or_default());
    if !cabeca || salto == 0 {
        o.falta("6.1.2-1");
    }
    if !b.get(8 + salto..13 + salto).is_some_and(|m| m[0] == b'%' && m[1..].iter().all(|c| *c > 127)) {
        o.falta("6.1.2-2");
    }
    // O fim.
    match b.windows(5).rposition(|j| j == b"%%EOF") {
        Some(i) => {
            let resto = &b[i + 5..];
            if resto.len() != quebra(resto) {
                o.falta("6.1.3-3");
            }
        }
        None => o.falta("6.1.3-3"),
    }
    let identidade = pdf.trailer.get(b"ID").ok().and_then(|i| pdf.dereference(i).ok()).and_then(|(_, i)| i.as_array().ok());
    if !identidade.is_some_and(|v| v.len() == 2 && v.iter().all(|i| matches!(i, Object::String(s, _) if !s.is_empty()))) {
        o.falta("6.1.3-1");
    }
    if pdf.trailer.has(b"Encrypt") || pdf.encryption_state.is_some() {
        // Cifrado, nada do que está escrito se confere.
        return o.falta("6.1.3-2");
    }
    if pdf.xref_recovery.is_some() {
        o.falta("índice");
    }
    indices(o, b);
    if pdf.reference_table.entries.len() > 8_388_607 {
        o.falta("6.1.13-7");
    }
    for (numero, lugar) in &pdf.reference_table.entries {
        match lugar {
            XrefEntry::Normal { offset, generation } => objeto(o, b, *offset as usize, *numero, *generation, pdf),
            XrefEntry::Compressed { container, .. } => {
                o.pacotes.insert(*container);
            }
            _ => {}
        }
    }
    for pacote in std::mem::take(&mut o.pacotes) {
        let aberto = pdf.objects.get(&(pacote, 0)).and_then(|p| p.as_stream().ok()).and_then(|s| s.get_plain_content().ok());
        match aberto {
            Some(dentro) => Bruto { b: &dentro, i: 0 }.filter_map(|p| defeito(&p)).for_each(|r| o.falta(r)),
            None => o.falta("pacote"),
        }
    }
}

/// Segue os índices do último ao primeiro.
fn indices(o: &mut Olhar, b: &[u8]) {
    let numero = |de: usize| {
        let mut l = Bruto { b, i: de };
        match l.next() {
            Some(Pedaco::Numero(n)) => std::str::from_utf8(n).ok()?.parse::<usize>().ok(),
            _ => None,
        }
    };
    let Some(i) = b.windows(9).rposition(|j| j == b"startxref") else { return o.falta("índice") };
    let mut por_ver: Vec<usize> = numero(i + 9).into_iter().collect();
    let mut vistos = BTreeSet::new();
    while let Some(de) = por_ver.pop() {
        if !vistos.insert(de) {
            continue;
        }
        let Some(aqui) = b.get(de..) else { return o.falta("índice") };
        let depois = if let Some(resto) = aqui.strip_prefix(b"xref") {
            let q = quebra(resto);
            if q == 0 || !resto.get(q).is_some_and(u8::is_ascii_digit) {
                o.falta("6.1.4-2");
            }
            let Some(fim) = aqui.windows(7).position(|j| j == b"trailer") else { return o.falta("índice") };
            o.se(!tabela(&resto[q..fim - 4]), "índice");
            de + fim
        } else {
            o.se(lista(b, de).is_none(), "índice");
            de
        };
        // O índice antigo e o que anda junto se anunciam no dicionário do fim, sem nada dentro que confunda.
        let ate = b[depois..].windows(6).position(|j| j == b"stream" || j == b"startx").map_or(b.len(), |f| depois + f);
        let ficha = &b[depois..ate];
        Bruto { b: ficha, i: 0 }.filter_map(|p| defeito(&p)).for_each(|r| o.falta(r));
        for chave in [&b"/Prev"[..], b"/XRefStm"] {
            if let Some(k) = ficha.windows(chave.len()).position(|j| j == chave) {
                por_ver.extend(numero(depois + k + chave.len()));
            }
        }
    }
}

/// O índice antigo: de cada trecho, por onde começa e quantas linhas tem, e cada linha com vinte bytes.
fn tabela(mut b: &[u8]) -> bool {
    while !b.trim_ascii().is_empty() {
        let linha = b.iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(b.len());
        let mut numeros = b[..linha].split(|c| *c == b' ').filter(|n| !n.is_empty()).map(|n| std::str::from_utf8(n).ok()?.parse::<usize>().ok());
        let (Some(Some(_)), Some(Some(quantas)), None) = (numeros.next(), numeros.next(), numeros.next()) else { return false };
        b = &b[linha + quebra(&b[linha..])..];
        let Some((linhas, resto)) = quantas.checked_mul(20).and_then(|n| b.split_at_checked(n)) else { return false };
        let boa = |l: &[u8]| {
            l[..10].iter().chain(&l[11..16]).all(u8::is_ascii_digit) && l[10] == b' ' && l[16] == b' ' && matches!(l[17], b'n' | b'f') && matches!(&l[18..], b" \n" | b" \r" | b"\r\n")
        };
        if !linhas.chunks(20).all(boa) {
            return false;
        }
        b = resto;
    }
    true
}

/// O índice de hoje, que é uma lista comprimida: chega ao fim, tem o tamanho que diz, e aponta para objetos de verdade.
fn lista(b: &[u8], de: usize) -> Option<()> {
    let mut l = Bruto { b, i: de };
    let mut ficha: Vec<Pedaco> = Vec::new();
    loop {
        match l.next()? {
            Pedaco::Palavra(b"stream") => break,
            // Uma lista com muitos buracos diz cada trecho, e pode ter dezenas de milhares.
            p if ficha.len() < 10_000_000 => ficha.push(p),
            _ => return None,
        }
    }
    let onde = |chave: &[u8]| ficha.iter().position(|p| matches!(p, Pedaco::Nome(n) if *n == chave));
    let numeros = |chave: &[u8]| -> Option<Vec<usize>> {
        ficha[onde(chave)? + 1..].iter().map_while(|p| if let Pedaco::Numero(n) = p { Some(std::str::from_utf8(n).ok()?.parse().ok()) } else { None }).collect()
    };
    let um = |chave: &[u8]| numeros(chave)?.first().copied();
    if !matches!(ficha.get(onde(b"Type")? + 1), Some(Pedaco::Nome(b"XRef"))) {
        return None;
    }
    let comeco = l.i + quebra(b.get(l.i..)?);
    let dentro = b.get(comeco..comeco.checked_add(um(b"Length")?)?)?;
    let aberto = match onde(b"Filter") {
        None => dentro.to_vec(),
        Some(i) if matches!(ficha.get(i + 1), Some(Pedaco::Nome(b"FlateDecode"))) && chega_ao_fim(dentro) => {
            let mut parametros = Dictionary::new();
            for k in ["Predictor", "Columns", "Colors", "BitsPerComponent"] {
                if let Some(n) = um(k.as_bytes()) {
                    parametros.set(k, n as i64);
                }
            }
            abrir_com(dictionary! { "Filter" => "FlateDecode", "DecodeParms" => parametros }, dentro.to_vec())?
        }
        Some(_) => return None,
    };
    let &[a, m, z] = &numeros(b"W")?[..] else { return None };
    let trechos = numeros(b"Index").or_else(|| Some(vec![0, um(b"Size")?]))?;
    if [a, m, z].iter().any(|n| *n > 8) || trechos.len() % 2 != 0 {
        return None;
    }
    let mut linhas = aberto.chunks_exact((a + m + z).max(1));
    let valor = |v: &[u8]| v.iter().fold(0usize, |n, b| n << 8 | usize::from(*b));
    for t in trechos.chunks(2) {
        for numero in t[0]..t[0].checked_add(t[1])? {
            let linha = linhas.next()?;
            let (tipo, onde, geracao) = (if a == 0 { 1 } else { valor(&linha[..a]) }, valor(&linha[a..a + m]), valor(&linha[a + m..]));
            let boa = match tipo {
                0 | 2 => true,
                1 => b.get(onde..)?.starts_with(format!("{numero} {geracao} obj").as_bytes()),
                _ => false,
            };
            if !boa {
                return None;
            }
        }
    }
    (linhas.next().is_none() && linhas.remainder().is_empty()).then_some(())
}

fn objeto(o: &mut Olhar, b: &[u8], de: usize, numero: u32, geracao: u16, pdf: &Document) {
    let cabeca = format!("{numero} {geracao} obj");
    let inicio = b.get(de..).unwrap_or_default();
    if !inicio.starts_with(cabeca.as_bytes()) || !depois_de_quebra(b, de) || quebra(&inicio[cabeca.len()..]) == 0 {
        o.falta("6.1.9-1");
    }
    let Some(corpo) = inicio.windows(3).position(|j| j == b"obj").map(|i| de + i + 3) else { return o.falta("6.1.9-1") };
    let mut l = Bruto { b, i: corpo };
    // O tamanho que está escrito, porque a biblioteca corrige o errado: um número, ou a referência de um.
    let (mut tamanho, mut logo_depois) = (None, false);
    let fim = loop {
        let Some(p) = l.next() else { return o.falta("6.1.9-1") };
        if std::mem::take(&mut logo_depois) {
            if let Pedaco::Numero(n) = p {
                let n: Option<i64> = std::str::from_utf8(n).ok().and_then(|n| n.parse().ok());
                let mut resto = Bruto { b, i: l.i };
                let referencia = matches!((resto.next(), resto.next()), (Some(Pedaco::Numero(b"0")), Some(Pedaco::Palavra(b"R"))));
                tamanho = if referencia { n.and_then(|n| pdf.get_object((n as u32, 0)).ok()?.as_i64().ok()) } else { n };
            }
        }
        logo_depois = tamanho.is_none() && matches!(p, Pedaco::Nome(b"Length"));
        if let Some(r) = defeito(&p) {
            o.falta(r);
        }
        match p {
            Pedaco::Palavra(b"stream") => {
                let q = match b.get(l.i..) {
                    Some([b'\r', b'\n', ..]) => 2,
                    Some([b'\n', ..]) => 1,
                    // Os leitores aceitam: o conteúdo começa depois.
                    Some([b'\r', ..]) => {
                        o.falta("6.1.7.1-2");
                        1
                    }
                    _ => return o.falta("6.1.7.1-2"),
                };
                let comeco = l.i + q;
                let ate = tamanho.and_then(|t| comeco.checked_add(usize::try_from(t).ok()?));
                let depois = ate.and_then(|a| b.get(a..)).unwrap_or_default();
                let q = quebra(depois);
                if q == 0 || !depois[q..].starts_with(b"endstream") {
                    return o.falta("6.1.7.1-1");
                }
                l.i = ate.unwrap_or(comeco) + q + 9;
            }
            Pedaco::Palavra(b"endobj") => break l.i,
            Pedaco::Palavra(b"obj") => return o.falta("6.1.9-1"),
            _ => {}
        }
    };
    if !depois_de_quebra(b, fim - 6) || quebra(&b[fim..]) == 0 {
        o.falta("6.1.9-1");
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    /// O PDF em que faltam muitos números diz um trecho para cada um dos que há.
    #[test]
    fn a_lista_com_muitos_buracos() {
        let (mut b, mut trechos, mut linhas) = (Vec::new(), String::new(), Vec::new());
        for n in (1..20_001).step_by(2) {
            linhas.extend([&[1][..], &(b.len() as u32).to_be_bytes(), &[0, 0]].concat());
            trechos += &format!("{n} 1 ");
            b.extend_from_slice(format!("{n} 0 obj\nnull\nendobj\n").as_bytes());
        }
        let com = |ate: usize| {
            let mut b = b.clone();
            let de = b.len();
            b.extend_from_slice(format!("20001 0 obj\n<</Type/XRef/Size 20002/W[1 4 2]/Index[{trechos}]/Length {ate}>>stream\n").as_bytes());
            b.extend_from_slice(&linhas[..ate]);
            lista(&b, de).is_some()
        };
        assert!(com(linhas.len()));
        assert!(!com(linhas.len() - 7), "falta uma linha");
    }
}
