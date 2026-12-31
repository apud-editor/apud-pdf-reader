//! A letra que não veio no PDF. Primeiro se procura a própria no computador; sem ela, entra uma livre, de mesma largura
//! ou parecida, que é o que todo leitor faz ao abrir.

use super::do_computador;
use crate::cobrir::fontes::tabelas;
use std::borrow::Cow;
use std::path::PathBuf;

pub struct Reserva {
    pub bytes: Cow<'static, [u8]>,
    /// É a própria, ou uma feita com as mesmas medidas. As outras mudam a cara do texto.
    pub igual: bool,
    /// Os códigos dela são desenhos (Symbol, ZapfDingbats), e não letras.
    pub de_sinais: bool,
}

macro_rules! livre {
    ($nome:literal) => {
        // A 2.1.5, com licença OFL: a que vem no PDF.js é GPL (src/leitura/motor/pastas.ts).
        include_bytes!(concat!("../../../../../../src/leitura/motor/letras/LiberationSans-", $nome, ".ttf"))
    };
}

macro_rules! foxit {
    ($nome:literal) => {
        include_bytes!(concat!("../../../letra/foxit/Foxit", $nome, ".pfb"))
    };
}

/// Normal, negrito, itálico e os dois.
const RETA: [&[u8]; 4] = [livre!("Regular"), livre!("Bold"), livre!("Italic"), livre!("BoldItalic")];
const SERIFA: [&[u8]; 4] = [foxit!("Serif"), foxit!("SerifBold"), foxit!("SerifItalic"), foxit!("SerifBoldItalic")];
const FIXA: [&[u8]; 4] = [foxit!("Fixed"), foxit!("FixedBold"), foxit!("FixedItalic"), foxit!("FixedBoldItalic")];

/// O nome sem o que muda de um programa para outro: "ABCDEF+Times New Roman,Bold" e "TimesNewRoman-Bold" são a mesma.
pub fn simples(nome: &str) -> String {
    let nome = match nome.split_once('+') {
        Some((marca, resto)) if marca.len() == 6 && marca.bytes().all(|b| b.is_ascii_uppercase()) => resto,
        _ => nome,
    };
    nome.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_lowercase()).collect()
}

/// `marcas`: as do descritor da letra. `pastas`: onde o computador guarda as dele.
pub fn achar(nome: &str, marcas: i64, pastas: &[PathBuf]) -> Option<Reserva> {
    let nome = simples(nome);
    let negrito = ["bold", "black", "heavy", "demi"].iter().any(|p| nome.contains(p)) || marcas & (1 << 18) != 0;
    let deitada = ["italic", "oblique", "slanted"].iter().any(|p| nome.contains(p)) || marcas & 64 != 0;
    let das_quatro = |familia: [&'static [u8]; 4], igual| {
        Some(Reserva { bytes: familia[usize::from(negrito) + 2 * usize::from(deitada)].into(), igual, de_sinais: false })
    };
    let e = |familias: &[&str]| familias.iter().any(|f| nome.starts_with(f));
    if let Some(bytes) = do_computador::procurar(&nome, pastas) {
        let de_sinais = tabelas(&bytes).is_some_and(|t| t.get(b"OS/2").is_some_and(|o| o.get(78..82).is_some_and(|p| p[0] & 0x80 != 0)));
        return Some(Reserva { bytes: bytes.into(), igual: true, de_sinais });
    }
    match () {
        () if e(&["arialnarrow", "arialblack", "arialunicode", "helveticaneue", "helveticacondensed"]) => das_quatro(RETA, false),
        () if e(&["arial", "helvetica", "liberationsans", "arimo", "nimbussan"]) => das_quatro(RETA, true),
        () if e(&["times", "liberationserif", "tinos", "nimbusrom"]) => das_quatro(SERIFA, true),
        () if e(&["courier", "liberationmono", "cousine", "nimbusmon"]) => das_quatro(FIXA, true),
        () if nome == "symbol" || nome == "symbolmt" => Some(Reserva { bytes: foxit!("Symbol")[..].into(), igual: true, de_sinais: true }),
        () if e(&["zapfdingbats", "itczapfdingbats"]) => Some(Reserva { bytes: foxit!("Dingbats")[..].into(), igual: true, de_sinais: true }),
        // De uma letra de desenhos que não se conhece, não há parecida.
        () if marcas & 4 != 0 && marcas & 32 == 0 => None,
        () if marcas & 1 != 0 => das_quatro(FIXA, false),
        () if marcas & 2 != 0 => das_quatro(SERIFA, false),
        () => das_quatro(RETA, false),
    }
}

/// Que sinal é cada desenho da ZapfDingbats, pelo nome que ele tem nela ("a1", "a202"…).
pub fn dingbat(nome: &str) -> Option<char> {
    let mut nomes = include_str!("nomes-dos-enfeites.txt").split_whitespace().filter_map(|p| p.split_once(':'));
    char::from_u32(u32::from_str_radix(nomes.find(|p| p.0 == nome)?.1, 16).ok()?)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn os_enfeites_tem_nome() {
        assert_eq!((dingbat("a19"), dingbat("a191"), dingbat("a")), (Some('✓'), Some('➾'), None));
    }

    #[test]
    fn cada_nome_leva_a_sua() {
        let achada = |nome, marcas| achar(nome, marcas, &[]).map(|r| (r.bytes.len(), r.igual));
        assert_eq!(achada("Helvetica", 32), Some((RETA[0].len(), true)));
        assert_eq!(achada("ABCDEF+Arial,BoldItalic", 32), Some((RETA[3].len(), true)));
        assert_eq!(achada("TimesNewRomanPS-ItalicMT", 32), Some((SERIFA[2].len(), true)));
        assert_eq!(achada("Courier-Bold", 33), Some((FIXA[1].len(), true)));
        assert_eq!(achada("ArialNarrow", 32), Some((RETA[0].len(), false)));
        assert_eq!(achada("Horta-Italic", 34), Some((SERIFA[2].len(), false)));
        assert_eq!(achada("Wingdings-Regular", 4), None);
        assert!(achar("Symbol", 4, &[]).unwrap().de_sinais);
    }
}
