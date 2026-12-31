//! As regras das letras: tudo o que se escreve à vista vai dentro do arquivo, com a mesma largura nos dois lugares.

use super::desenhos::Uso;
use crate::cobrir::letra::{nomes_dos_sinais, sinal_de_sempre};
use crate::cobrir::limpo::{aberto, nome, numeros, texto};
use crate::cobrir::mapa::Mapa;
use crate::inteiro::Inteiro;
use crate::pdf_a::letra::postscript::mapa_bem_escrito;
use crate::pdf_a::letra::programa::{bytes, Bytes, Programa, Qual, TrueType};
use lopdf::{Dictionary, Object};
use std::collections::{BTreeSet, HashMap};

type Regras = BTreeSet<&'static str>;

const DE_SEMPRE: [&str; 14] = [
    "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique", "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Times-Roman", "Times-Bold",
    "Times-Italic", "Times-BoldItalic", "Symbol", "ZapfDingbats",
];

/// Quantos bytes tem cada código.
pub fn largo(pdf: &Inteiro, f: &Dictionary) -> usize {
    if nome(pdf, f, "Subtype") != b"Type0" {
        return 1;
    }
    match pdf.campo(f, "Encoding") {
        Some(Object::Stream(s)) => aberto(pdf, s).and_then(|b| Mapa::ler(&b).largo).unwrap_or(2),
        _ => 2,
    }
}

pub fn conferir(pdf: &Inteiro, f: &Dictionary, uso: &Uso, r: &mut Regras) {
    let mut se = |errado: bool, regra| {
        if errado {
            r.insert(regra);
        }
    };
    let tipo = nome(pdf, f, "Subtype");
    se(nome(pdf, f, "Type") != b"Font", "6.2.11.2-1");
    se(!matches!(tipo, b"Type1" | b"MMType1" | b"TrueType" | b"Type3" | b"Type0"), "6.2.11.2-2");
    se(tipo != b"Type3" && nome(pdf, f, "BaseFont").is_empty(), "6.2.11.2-3");
    if tipo == b"Type0" {
        return composta(pdf, f, uso, r);
    }
    let n = |k: &str| pdf.campo(f, k).and_then(|n| n.as_i64().ok());
    let medidas = pdf.dicionario(f, "FontDescriptor");
    let dentro = medidas.and_then(|m| bytes(pdf, m)).filter(|b| b.inteiro);
    let larguras = numeros(pdf, f.get(b"Widths").ok());
    // Só destas o leitor sabe as larguras sem o PDF as dizer.
    let de_sempre = tipo != b"TrueType" && std::str::from_utf8(nome(pdf, f, "BaseFont")).is_ok_and(|n| DE_SEMPRE.contains(&n));
    let sozinha = dentro.is_none() && de_sempre && !f.has(b"Widths") && !f.has(b"FirstChar") && !f.has(b"LastChar");
    if !sozinha {
        se(n("FirstChar").is_none(), "6.2.11.2-4");
        se(n("LastChar").is_none(), "6.2.11.2-5");
        se(!matches!((n("FirstChar"), n("LastChar")), (Some(a), Some(b)) if b - a + 1 == larguras.len() as i64), "6.2.11.2-6");
    }
    se(!trocas_certas(pdf, f), "6.2.11.8-1");
    if tipo == b"Type3" {
        let desenhos = pdf.dicionario(f, "CharProcs");
        return se(!desenhos.is_some_and(|d| d.iter().all(|(_, o)| matches!(pdf.seguir(o), Some(Object::Stream(_))))), "letra");
    }
    let Some(Bytes { b, chave, tipo: qual, .. }) = dentro else {
        se(uso.visivel || medidas.is_some_and(|m| ["FontFile", "FontFile2", "FontFile3"].iter().any(|k| m.has(k.as_bytes()))), "6.2.11.4.1-1");
        // O texto sem tinta de um escaneado não precisa da letra, mas também não pode ter um sinal que não existe.
        let tabela = match pdf.campo(f, "Encoding") {
            Some(Object::Name(n)) => n,
            Some(Object::Dictionary(e)) => nome(pdf, e, "BaseEncoding"),
            _ => b"",
        };
        let base = matches!(tabela, b"" | b"StandardEncoding" | b"WinAnsiEncoding" | b"MacRomanEncoding").then_some("StandardEncoding");
        let nomes = nomes_dos_sinais(pdf, f, base);
        se(uso.escondidos.iter().any(|c| matches!(&nomes[*c as usize & 255][..], b"" | b".notdef")), "6.2.11.8-1");
        let de_sinais = medidas.and_then(|m| pdf.campo(m, "Flags")).and_then(|n| n.as_i64().ok()).unwrap_or(0) & 4 != 0;
        let boa = |n: &[u8]| matches!(n, b"MacRomanEncoding" | b"WinAnsiEncoding");
        let tabela = match pdf.campo(f, "Encoding") {
            Some(Object::Name(n)) => boa(n),
            Some(Object::Dictionary(e)) => boa(nome(pdf, e, "BaseEncoding")) && !e.has(b"Differences"),
            _ => false,
        };
        return se(tipo == b"TrueType" && if de_sinais { f.has(b"Encoding") } else { !tabela }, "6.2.11.6-2");
    };
    let serve = bem_guardada(&b, chave, &qual) && match (tipo, chave) {
        (b"TrueType", "FontFile2") | (b"Type1" | b"MMType1", "FontFile") => true,
        (b"Type1" | b"MMType1", "FontFile3") => matches!(&qual[..], b"Type1C" | b"OpenType"),
        (b"TrueType", "FontFile3") => qual == b"OpenType",
        _ => false,
    };
    let Some(p) = Programa::ler(&b).filter(|_| serve) else { return se(true, "6.2.11.4.1-1") };
    se(!p.inteiro(&b), "6.2.11.4.1-1");
    let primeira = n("FirstChar").unwrap_or(0);
    let largura = |c: u32| usize::try_from(i64::from(c) - primeira).ok().and_then(|i| larguras.get(i).copied()).unwrap_or_else(|| {
        medidas.and_then(|m| pdf.campo(m, "MissingWidth")).and_then(|n| n.as_float_f64().ok()).unwrap_or(0.0)
    });
    let todos = uso.codigos.iter().map(|c| (*c, true)).chain(uso.escondidos.iter().map(|c| (*c, false)));
    match &p {
        Programa::TrueType(t) if tipo == b"TrueType" => {
            let de_sinais = medidas.and_then(|m| pdf.campo(m, "Flags")).and_then(|n| n.as_i64().ok()).unwrap_or(0) & 4 != 0;
            let (quantas, simbolos) = t.quantas_tabelas();
            if de_sinais {
                se(f.has(b"Encoding"), "6.2.11.6-3");
                se(quantas != 1 && !simbolos, "6.2.11.6-4");
            } else {
                se(if simbolos { quantas < 2 } else { quantas < 1 }, "6.2.11.6-1");
                se(!tabela_boa(pdf, f, t), "6.2.11.6-2");
            }
            let nomes = nomes_dos_sinais(pdf, f, None);
            for (c, a_vista) in todos {
                let n = &nomes[c as usize & 255];
                se(n == b".notdef" || (!de_sinais && n.is_empty()), "6.2.11.8-1");
                let g = if de_sinais { t.no.pelo_codigo(c) } else { std::str::from_utf8(n).ok().and_then(|n| t.no.pelo_nome(n)) };
                glifo(&p, g.map(Qual::Lugar), largura(c), a_vista, &mut se);
            }
        }
        Programa::TrueType(_) | Programa::Cff { cid: true, .. } => se(true, "6.2.11.4.1-1"),
        _ => {
            // Um desenho sem nome é uma lista estragada.
            se(p.nomes().is_none(), "6.2.11.4.1-1");
            // Quando o PDF traz uma tabela, o que ela não diz cada leitor completa de um jeito.
            let nomes = if f.has(b"Encoding") { nomes_dos_sinais(pdf, f, None) } else { p.nomes_dos_codigos(pdf, f) };
            for (c, a_vista) in todos {
                let n = &nomes[c as usize & 255];
                se(n.is_empty() || n == b".notdef", "6.2.11.8-1");
                glifo(&p, p.pelo_nome(n), largura(c), a_vista, &mut se);
            }
            if let (Some(Object::String(lista, _)), true) = (medidas.and_then(|m| pdf.campo(m, "CharSet")), recortada(pdf, f)) {
                let ditos: BTreeSet<Vec<u8>> = lista.split(|c| *c == b'/').map(|n| n.trim_ascii().to_vec()).filter(|n| !n.is_empty() && n != b".notdef").collect();
                se(p.nomes().is_none_or(|n| n != ditos), "6.2.11.4.2-1");
            }
        }
    }
}

/// O arquivo da letra é do tipo que o PDF diz que é.
fn bem_guardada(b: &[u8], chave: &str, tipo: &[u8]) -> bool {
    let (truetype, opentype) = (b.starts_with(b"true") || b.starts_with(&[0, 1, 0, 0]), b.starts_with(b"OTTO"));
    match chave {
        "FontFile" => !truetype && !opentype && !b.starts_with(&[1, 0]),
        "FontFile2" => truetype,
        _ if tipo == b"OpenType" => truetype || opentype,
        _ => b.starts_with(&[1, 0]),
    }
}

fn glifo(p: &Programa, g: Option<Qual>, dita: f64, a_vista: bool, se: &mut impl FnMut(bool, &'static str)) {
    if !a_vista {
        return;
    }
    match g.filter(|g| p.contorno(g).is_some()) {
        Some(g) => se(!p.mesma_largura(&g, dita), "6.2.11.5-1"),
        None => se(true, "6.2.11.4.1-2"),
    }
}

/// "ABCDEF+": a letra só traz os sinais usados.
fn recortada(pdf: &Inteiro, f: &Dictionary) -> bool {
    let n = nome(pdf, f, "BaseFont");
    n.len() > 7 && n[6] == b'+' && n[..6].iter().all(u8::is_ascii_uppercase)
}

/// A lista de trocas diz um número de 0 a 255, e depois os nomes a partir dele. Fora disso, cada leitor entende uma coisa.
fn trocas_certas(pdf: &Inteiro, f: &Dictionary) -> bool {
    let Some(Object::Dictionary(e)) = pdf.campo(f, "Encoding") else {
        return matches!(pdf.campo(f, "Encoding"), None | Some(Object::Name(_)));
    };
    match pdf.campo(e, "Differences") {
        None => !e.has(b"Differences"),
        Some(Object::Array(v)) => {
            let mut c = None;
            v.iter().all(|o| match (pdf.seguir(o), c) {
                (Some(Object::Integer(n)), _) => {
                    c = Some(*n);
                    (0..256).contains(n)
                }
                (Some(Object::Name(_)), Some(n)) => {
                    c = Some(n + 1);
                    n < 256
                }
                _ => false,
            })
        }
        Some(_) => false,
    }
}

fn tabela_boa(pdf: &Inteiro, f: &Dictionary, t: &TrueType) -> bool {
    let boa = |n: &[u8]| matches!(n, b"MacRomanEncoding" | b"WinAnsiEncoding");
    match pdf.campo(f, "Encoding") {
        Some(Object::Name(n)) => boa(n),
        Some(Object::Dictionary(e)) => {
            let trocas = match pdf.campo(e, "Differences") {
                Some(Object::Array(v)) => v.iter().filter_map(|n| pdf.seguir(n)?.as_name().ok()).map(|n| std::str::from_utf8(n).unwrap_or_default()).collect(),
                _ => Vec::new(),
            };
            // Os nomes têm de ser os da lista da Adobe. Aqui só se aceitam os das letras de sempre: um a mais só custa refazer a letra.
            boa(nome(pdf, e, "BaseEncoding")) && (trocas.is_empty() || (t.no.unicode.is_some() && trocas.iter().all(|n| sinal_de_sempre(n))))
        }
        _ => false,
    }
}

/// As larguras de uma letra de dois bytes, por número de sinal; e a dos que não estão na lista.
pub fn larguras_compostas(pdf: &Inteiro, filha: &Dictionary) -> Option<(HashMap<u32, f64>, f64)> {
    let comum = pdf.campo(filha, "DW").and_then(|n| n.as_float_f64().ok()).unwrap_or(1000.0);
    let mut l = HashMap::new();
    if let Some(Object::Array(w)) = pdf.campo(filha, "W") {
        let n = |o: &Object| pdf.seguir(o).and_then(|n| n.as_float_f64().ok());
        let mut i = 0;
        while i + 1 < w.len() {
            let de = n(&w[i])? as u32;
            match pdf.seguir(&w[i + 1])? {
                Object::Array(v) => {
                    for (k, v) in (de..).zip(v) {
                        l.insert(k, n(v)?);
                    }
                    i += 2;
                }
                ate => {
                    let (ate, v) = (ate.as_float_f64().ok()? as u32, n(w.get(i + 2)?)?);
                    l.extend((de..=ate.min(0xffff)).map(|k| (k, v)));
                    i += 3;
                }
            }
        }
    }
    Some((l, comum))
}

/// A lista das larguras se entende de um jeito só: números inteiros, nada sobrando, e nenhum sinal com duas larguras.
fn larguras_certas(pdf: &Inteiro, filha: &Dictionary) -> bool {
    let Some(w) = pdf.campo(filha, "W") else { return !filha.has(b"W") };
    let Object::Array(w) = w else { return false };
    let sinal = |o: &Object| pdf.seguir(o)?.as_i64().ok().filter(|n| (0..=65535).contains(n));
    let largura = |o: &Object| pdf.seguir(o)?.as_float_f64().ok();
    let mut ditas: HashMap<i64, f64> = HashMap::new();
    let mut dizer = |n: i64, l: f64| *ditas.entry(n).or_insert(l) == l;
    let mut i = 0;
    while i < w.len() {
        let bom = match (sinal(&w[i]), w.get(i + 1).and_then(|o| pdf.seguir(o)), w.get(i + 2).and_then(largura)) {
            (Some(de), Some(Object::Array(v)), _) => {
                i += 2;
                (de..).zip(v).all(|(n, l)| largura(l).is_some_and(|l| dizer(n, l)))
            }
            (Some(de), Some(ate), Some(l)) => {
                i += 3;
                sinal(ate).is_some_and(|ate| de <= ate && (de..=ate).all(|n| dizer(n, l)))
            }
            _ => false,
        };
        if !bom {
            return false;
        }
    }
    true
}

pub fn filha<'a>(pdf: &'a Inteiro, f: &'a Dictionary) -> Option<&'a Dictionary> {
    match pdf.campo(f, "DescendantFonts") {
        Some(Object::Array(v)) => pdf.seguir(v.first()?)?.as_dict().ok(),
        _ => None,
    }
}

/// De cada código, o número do sinal. `None`: a tabela não se entende.
pub enum Numeros {
    Iguais,
    PelaTabela(Mapa),
}

impl Numeros {
    pub fn ler(pdf: &Inteiro, f: &Dictionary) -> Option<Self> {
        match pdf.campo(f, "Encoding")? {
            Object::Name(n) if matches!(&n[..], b"Identity-H" | b"Identity-V") => Some(Self::Iguais),
            Object::Stream(s) => Some(Self::PelaTabela(Mapa::ler(&aberto(pdf, s)?))).filter(|m| matches!(m, Self::PelaTabela(m) if !m.usa_outra && m.largo.is_some())),
            _ => None,
        }
    }

    pub fn de(&self, codigo: u32) -> u32 {
        match self {
            Self::Iguais => codigo,
            Self::PelaTabela(m) => m.desenhos.get(&codigo).copied().unwrap_or(0),
        }
    }
}

fn sistema(pdf: &Inteiro, d: &Dictionary) -> Option<(String, String, i64)> {
    let c = pdf.dicionario(d, "CIDSystemInfo")?;
    let t = |k: &str| match pdf.campo(c, k) {
        Some(Object::String(t, _)) => Some(texto(t)),
        _ => None,
    };
    Some((t("Registry")?, t("Ordering")?, pdf.campo(c, "Supplement")?.as_i64().ok()?))
}

fn composta(pdf: &Inteiro, f: &Dictionary, uso: &Uso, r: &mut Regras) {
    let mut se = |errado: bool, regra| {
        if errado {
            r.insert(regra);
        }
    };
    let Some(filha) = filha(pdf, f) else { return se(true, "6.2.11.2-2") };
    let tipo = nome(pdf, filha, "Subtype");
    se(nome(pdf, filha, "Type") != b"Font", "6.2.11.2-1");
    se(!matches!(tipo, b"CIDFontType0" | b"CIDFontType2"), "6.2.11.2-2");
    se(nome(pdf, filha, "BaseFont").is_empty(), "6.2.11.2-3");
    let Some(da_letra) = sistema(pdf, filha) else { return se(true, "6.2.11.3.1-1") };
    match pdf.campo(f, "Encoding") {
        Some(Object::Name(n)) if matches!(&n[..], b"Identity-H" | b"Identity-V") => {}
        Some(Object::Stream(s)) => {
            se(!sistema(pdf, &s.dict).is_some_and(|m| m.0 == da_letra.0 && m.1 == da_letra.1 && da_letra.2 <= m.2), "6.2.11.3.1-1");
            let escrito = aberto(pdf, s).unwrap_or_default();
            se(!mapa_bem_escrito(&escrito), "6.2.11.3.3-1");
            let m = Mapa::ler(&escrito);
            se(m.usa_outra || s.dict.has(b"UseCMap"), "6.2.11.3.3-3");
            se(m.em_pe != (pdf.campo(&s.dict, "WMode").and_then(|w| w.as_i64().ok()) == Some(1)), "6.2.11.3.3-2");
            se(m.desenhos.values().any(|n| *n > 65535), "6.1.13-10");
        }
        // As tabelas das línguas do Oriente que não vêm escritas no PDF: o programa não as traz, e não confere.
        _ => {
            se(true, "6.2.11.3.1-1");
            return se(true, "6.2.11.3.3-1");
        }
    }
    let Some(numeros) = Numeros::ler(pdf, f) else { return se(true, "6.2.11.3.3-1") };
    let medidas = pdf.dicionario(filha, "FontDescriptor");
    let Some(Bytes { b, chave, tipo: qual, .. }) = medidas.and_then(|m| bytes(pdf, m)).filter(|b| b.inteiro) else {
        return se(uso.visivel || medidas.is_some_and(|m| ["FontFile", "FontFile2", "FontFile3"].iter().any(|k| m.has(k.as_bytes()))), "6.2.11.4.1-1");
    };
    let serve = bem_guardada(&b, chave, &qual) && match (tipo, chave) {
        (b"CIDFontType2", "FontFile2") => true,
        (b"CIDFontType0", "FontFile3") => matches!(&qual[..], b"CIDFontType0C" | b"OpenType"),
        (b"CIDFontType2", "FontFile3") => qual == b"OpenType",
        _ => false,
    };
    let Some(p) = Programa::ler(&b).filter(|_| serve) else { return se(true, "6.2.11.4.1-1") };
    se(!p.inteiro(&b), "6.2.11.4.1-1");
    se(!larguras_certas(pdf, filha), "6.2.11.5-1");
    let Some((larguras, comum)) = larguras_compostas(pdf, filha) else { return se(true, "6.2.11.5-1") };
    let troca = match pdf.campo(filha, "CIDToGIDMap") {
        None => {
            se(tipo == b"CIDFontType2", "6.2.11.3.2-1");
            None
        }
        Some(Object::Stream(s)) => aberto(pdf, s),
        Some(o) => {
            se(tipo == b"CIDFontType2" && !matches!(o, Object::Name(n) if n == b"Identity"), "6.2.11.3.2-1");
            None
        }
    };
    se(uso.quebrado, "6.2.11.4.1-2");
    for (c, a_vista) in uso.codigos.iter().map(|c| (*c, true)).chain(uso.escondidos.iter().map(|c| (*c, false))) {
        let cid = numeros.de(c);
        let g = match &troca {
            Some(t) if tipo == b"CIDFontType2" => {
                t.get(2 * cid as usize..2 * cid as usize + 2).map(|n| u16::from_be_bytes([n[0], n[1]])).filter(|g| usize::from(*g) < p.quantos()).map(Qual::Lugar)
            }
            _ if tipo == b"CIDFontType2" => u16::try_from(cid).ok().filter(|g| usize::from(*g) < p.quantos()).map(Qual::Lugar),
            _ => p.pelo_numero(cid),
        };
        se(cid == 0 || g.as_ref().is_none_or(|g| *g == Qual::Lugar(0)), "6.2.11.8-1");
        glifo(&p, g, larguras.get(&cid).copied().unwrap_or(comum), a_vista, &mut se);
    }
    if let (Some(Object::Stream(s)), true) = (medidas.and_then(|m| pdf.campo(m, "CIDSet")), recortada(pdf, f)) {
        let ditos = aberto(pdf, s).unwrap_or_default();
        let tem = |n: usize| ditos.get(n / 8).is_some_and(|b| b & (0x80 >> (n % 8)) != 0);
        let da_letra: Option<BTreeSet<usize>> = match &p {
            Programa::Cff { cid: true, .. } => p.numeros(),
            _ if troca.is_none() => Some((0..p.quantos()).collect()),
            _ => None,
        };
        // O zero é o sinal que falta: dizer ou não dizer dá no mesmo.
        se(da_letra.is_none_or(|n| (1..(ditos.len() * 8).max(p.quantos())).any(|i| tem(i) != n.contains(&i))), "6.2.11.4.2-2");
    }
}
