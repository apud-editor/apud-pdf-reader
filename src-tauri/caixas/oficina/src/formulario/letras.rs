//! Com que letra se escreve num campo: a que o próprio PDF manda usar, se ela tem todas as letras do que a pessoa escreveu
//! e se todo leitor a consegue desenhar. Senão, a Archivo, que vai junto no arquivo (`letra.rs`).

use super::larguras as l;
use crate::documento::Documento;
use crate::letra::{self, Letra};
use lopdf::{dictionary, Dictionary, Object, ObjectId};
use std::collections::HashMap;

/// O que o campo diz do texto dele (`/DA`): "/Helv 12 Tf 0 g".
#[derive(Debug, Default, PartialEq)]
pub struct Da {
    nome: Vec<u8>,
    /// Em pontos. Zero: o tamanho que couber.
    pub tamanho: f64,
    /// Já no formato do desenho. O texto do PDF não se copia: poderia trazer qualquer coisa.
    pub cor: String,
}

impl Da {
    /// `de`: o campo e quem está acima dele. Vale o primeiro que disser algo.
    pub fn ler<'d>(doc: &'d Documento, mut de: impl Iterator<Item = &'d Dictionary>) -> Self {
        let escrito = de.find_map(|d| match doc.campo(d, "DA") {
            Some(Object::String(b, _)) => Some(b.as_slice()),
            _ => None,
        });
        Self::entender(escrito.unwrap_or_default())
    }

    fn entender(escrito: &[u8]) -> Self {
        let escrito = String::from_utf8_lossy(escrito).replace('/', " /");
        let (mut da, mut pilha): (Self, Vec<&str>) = (Self::default(), Vec::new());
        for palavra in escrito.split_whitespace() {
            let numeros = |quantos: usize, pilha: &[&str]| -> Option<Vec<f64>> {
                let ultimos = pilha.get(pilha.len().checked_sub(quantos)?..)?;
                ultimos.iter().map(|n| n.parse::<f64>().ok().filter(|n| n.is_finite())).collect()
            };
            match palavra {
                "Tf" => {
                    if let (Some(n), Some(nome)) = (numeros(1, &pilha), pilha.len().checked_sub(2).and_then(|i| pilha[i].strip_prefix('/'))) {
                        // Um tamanho sem pé nem cabeça é o mesmo que nenhum.
                        da.tamanho = Some(n[0].abs()).filter(|n| (1.0..=300.0).contains(n)).map_or(0.0, crate::ler::arredondar);
                        da.nome = sem_cerquilha(nome);
                    }
                }
                "g" | "rg" | "k" => {
                    let quantos = match palavra { "g" => 1, "rg" => 3, _ => 4 };
                    if let Some(n) = numeros(quantos, &pilha) {
                        da.cor = cor(&n).unwrap_or_default();
                    }
                }
                _ => {
                    pilha.push(palavra);
                    continue;
                }
            }
            pilha.clear();
        }
        da
    }
}

/// "#20" num nome é um espaço.
fn sem_cerquilha(nome: &str) -> Vec<u8> {
    let (b, mut v, mut i) = (nome.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let codigo = (b[i] == b'#').then(|| b.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        v.push(codigo.unwrap_or(b[i]));
        i += if codigo.is_some() { 3 } else { 1 };
    }
    v
}

/// Uma cor do PDF como o desenho a pede: cinza, vermelho-verde-azul ou as quatro tintas.
pub fn cor(n: &[f64]) -> Option<String> {
    let numeros: Vec<String> = n.iter().map(|n| crate::ler::arredondar(n.clamp(0.0, 1.0)).to_string()).collect();
    let sinal = match n.len() {
        1 => "g",
        3 => "rg",
        4 => "k",
        _ => return None,
    };
    Some(format!("{} {sinal}", numeros.join(" ")))
}

/// A letra escolhida, com o texto já medido nela.
pub struct Escolhida {
    pub linhas: Vec<Vec<Letra>>,
    pub nome: &'static str,
    /// `None`: é a Archivo, que quem escreve no arquivo põe lá.
    pub do_pdf: Option<Object>,
    /// Alguma letra do texto não existe nem na Archivo (grego, emoji): no lugar dela vai um "?".
    pub faltou: bool,
}

impl Escolhida {
    /// As letras no formato do desenho.
    pub fn escrita(&self, letras: &[Letra]) -> String {
        match self.do_pdf {
            Some(_) => letras.iter().map(|l| format!("{:02X}", l.numero)).collect(),
            None => letra::escrita(letras),
        }
    }
}

/// `recursos`: onde o PDF guarda as letras dos campos, o lugar mais perto primeiro.
pub fn escolher(doc: &Documento, da: &Da, recursos: &[&Dictionary], texto: &str) -> Escolhida {
    let do_pdf = recursos.iter().find_map(|r| {
        let fontes = doc.campo(r, "Font").and_then(|f| doc.dicionario(f))?;
        let fonte = fontes.get(&da.nome).ok()?;
        let letras = letras_de(doc, doc.dicionario(fonte)?)?;
        Some((fonte.clone(), letras))
    });
    if let Some((fonte, letras)) = do_pdf {
        let uma = |c: char| letras.get(&if c == '\t' { ' ' } else { c }).copied();
        if let Some(linhas) = texto.split('\n').map(|l| l.chars().map(uma).collect()).collect() {
            return Escolhida { linhas, nome: "Letra", do_pdf: Some(fonte), faltou: false };
        }
    }
    let (linhas, faltou) = match letra::ler(texto) {
        Some(linhas) => (linhas, false),
        None => {
            let trocado: String = texto.chars().map(|c| if c == '\n' || letra::ler(&c.to_string()).is_some() { c } else { '?' }).collect();
            (letra::ler(&trocado).unwrap_or_default(), true)
        }
    };
    Escolhida { linhas, nome: "Archivo", do_pdf: None, faltou }
}

pub fn recursos(escolhida: &Escolhida, archivo: impl FnOnce() -> ObjectId) -> Dictionary {
    let fonte = escolhida.do_pdf.clone().unwrap_or_else(|| Object::Reference(archivo()));
    dictionary! { "Font" => dictionary! { escolhida.nome => fonte } }
}

/// As letras que se podem escrever com esta fonte. `None` se ela não é das que todo leitor desenha igual.
fn letras_de(doc: &Documento, fonte: &Dictionary) -> Option<HashMap<char, Letra>> {
    let nome = |chave: &str| doc.campo(fonte, chave).and_then(|o| o.as_name().ok());
    if !matches!(nome("Subtype")?, b"Type1" | b"TrueType" | b"MMType1") {
        return None;
    }
    let base = String::from_utf8_lossy(nome("BaseFont")?).into_owned();
    // "ABCDEF+Arial" veio só com as letras que o PDF usava, e não se sabe quais. As de desenhos não têm letras.
    if base.as_bytes().get(6) == Some(&b'+') || base.contains("Dingbats") || base.contains("Symbol") || base.contains("Wingdings") {
        return None;
    }
    let medidas = Medidas::de(doc, fonte, &base)?;
    let mut letras = HashMap::new();
    for (codigo, c) in doc.letras_da_fonte(fonte) {
        if let Some(largura) = medidas.de_uma(codigo, c).filter(|l| *l > 0) {
            letras.entry(c).or_insert(Letra { qual: c, numero: codigo.into(), largura });
        }
    }
    // O espaço que não se quebra é um espaço, para quem lê.
    if let Some(e) = letras.get(&' ').copied() {
        letras.entry('\u{a0}').or_insert(Letra { qual: '\u{a0}', ..e });
    }
    Some(letras)
}

enum Medidas {
    NoPdf { primeiro: i64, larguras: Vec<u16> },
    Padrao(&'static [u16; 224]),
    Courier,
}

impl Medidas {
    fn de(doc: &Documento, fonte: &Dictionary, base: &str) -> Option<Self> {
        if let (Some(Object::Array(v)), Some(primeiro)) = (doc.campo(fonte, "Widths"), doc.campo(fonte, "FirstChar").and_then(|o| o.as_i64().ok())) {
            let larguras = v.iter().map(|o| doc.seguir(o).and_then(|o| o.as_float_f64().ok()).map_or(0, |n| n.clamp(0.0, 10_000.0) as u16)).collect();
            return Some(Self::NoPdf { primeiro, larguras });
        }
        // Sem medidas, só as que todo leitor tem de ter.
        if fonte.has(b"FontDescriptor") {
            return None;
        }
        let (negrito, italico) = (base.contains("Bold"), base.contains("Italic") || base.contains("Oblique"));
        let de = |nomes: &[&str]| nomes.iter().any(|n| base.starts_with(n));
        if de(&["Helvetica", "Arial"]) {
            Some(Self::Padrao(if negrito { &l::HELVETICA_NEGRITO } else { &l::HELVETICA }))
        } else if de(&["Times"]) {
            Some(Self::Padrao(match (negrito, italico) {
                (false, false) => &l::TIMES,
                (true, false) => &l::TIMES_NEGRITO,
                (false, true) => &l::TIMES_ITALICO,
                (true, true) => &l::TIMES_NEGRITO_ITALICO,
            }))
        } else if de(&["Courier"]) {
            Some(Self::Courier)
        } else {
            None
        }
    }

    fn de_uma(&self, codigo: u8, c: char) -> Option<u16> {
        match self {
            Self::NoPdf { primeiro, larguras } => larguras.get(usize::try_from(i64::from(codigo) - primeiro).ok()?).copied(),
            Self::Padrao(tabela) => tabela.get(usize::from(no_windows(c)?) - 32).copied(),
            Self::Courier => no_windows(c).map(|_| l::COURIER),
        }
    }
}

/// O número da letra no Windows-1252, que é a ordem das tabelas.
fn no_windows(c: char) -> Option<u8> {
    const DO_MEIO: [char; 32] = [
        '€', '\0', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\0', 'Ž', '\0', '\0', '‘', '’', '“', '”', '•', '–', '—', '˜',
        '™', 'š', '›', 'œ', '\0', 'ž', 'Ÿ',
    ];
    match c {
        ' '..='~' | '\u{a0}'..='ÿ' => u8::try_from(u32::from(c)).ok(),
        _ => DO_MEIO.iter().position(|m| *m == c && c != '\0').map(|i| 0x80 + i as u8),
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn o_que_o_campo_diz_da_letra() {
        assert_eq!(Da::entender(b"/Helv 12 Tf .1 .1 .1 rg"), Da { nome: b"Helv".to_vec(), tamanho: 12.0, cor: "0.1 0.1 0.1 rg".into() });
        assert_eq!(Da::entender(b"0 g /Arial#20Narrow 0 Tf"), Da { nome: b"Arial Narrow".to_vec(), tamanho: 0.0, cor: "0 g".into() });
        assert_eq!(Da::entender(b"0.2 0.4 g/F1 9.5 Tf").tamanho, 9.5);
        assert_eq!(Da::entender(b""), Da::default());
    }

    #[test]
    fn nada_do_que_o_pdf_escreve_ali_passa_para_o_desenho() {
        let da = Da::entender(b"/X Do Q q 1 0 0 1 0 0 cm /Helv 1e9 Tf nan g 9 9 9 rg");
        assert_eq!(da, Da { nome: b"Helv".to_vec(), tamanho: 0.0, cor: "1 1 1 rg".into() });
    }

    #[test]
    fn as_letras_do_windows() {
        assert_eq!(no_windows('A'), Some(65));
        assert_eq!(no_windows('ç'), Some(0xe7));
        assert_eq!(no_windows('€'), Some(0x80));
        assert_eq!(no_windows('ž'), Some(0x9e));
        assert_eq!(no_windows('\0'), None);
        assert_eq!(no_windows('α'), None);
        assert_eq!(l::HELVETICA[usize::from(no_windows('ã').unwrap()) - 32], 556);
    }
}
