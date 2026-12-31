//! De que tipo é cada campo de um dicionário. Um número escrito como texto, ou uma lista onde devia haver um nome, cada
//! leitor entende de um jeito, e a conferência não pode passar por ele como se não estivesse lá.

use crate::cobrir::limpo::nome;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object};

const N: u16 = 1; // inteiro
const R: u16 = 2 | N; // número
const B: u16 = 4; // sim ou não
const O: u16 = 8; // nome
const T: u16 = 16; // texto
const L: u16 = 32; // lista
const D: u16 = 64; // dicionário
const F: u16 = 128; // fluxo
/// A lista é só de números.
const NS: u16 = 256 | L;

/// Os que querem dizer a mesma coisa em qualquer lugar.
fn sempre(chave: &[u8]) -> Option<u16> {
    Some(match chave {
        b"BitsPerComponent" | b"BitsPerCoordinate" | b"BitsPerFlag" | b"BitsPerSample" | b"FirstChar" | b"LastChar" | b"FunctionType" | b"ShadingType" | b"PatternType" | b"PaintType"
        | b"TilingType" | b"HalftoneType" | b"Supplement" | b"SMaskInData" | b"StructParent" | b"StructParents" | b"WMode" | b"FormType" | b"Predictor" | b"FontWeight" => N,
        b"Ascent" | b"Descent" | b"CapHeight" | b"XHeight" | b"StemV" | b"StemH" | b"ItalicAngle" | b"MissingWidth" | b"AvgWidth" | b"MaxWidth" | b"XStep" | b"YStep" | b"UserUnit" => R,
        b"ImageMask" | b"Interpolate" | b"NeedAppearances" | b"NeedsRendering" => B,
        b"BaseFont" | b"FontName" | b"BaseEncoding" | b"CMapName" | b"BlendMode" => O,
        b"Registry" | b"Ordering" | b"CharSet" | b"FontFamily" => T,
        b"Widths" | b"FontBBox" | b"FontMatrix" | b"BBox" | b"Matrix" | b"MediaBox" | b"CropBox" | b"BleedBox" | b"TrimBox" | b"ArtBox" | b"QuadPoints" | b"Vertices" | b"Decode" => NS,
        b"Differences" | b"DescendantFonts" | b"Annots" | b"Kids" | b"OutputIntents" | b"Functions" => L,
        b"FontDescriptor" | b"CIDSystemInfo" | b"CharProcs" | b"Resources" | b"OCProperties" | b"AcroForm" | b"MarkInfo" | b"StructTreeRoot" => D,
        b"FontFile" | b"FontFile2" | b"FontFile3" | b"DestOutputProfile" | b"CIDSet" | b"Metadata" => F,
        b"ToUnicode" | b"CIDToGIDMap" => F | O,
        b"DecodeParms" => D | L,
        b"Filter" => O | L,
        _ => return None,
    })
}

/// Os que só se sabe o que são quando se sabe de quem são.
fn de(pdf: &Inteiro, d: &Dictionary, chave: &[u8]) -> Option<u16> {
    let (tipo, subtipo) = (nome(pdf, d, "Type"), nome(pdf, d, "Subtype"));
    let anotacao = d.has(b"Rect");
    Some(match (chave, subtipo) {
        (b"Width" | b"Height", b"Image") => N,
        (b"ColorSpace", b"Image") => O | L,
        (b"SMask", b"Image") => F,
        (b"Mask", b"Image") => F | NS,
        (b"Intent", b"Image") => O,
        (b"Encoding", _) if tipo == b"Font" || d.has(b"BaseFont") => O | D | F,
        (b"W" | b"W2" | b"DW2", b"CIDFontType0" | b"CIDFontType2") => L,
        (b"DW", _) => R,
        (b"Group", _) if subtipo == b"Form" || tipo == b"Page" => D,
        (b"Rotate" | b"Count", _) if matches!(tipo, b"Page" | b"Pages") => N,
        (b"Flags", _) if d.has(b"FontName") => N,
        (b"F" | b"Ff", _) if anotacao => N,
        (b"Rect", _) => NS,
        (b"AP" | b"MK" | b"BS", _) if anotacao => D,
        (b"AS", _) if anotacao => O,
        (b"CA" | b"ca", _) if anotacao => R,
        (b"Contents", _) if tipo == b"Page" => F | L,
        (b"Contents", _) if anotacao => T,
        (b"FT", _) => O,
        _ => return None,
    })
}

/// Os do estado do desenho.
fn do_estado(chave: &[u8]) -> Option<u16> {
    Some(match chave {
        b"CA" | b"ca" | b"LW" | b"ML" | b"FL" | b"SM" => R,
        b"LC" | b"LJ" | b"OPM" => N,
        b"OP" | b"op" | b"SA" | b"AIS" | b"TK" => B,
        b"RI" => O,
        b"BM" => O | L,
        b"SMask" => O | D,
        b"Font" | b"D" => L,
        _ => return None,
    })
}

fn serve(pdf: &Inteiro, o: &Object, pede: u16) -> bool {
    let e = |t: u16| pede & t & 0xff != 0;
    match o {
        Object::Integer(_) => e(N),
        Object::Real(_) => pede & R & !N != 0,
        Object::Boolean(_) => e(B),
        Object::Name(_) => e(O),
        Object::String(..) => e(T),
        Object::Array(v) => e(L) && (pede & 256 == 0 || v.iter().all(|n| matches!(pdf.seguir(n), Some(Object::Integer(_) | Object::Real(_))))),
        Object::Dictionary(_) => e(D),
        Object::Stream(_) => e(F),
        _ => true,
    }
}

/// Os campos de `d` com um valor que não é do tipo deles. O que não está lá, ou aponta para nada, não conta.
pub fn trocados<'a>(pdf: &'a Inteiro, d: &'a Dictionary, e_estado: bool) -> impl Iterator<Item = &'a Vec<u8>> {
    d.iter().filter(move |(k, o)| {
        let pede = sempre(k).or_else(|| de(pdf, d, k)).or_else(|| do_estado(k).filter(|_| e_estado));
        pede.is_some_and(|p| pdf.seguir(o).is_some_and(|o| !serve(pdf, o, p)))
    }).map(|(k, _)| k)
}

/// O mesmo número, do jeito que se pede: um inteiro escrito "8.0".
pub fn inteiro(o: &Object) -> Option<Object> {
    match o {
        Object::Real(n) if n.fract() == 0.0 && n.abs() < 2e9 => Some(Object::Integer(*n as i64)),
        _ => None,
    }
}
