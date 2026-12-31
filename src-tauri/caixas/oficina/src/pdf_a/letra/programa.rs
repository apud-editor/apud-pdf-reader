//! O arquivo de uma letra que vai dentro do PDF: quantos desenhos tem, quanto cada um anda e como é.

use super::contorno::{do_tipo1, Contorno};
use super::larguras::{self, Larguras};
use crate::cobrir::fontes::{tabelas, NoTrueType};
use crate::cobrir::letra::{nomes_dos_sinais, unicode_do_nome};
use crate::cobrir::limpo::{aberto, inteiro, nome};
use crate::cobrir::tipo1::Tipo1;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use ttf_parser::{cff, GlyphId, RawFaceTables};

/// Os bytes de uma letra, abertos, e onde o PDF os guarda.
pub struct Bytes {
    pub b: Vec<u8>,
    /// "FontFile", "FontFile2" ou "FontFile3".
    pub chave: &'static str,
    pub tipo: Vec<u8>,
    /// Nada se perdeu ao abrir.
    pub inteiro: bool,
}

pub fn bytes(pdf: &Inteiro, medidas: &Dictionary) -> Option<Bytes> {
    ["FontFile", "FontFile2", "FontFile3"].into_iter().find_map(|chave| match pdf.campo(medidas, chave) {
        Some(Object::Stream(s)) => Some(Bytes { b: aberto(pdf, s)?, chave, tipo: nome(pdf, &s.dict, "Subtype").to_vec(), inteiro: inteiro(pdf, s) }),
        _ => None,
    })
}

pub struct TrueType<'a> {
    face: ttf_parser::Face<'a>,
    pub tabelas: BTreeMap<[u8; 4], &'a [u8]>,
    pub no: NoTrueType<'a>,
}

pub enum Programa<'a> {
    TrueType(Box<TrueType<'a>>),
    /// `cid`: os desenhos têm número, e não nome.
    Cff { t: Box<cff::Table<'a>>, cid: bool, larguras: Larguras },
    Tipo1(Box<Tipo1>),
}

/// De que desenho se fala: pelo lugar no arquivo ou pelo nome.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Qual<'a> {
    Lugar(u16),
    Nome(Cow<'a, [u8]>),
}

impl<'a> Programa<'a> {
    pub fn ler(b: &'a [u8]) -> Option<Self> {
        match b.get(..4)? {
            b"OTTO" | b"true" | [0, 1, 0, 0] => {
                let t = tabelas(b)?;
                if let Some(c) = t.get(b"CFF ") {
                    return Self::cff(c);
                }
                let de = |n: &[u8; 4]| t.get(n).copied();
                let face = ttf_parser::Face::from_raw_tables(RawFaceTables {
                    head: de(b"head")?,
                    hhea: de(b"hhea")?,
                    maxp: de(b"maxp")?,
                    hmtx: de(b"hmtx"),
                    glyf: de(b"glyf"),
                    loca: de(b"loca"),
                    ..RawFaceTables::default()
                }).ok()?;
                face.tables().glyf?;
                face.tables().hmtx?;
                let no = NoTrueType::novo(&t);
                Some(Self::TrueType(Box::new(TrueType { face, tabelas: t, no })))
            }
            [1, 0, ..] => Self::cff(b),
            _ => Some(Self::Tipo1(Box::new(Tipo1::ler(b)?))),
        }
    }

    fn cff(b: &'a [u8]) -> Option<Self> {
        let t = Box::new(cff::Table::parse(b)?);
        // Só as de números se perguntam pelo número.
        let cid = t.glyph_cid(GlyphId(0)).is_some();
        Some(Self::Cff { t, cid, larguras: larguras::ler(b)? })
    }

    /// Quantos pontos da régua da letra fazem mil.
    pub fn escala(&self) -> f64 {
        match self {
            Self::TrueType(t) => 1000.0 / f64::from(t.face.units_per_em()),
            Self::Cff { larguras, .. } => larguras.escala,
            Self::Tipo1(t) => t.matriz.first().map_or(1.0, |m| m * 1000.0),
        }
    }

    /// O tamanho da régua, para uma letra nova não mudar os números desta.
    pub fn regua(&self) -> f64 {
        (1000.0 / self.escala()).round().clamp(16.0, 16384.0)
    }

    pub fn quantos(&self) -> usize {
        match self {
            Self::TrueType(t) => usize::from(t.face.number_of_glyphs()),
            Self::Cff { t, .. } => usize::from(t.number_of_glyphs()),
            Self::Tipo1(t) => t.desenhos.len(),
        }
    }

    /// O lugar de um nome. `None`: a letra não tem esse sinal.
    pub fn pelo_nome(&self, n: &[u8]) -> Option<Qual<'static>> {
        match self {
            Self::TrueType(_) => None,
            Self::Cff { t, cid: false, .. } => t.glyph_index_by_name(std::str::from_utf8(n).ok()?).map(|g| Qual::Lugar(g.0)),
            Self::Cff { .. } => None,
            Self::Tipo1(t) => t.desenhos.contains_key(n).then(|| Qual::Nome(Cow::Owned(n.to_vec()))),
        }
    }

    /// Os nomes de todos os sinais, menos o que marca a falta deles.
    pub fn nomes(&self) -> Option<BTreeSet<Vec<u8>>> {
        match self {
            Self::Cff { t, cid: false, .. } => (1..t.number_of_glyphs()).map(|g| Some(t.glyph_name(GlyphId(g))?.as_bytes().to_vec())).collect(),
            Self::Tipo1(t) => Some(t.desenhos.keys().filter(|n| &n[..] != b".notdef").cloned().collect()),
            _ => None,
        }
    }

    /// O lugar de uma letra, pelo que ela é.
    pub fn pela_letra(&self, c: char) -> Option<Qual<'static>> {
        match self {
            Self::TrueType(t) => t.no.pela_letra(c).map(Qual::Lugar),
            Self::Cff { t, cid: false, .. } => (0..t.number_of_glyphs()).find(|g| t.glyph_name(GlyphId(*g)).and_then(unicode_do_nome) == Some(c)).map(Qual::Lugar),
            _ => None,
        }
    }

    /// O nome do sinal de cada código: o que o PDF diz ou, sem isso, o que a própria letra traz.
    pub fn nomes_dos_codigos(&self, pdf: &Inteiro, f: &Dictionary) -> Vec<Vec<u8>> {
        let mut nomes = nomes_dos_sinais(pdf, f, None);
        for (c, n) in (0..=255).zip(&mut nomes).filter(|(_, n)| n.is_empty()) {
            *n = match self {
                Self::Cff { t, cid: false, .. } => t.glyph_index(c).and_then(|g| t.glyph_name(g)).map(|n| n.as_bytes().to_vec()),
                Self::Tipo1(t) => t.tabela.get(usize::from(c)).cloned(),
                _ => None,
            }.unwrap_or_default();
        }
        nomes
    }

    /// Os números de todos os sinais, numa letra de dois bytes.
    pub fn numeros(&self) -> Option<BTreeSet<usize>> {
        match self {
            Self::Cff { t, cid: true, .. } => (0..t.number_of_glyphs()).map(|g| t.glyph_cid(GlyphId(g)).map(usize::from)).collect(),
            _ => None,
        }
    }

    /// O lugar de um número de sinal (CID), numa letra de dois bytes.
    pub fn pelo_numero(&self, cid: u32) -> Option<Qual<'static>> {
        let n = u16::try_from(cid).ok()?;
        match self {
            Self::Cff { t, cid: true, .. } => {
                // Quase sempre estão em ordem, e muitas vezes cada um no seu lugar.
                if t.glyph_cid(GlyphId(n)) == Some(n) {
                    return Some(Qual::Lugar(n));
                }
                (0..t.number_of_glyphs()).find(|g| t.glyph_cid(GlyphId(*g)) == Some(n)).map(Qual::Lugar)
            }
            Self::Tipo1(_) => None,
            _ => (usize::from(n) < self.quantos()).then_some(Qual::Lugar(n)),
        }
    }

    /// Quanto o desenho anda, em milésimos.
    pub fn largura(&self, q: &Qual) -> Option<f64> {
        let n = match (self, q) {
            (Self::TrueType(t), Qual::Lugar(g)) => f64::from(t.face.glyph_hor_advance(GlyphId(*g))?),
            (Self::Cff { larguras, .. }, Qual::Lugar(g)) => *larguras.de.get(usize::from(*g))?,
            (Self::Tipo1(t), Qual::Nome(n)) => do_tipo1(t, n)?.0,
            _ => return None,
        };
        Some(n * self.escala())
    }

    /// As duas larguras são a mesma, para um PDF/A: no máximo um milésimo de diferença.
    pub fn mesma_largura(&self, q: &Qual, dita: f64) -> bool {
        self.largura(q).is_some_and(|n| (n - dita).abs() <= 1.0)
    }

    /// `None`: o desenho está estragado. Vazio: não tem tinta, como o espaço.
    pub fn contorno(&self, q: &Qual) -> Option<Contorno> {
        let mut c = Contorno::default();
        match (self, q) {
            (Self::TrueType(t), Qual::Lugar(g)) => {
                // Sem tinta e estragado se parecem: a diferença é o tamanho que o arquivo dá ao desenho.
                let vazio = t.face.tables().glyf?.bbox(GlyphId(*g)).is_none();
                if t.face.outline_glyph(GlyphId(*g), &mut c).is_none() && !vazio {
                    return None;
                }
            }
            (Self::Cff { t, .. }, Qual::Lugar(g)) => match t.outline(GlyphId(*g), &mut c) {
                Ok(_) => {}
                // A biblioteca chama de erro um desenho sem tinta.
                Err(e) if format!("{e:?}") == "ZeroBBox" => {}
                Err(_) => return None,
            },
            (Self::Tipo1(t), Qual::Nome(n)) => c = do_tipo1(t, n)?.1,
            _ => return None,
        }
        c.bom().then_some(c)
    }
}

impl TrueType<'_> {
    /// Quantas tabelas de letras tem, e se uma é a dos símbolos.
    pub fn quantas_tabelas(&self) -> (usize, bool) {
        let quantas = self.tabelas.get(b"cmap").and_then(|b| Some(usize::from(u16::from_be_bytes(b.get(2..4)?.try_into().ok()?)))).unwrap_or(0);
        (quantas, self.no.simbolos.is_some())
    }

    /// Nenhuma parte do arquivo passa do fim dele.
    pub fn inteira(b: &[u8]) -> bool {
        let n16 = |i: usize| b.get(i..i + 2).map(|p| usize::from(u16::from_be_bytes([p[0], p[1]])));
        let n32 = |i: usize| b.get(i..i + 4).map(|p| u32::from_be_bytes([p[0], p[1], p[2], p[3]]) as usize);
        let tabelas = n16(4).unwrap_or(0);
        let onde = |i: usize| Some((n32(20 + 16 * i)?, n32(24 + 16 * i)?)).filter(|(de, t)| de + t <= b.len());
        // A tabela que diz o desenho de cada letra é uma lista de outras.
        let letras = |de: usize, tamanho: usize| {
            n16(de + 2).is_some_and(|n| (0..n).all(|i| {
                let Some(aqui) = n32(de + 8 + 8 * i).filter(|aqui| aqui + 8 <= tamanho) else { return false };
                let dito = match n16(de + aqui) {
                    Some(0 | 2 | 4 | 6) => n16(de + aqui + 2),
                    Some(8 | 10 | 12 | 13) => n32(de + aqui + 4),
                    Some(14) => n32(de + aqui + 2),
                    _ => None,
                };
                dito.is_some_and(|t| aqui + t <= tamanho)
            }))
        };
        tabelas > 0 && (0..tabelas).all(|i| onde(i).is_some_and(|(de, t)| b.get(12 + 16 * i..16 + 16 * i) != Some(b"cmap") || letras(de, t)))
    }
}
