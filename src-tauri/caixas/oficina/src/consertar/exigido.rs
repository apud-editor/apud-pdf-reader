//! O que cada coisa de uma página precisa ter. Um defeito pequeno pode trocar uma letra do nome de um campo, e aí o arquivo
//! continua bem escrito, mas falta o campo.

use super::mapa::Mapa;
use super::salvar::Papel;
use lopdf::{Dictionary, Object};

/// Os campos que mudam o que se vê. Fora os de menos de quatro letras, que se parecem demais uns com os outros.
const CAMPOS: [&[u8]; 57] = [
    b"Type", b"Subtype", b"Contents", b"MediaBox", b"CropBox", b"Resources", b"Rotate", b"Annots", b"Parent", b"UserUnit", b"Font", b"XObject", b"ExtGState", b"Pattern", b"Shading", b"ColorSpace", b"Properties",
    b"BaseFont", b"Encoding", b"BaseEncoding", b"Differences", b"ToUnicode", b"DescendantFonts", b"FontDescriptor", b"FirstChar", b"LastChar", b"Widths", b"MissingWidth", b"CIDSystemInfo", b"CIDToGIDMap", b"FontFile", b"FontFile2", b"FontFile3", b"FontName", b"Flags", b"FontBBox", b"FontMatrix", b"CharProcs",
    b"Filter", b"DecodeParms", b"Length", b"Width", b"Height", b"BitsPerComponent", b"Decode", b"ImageMask", b"SMask", b"Mask", b"BBox", b"Matrix", b"Group", b"Rect", b"PatternType", b"ShadingType", b"Function", b"FunctionType", b"Domain",
];

/// Outros nomes certos, que se parecem com um daqueles.
pub const PARECIDOS: [&[u8]; 8] = [b"XHeight", b"Leading", b"SubType", b"Length1", b"Length2", b"Length3", b"Functions", b"Fonts"];

/// As letras que todo leitor tem.
pub const COMUNS: [&[u8]; 14] = [
    b"Helvetica", b"Helvetica-Bold", b"Helvetica-Oblique", b"Helvetica-BoldOblique", b"Times-Roman", b"Times-Bold", b"Times-Italic", b"Times-BoldItalic", b"Courier", b"Courier-Bold", b"Courier-Oblique", b"Courier-BoldOblique", b"Symbol", b"ZapfDingbats",
];

/// O resto do que se escreve nesses objetos.
const OUTROS: &[&[u8]] = &[
    b"ProcSet", b"ProcSets", b"FontFamily", b"FontStretch", b"FontWeight", b"ItalicAngle", b"Ascent", b"Descent", b"CapHeight", b"StemV", b"StemH", b"AvgWidth", b"MaxWidth", b"CharSet", b"CIDSet", b"Style", b"Lang", b"DW", b"DW2", b"W", b"W2", b"Name", b"FormType", b"PieceInfo", b"LastModified", b"StructParent", b"StructParents",
    b"PaintType", b"TilingType", b"XStep", b"YStep", b"Interpolate", b"Intent", b"Alternates", b"OPI", b"OC", b"Metadata", b"ArtBox", b"TrimBox", b"BleedBox", b"BoxColorInfo", b"Trans", b"Thumb", b"Tabs", b"TemplateInstantiated", b"PresSteps", b"VP", b"Dur", b"AA", b"B", b"ID", b"PZ", b"SeparationInfo", b"SMaskInData",
    b"Coords", b"Extend", b"Background", b"AntiAlias", b"BitsPerCoordinate", b"BitsPerFlag", b"VerticesPerRow", b"Border", b"Popup", b"Subj", b"InkList", b"QuadPoints", b"Vertices", b"DefaultForPrinting", b"Dest", b"NM", b"CreationDate", b"StateModel", b"State", b"IRT", b"RT", b"Kids", b"DA", b"DR", b"FT", b"DV", b"TU",
    b"TM", b"Opt", b"MaxLen", b"MK", b"AP", b"AS", b"BS",
];

const ANOTACOES: [&[u8]; 28] = [
    b"Text", b"Link", b"FreeText", b"Line", b"Square", b"Circle", b"Polygon", b"PolyLine", b"Highlight", b"Underline", b"Squiggly", b"StrikeOut", b"Stamp", b"Caret", b"Ink", b"Popup", b"FileAttachment", b"Sound", b"Movie", b"Widget", b"Screen", b"PrinterMark", b"TrapNet", b"Watermark",
    b"3D", b"Redact", b"Projection", b"RichMedia",
];

/// Uma letra a mais, a menos ou trocada. Com `duvida`, também um pedaço trocado de um nome comprido.
pub fn quase(escrito: &[u8], certo: &[u8], duvida: bool) -> bool {
    let iguais = escrito.iter().zip(certo).take_while(|(a, b)| a == b).count();
    let (e, c) = (&escrito[iguais..], &certo[iguais..]);
    let no_fim = e.iter().rev().zip(c.iter().rev()).take_while(|(a, b)| a == b).count();
    let resto = e.len().max(c.len()) - no_fim;
    resto == 1 || duvida && resto > 1 && e.len() == c.len() && certo.len() >= 7 && iguais + no_fim >= 5
}

/// `true` quando o objeto não tem o que devia, ou tem algo no lugar errado. `duvida`: o arquivo já mostrou que tem defeito, e
/// uma conta que não bate, de que os leitores não reclamam, pode ser outro.
pub fn falta(m: &Mapa, d: &Dictionary, papel: Papel, pagina: bool, duvida: bool) -> bool {
    let nome = |chave: &[u8]| m.campo(d, chave).and_then(|o| o.as_name().ok());
    let tem = |chave: &[u8]| m.campo(d, chave).is_some();
    // Uma medida que não é só de números, ou um desenho que é outra coisa.
    let medida = |chave: &[u8]| match m.campo(d, chave) {
        Some(Object::Array(v)) => v.iter().all(|o| m.seguir(o).is_none_or(|o| o.as_float().is_ok())),
        Some(outro) => outro.is_null(),
        None => true,
    };
    let desenho = |chave: &[u8]| m.campo(d, chave).is_none_or(|o| matches!(o, Object::Dictionary(_) | Object::Null));
    let errado = match (papel, nome(b"Subtype")) {
        (Papel::Letra, tipo) => {
            let codigo = match m.campo(d, b"Encoding") {
                Some(Object::Name(n)) => tipo == Some(b"Type0") || matches!(&n[..], b"WinAnsiEncoding" | b"MacRomanEncoding" | b"MacExpertEncoding" | b"StandardEncoding" | b"PDFDocEncoding" | b"SymbolEncoding" | b"ZapfDingbatsEncoding" | b"Identity-H" | b"Identity-V" | b"NULL"),
                outro => outro.is_some() || tipo != Some(b"Type0"),
            };
            let comum = || !matches!(tipo, Some(b"Type1" | b"TrueType")) || d.has(b"FontDescriptor") || !nome(b"BaseFont").is_some_and(|n| {
                let conhecida = COMUNS.contains(&n) || [&b"Arial"[..], b"Times", b"Courier"].iter().any(|c| n.starts_with(c));
                !conhecida && (duvida || n.iter().any(|b| *b >= 0x80) || COMUNS.iter().any(|c| quase(n, c, false) || n.len() > 2 && c.starts_with(n)))
            });
            !codigo || !comum() || !larguras(m, d, duvida) || tipo != Some(b"Type3") && !tem(b"BaseFont") || tipo == Some(b"Type0") && !tem(b"DescendantFonts")
        }
        // A janelinha de um comentário nem sempre diz onde fica.
        (Papel::Anotacao, tipo) => !tem(b"Rect") && tipo != Some(b"Popup") || !tipo.is_some_and(|t| ANOTACOES.contains(&t)) || !medida(b"Rect") || !medida(b"QuadPoints") || !desenho(b"AP"),
        (Papel::DaLetra, _) if d.has(b"W") => !m.campo(d, b"W").is_some_and(|w| da_composta(m, w, duvida)),
        (Papel::Figura | Papel::Mascara, Some(b"Image")) => !tem(b"Width") || !tem(b"Height"),
        _ => pagina && (!tem(b"MediaBox") || !medida(b"MediaBox") || !medida(b"CropBox")),
    };
    // Nas listas, e no que não se sabe o que é, os nomes são de quem fez o PDF.
    let tem_campos = match papel {
        Papel::Letra | Papel::DaLetra | Papel::Figura | Papel::Mascara | Papel::Anotacao | Papel::Desenho | Papel::Conteudo | Papel::ArquivoDeLetra | Papel::Nomes => true,
        Papel::Aparencia => d.has(b"BBox") || d.has(b"Subtype"),
        _ => pagina || [&b"Font"[..], b"XObject", b"ProcSet", b"ExtGState"].iter().any(|c| d.has(c)),
    };
    let recursos = || d.get(b"Resources").and_then(Object::as_dict).is_ok_and(|d| trocado(d, duvida));
    errado || tem_campos && trocado(d, duvida) || recursos()
}

/// Uma largura para cada letra, da primeira à última. Um número que se partiu em dois empurra os outros. Só quem faz a letra às
/// pressas deixa a lista bem mais curta.
fn larguras(m: &Mapa, d: &Dictionary, duvida: bool) -> bool {
    let numero = |chave: &[u8]| m.campo(d, chave).and_then(|o| o.as_i64().ok());
    match (m.campo(d, b"Widths"), numero(b"FirstChar"), numero(b"LastChar")) {
        (Some(Object::Array(v)), Some(de), Some(ate)) => {
            let faltam = ate.saturating_sub(de).saturating_add(1) - v.len() as i64;
            faltam == 0 || faltam > 2 && !duvida
        }
        _ => true,
    }
}

/// As larguras de uma letra composta: "de [uma, outra…]", ou "de, até, quanto". Com `duvida`, a mesma letra não aparece duas
/// vezes.
fn da_composta(m: &Mapa, w: &Object, duvida: bool) -> bool {
    let Object::Array(v) = w else { return false };
    let mut v = v.iter().filter_map(|o| m.seguir(o));
    let mut trechos = Vec::new();
    while let Some(de) = v.next() {
        let Ok(de) = de.as_i64() else { return false };
        let ate = match v.next() {
            Some(Object::Array(v)) if v.iter().all(|o| m.seguir(o).is_some_and(|o| o.as_float().is_ok())) => Some(de.saturating_add(v.len() as i64) - 1),
            Some(ate) if v.next().is_some_and(|o| o.as_float().is_ok()) => ate.as_i64().ok(),
            _ => None,
        };
        let Some(ate) = ate else { return false };
        trechos.push((de, ate));
    }
    trechos.sort_unstable();
    !duvida || trechos.windows(2).all(|t| t[0].1 < t[1].0)
}

/// O começo de um nome e o fim de outro: o que havia entre eles se perdeu.
fn emendado(c: &[u8]) -> bool {
    (1..c.len() - 1).any(|i| CAMPOS.iter().any(|a| a.starts_with(&c[..i])) && CAMPOS.iter().any(|b| b.ends_with(&c[i..])))
}

/// Um campo que não existe, e que por uma letra seria um que falta.
fn trocado(d: &Dictionary, duvida: bool) -> bool {
    let conhecido = |c: &[u8]| CAMPOS.contains(&c) || PARECIDOS.contains(&c) || OUTROS.contains(&c);
    d.iter().map(|(c, _)| &c[..]).filter(|c| !conhecido(c)).any(|c| {
        c.is_empty() || c.iter().any(|b| *b >= 0x80) || c.len() > 2 && (duvida && emendado(c) || CAMPOS.iter().any(|certo| quase(c, certo, duvida) && !d.has(certo)))
    })
}

#[cfg(test)]
mod testes {
    use super::quase;

    #[test]
    fn uma_letra_de_diferenca() {
        for (escrito, sim) in [("MediaBo|", true), ("ediaBox", true), ("MediaBoxx", true), ("MediaBox", false), ("Me`iaBox", true), ("MediaBo", true), ("MediBo", false), ("MediaXYZ", false), ("CropBox", false), ("", false)] {
            assert_eq!(quase(escrito.as_bytes(), b"MediaBox", false), sim, "{escrito}");
        }
        assert!(quase(b"MediaXYZ", b"MediaBox", true) && quase(b"Med\0\0Box", b"MediaBox", true));
        assert!(!quase(b"MdeiaXYZ", b"MediaBox", true) && !quase(b"CropBox", b"MediaBox", true));
    }
}
