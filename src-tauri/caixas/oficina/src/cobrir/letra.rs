//! O que é preciso saber de uma letra do PDF para dizer onde cada sinal cai: quantos bytes tem cada código e quanto ele
//! anda. A letra que não se entende por inteiro devolve `None`, e a página dela não se mexe por dentro.

use super::fontes::nomes_do_arquivo;
use super::limpo::{nome, numeros};
use super::mapa::Mapa;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId};
use std::collections::HashMap;
use std::sync::OnceLock;

pub struct Letra {
    pub id: ObjectId,
    /// Quantos bytes tem cada código.
    pub largo: usize,
    /// O código é o número de um desenho, e só a tabela diz que letra ele é.
    pub composta: bool,
    larguras: HashMap<u32, f64>,
    comum: f64,
    /// Até onde a linha vai, para cima e para baixo, em tamanhos da letra.
    pub alto: f64,
    pub pe: f64,
    pub textos: Option<Mapa>,
    /// O que o nome do sinal diz, nos códigos de que a tabela não fala.
    pelos_nomes: HashMap<u32, Vec<u16>>,
    /// Das línguas do Oriente, em que uma lista de fora do PDF diz que letra é cada código.
    do_oriente: bool,
}

/// Uma tarja mais alta que isto invadiria a linha de cima; mais baixa, deixaria acentos e pernas de fora.
const ALTO: (f64, f64) = (0.86, 0.95);
const PE: (f64, f64) = (-0.27, -0.23);

impl Letra {
    /// Quanto o código anda, em tamanhos da letra.
    pub fn largura(&self, codigo: u32) -> f64 {
        self.larguras.get(&codigo).copied().unwrap_or(self.comum)
    }

    pub fn codigos<'a>(&'a self, texto: &'a [u8]) -> impl Iterator<Item = u32> + 'a {
        texto.chunks(self.largo).map(|c| c.iter().fold(0, |n, b| n << 8 | u32::from(*b)))
    }

    pub fn escrever(&self, codigo: u32, saida: &mut Vec<u8>) {
        saida.extend_from_slice(&codigo.to_be_bytes()[4 - self.largo..]);
    }

    /// Que letra é esta: pela tabela do PDF ou, sem ela, pelo nome do sinal.
    pub fn texto(&self, codigo: u32) -> Option<&[u16]> {
        let dito = self.textos.as_ref().and_then(|m| m.letras.get(&codigo));
        dito.or_else(|| self.pelos_nomes.get(&codigo)).map(|t| &t[..])
    }

    /// O PDF não diz que letra é esta: cada leitor lê uma.
    pub fn sem_nome(&self, codigo: u32) -> bool {
        !self.do_oriente && self.texto(codigo).is_none()
    }

    pub fn e_espaco(&self, codigo: u32) -> bool {
        match self.texto(codigo) {
            Some(t) => t.iter().all(|u| matches!(u, 0x20 | 0xa0 | 0x3000 | 0x2000..=0x200b)),
            None => codigo == 32 && self.largo == 1,
        }
    }

    pub fn ler(pdf: &Inteiro, id: ObjectId) -> Option<Self> {
        let f = pdf.objetos().get(&id)?.as_dict().ok()?;
        let textos = match pdf.campo(f, "ToUnicode") {
            Some(Object::Stream(s)) => Some(Mapa::ler(&s.content)),
            _ => None,
        };
        match nome(pdf, f, "Subtype") {
            b"Type0" => composta(pdf, f, id, textos),
            b"Type1" | b"MMType1" | b"TrueType" | b"Type3" => simples(pdf, f, id, textos),
            _ => None,
        }
    }
}

fn numero(pdf: &Inteiro, d: &Dictionary, chave: &str) -> Option<f64> {
    pdf.campo(d, chave)?.as_float_f64().ok().filter(|n| n.is_finite())
}

fn alto_e_pe(pdf: &Inteiro, medidas: Option<&Dictionary>) -> (f64, f64) {
    let de = |chave| medidas.and_then(|m| numero(pdf, m, chave)).filter(|n| *n != 0.0).map(|n| n / 1000.0);
    (de("Ascent").unwrap_or(ALTO.1).clamp(ALTO.0, ALTO.1), (-de("Descent").map_or(PE.1.abs(), f64::abs)).clamp(PE.0, PE.1))
}

fn composta(pdf: &Inteiro, f: &Dictionary, id: ObjectId, textos: Option<Mapa>) -> Option<Letra> {
    // Só as tabelas em que o código é o próprio número do desenho, e as que vêm escritas no PDF. As outras são listas
    // enormes, das línguas do Oriente, que o programa não traz.
    let tabela = match pdf.campo(f, "Encoding")? {
        Object::Name(n) if n == b"Identity-H" => None,
        Object::Stream(s) => {
            let m = Mapa::ler(&s.content);
            if m.usa_outra || m.em_pe || m.largo.is_none_or(|l| l > 2) || matches!(pdf.campo(&s.dict, "WMode"), Some(Object::Integer(1))) {
                return None;
            }
            Some(m)
        }
        _ => return None,
    };
    let Some(Object::Array(filhas)) = pdf.campo(f, "DescendantFonts") else { return None };
    let filha = pdf.seguir(filhas.first()?)?.as_dict().ok()?;
    let comum = numero(pdf, filha, "DW").unwrap_or(1000.0) / 1000.0;
    let mut dos_desenhos: HashMap<u32, f64> = HashMap::new();
    if let Some(Object::Array(w)) = pdf.campo(filha, "W") {
        let mut i = 0;
        while i + 1 < w.len() {
            let de = pdf.seguir(&w[i])?.as_float_f64().ok()? as u32;
            match pdf.seguir(&w[i + 1])? {
                Object::Array(v) => {
                    for (k, n) in (de..).zip(v) {
                        dos_desenhos.insert(k, pdf.seguir(n)?.as_float_f64().ok()? / 1000.0);
                    }
                    i += 2;
                }
                ate => {
                    let ate = ate.as_float_f64().ok()? as u32;
                    let n = pdf.seguir(w.get(i + 2)?)?.as_float_f64().ok()? / 1000.0;
                    dos_desenhos.extend((de..=ate.min(0xffff)).map(|k| (k, n)));
                    i += 3;
                }
            }
        }
    }
    let (largo, larguras) = match &tabela {
        None => (2, dos_desenhos),
        Some(m) => {
            // O código que a tabela não tem é o desenho zero.
            let zero = dos_desenhos.get(&0).copied().unwrap_or(comum);
            let largo = m.largo.unwrap_or(2);
            let todos = 0..1u32 << (8 * largo);
            (largo, todos.map(|c| (c, m.desenhos.get(&c).map_or(zero, |d| dos_desenhos.get(d).copied().unwrap_or(comum)))).collect())
        }
    };
    let (alto, pe) = alto_e_pe(pdf, pdf.dicionario(filha, "FontDescriptor"));
    // As listas do Oriente dão nome aos desenhos.
    let do_oriente = pdf.dicionario(filha, "CIDSystemInfo").and_then(|c| pdf.campo(c, "Ordering")).is_some_and(|o| matches!(o, Object::String(n, _) if n != b"Identity"));
    Some(Letra { id, largo, composta: true, larguras, comum, alto, pe, textos, pelos_nomes: HashMap::new(), do_oriente })
}

fn simples(pdf: &Inteiro, f: &Dictionary, id: ObjectId, textos: Option<Mapa>) -> Option<Letra> {
    let desenhada = nome(pdf, f, "Subtype") == b"Type3";
    let medidas = pdf.dicionario(f, "FontDescriptor");
    let mut escala = 0.001;
    let (mut alto, mut pe) = alto_e_pe(pdf, medidas);
    if desenhada {
        // Uma letra desenhada à mão tem a sua própria régua.
        let m: [f64; 6] = numeros(pdf, f.get(b"FontMatrix").ok()).try_into().ok()?;
        if m[1] != 0.0 || m[2] != 0.0 || m[0] == 0.0 || m[3] == 0.0 {
            return None;
        }
        escala = m[0];
        let caixa = numeros(pdf, f.get(b"FontBBox").ok());
        if let &[_, y1, _, y2] = &caixa[..] {
            if y2 != y1 {
                (alto, pe) = ((y1 * m[3]).max(y2 * m[3]), (y1 * m[3]).min(y2 * m[3]));
            }
        }
    }
    let dito = |c: &u32| textos.as_ref().is_some_and(|m| m.letras.contains_key(c));
    let nomes = nomes_da_letra(pdf, f);
    let pelos_nomes = (0..).zip(&nomes).filter(|(c, _)| !dito(c)).filter_map(|(c, n)| Some((c, texto_do_nome(std::str::from_utf8(n).ok()?)?.encode_utf16().collect()))).collect();
    let ditas = numeros(pdf, f.get(b"Widths").ok());
    if !ditas.is_empty() {
        let primeira = numero(pdf, f, "FirstChar").unwrap_or(0.0).clamp(0.0, 255.0) as u32;
        let larguras = (primeira..256).zip(ditas).map(|(c, l)| (c, l * escala)).collect();
        let comum = medidas.and_then(|m| numero(pdf, m, "MissingWidth")).unwrap_or(0.0) * escala;
        return Some(Letra { id, largo: 1, composta: false, larguras, comum, alto, pe, textos, pelos_nomes, do_oriente: false });
    }
    if desenhada {
        return None;
    }
    let larguras = de_sempre(pdf, f)?;
    Some(Letra { id, largo: 1, composta: false, larguras, comum: 0.0, alto, pe, textos, pelos_nomes, do_oriente: false })
}

/// As letras que todo leitor tem, e que por isso podem vir sem as larguras.
struct DeSempre {
    /// De cada sinal, o código Unicode e as larguras na ordem do arquivo.
    sinais: HashMap<&'static str, (Option<char>, [f64; 6])>,
    /// De cada tabela, os sinais dos códigos 32 a 255.
    tabelas: HashMap<&'static str, Vec<&'static str>>,
    /// Symbol e ZapfDingbats: de cada código, a largura.
    simbolos: HashMap<&'static str, HashMap<u32, f64>>,
    /// E o nome.
    nomes_dos_simbolos: HashMap<&'static str, Vec<(u32, &'static str)>>,
}

fn lista_de_sempre() -> &'static DeSempre {
    static LISTA: OnceLock<DeSempre> = OnceLock::new();
    LISTA.get_or_init(|| {
        let mut l = DeSempre { sinais: HashMap::new(), tabelas: HashMap::new(), simbolos: HashMap::new(), nomes_dos_simbolos: HashMap::new() };
        for linha in include_str!("letras-de-sempre.txt").lines().filter(|l| !l.starts_with('#')) {
            let mut partes = linha.split(' ');
            match partes.next().unwrap_or_default() {
                "=" => {
                    l.tabelas.insert(partes.next().unwrap_or_default(), partes.collect());
                }
                "~" => {
                    let qual = partes.next().unwrap_or_default();
                    let ditos: Vec<_> = (32..).zip(partes).filter_map(|(c, p)| Some((c, p.split_once(':')?))).collect();
                    l.simbolos.insert(qual, ditos.iter().filter_map(|(c, p)| Some((*c, p.1.parse::<f64>().ok()? / 1000.0))).collect());
                    l.nomes_dos_simbolos.insert(qual, ditos.into_iter().map(|(c, p)| (c, p.0)).collect());
                }
                sinal => {
                    let unicode = partes.next().and_then(|u| u32::from_str_radix(u, 16).ok()).and_then(char::from_u32);
                    let mut larguras = [0.0; 6];
                    larguras.iter_mut().zip(partes).for_each(|(l, p)| *l = p.parse::<f64>().unwrap_or(0.0) / 1000.0);
                    l.sinais.insert(sinal, (unicode, larguras));
                }
            }
        }
        l
    })
}

/// O que quer dizer cada nome de sinal, além dos das letras de sempre: as outras línguas, e as fórmulas.
fn lista_dos_nomes() -> &'static HashMap<&'static str, String> {
    static LISTA: OnceLock<HashMap<&'static str, String>> = OnceLock::new();
    LISTA.get_or_init(|| {
        let linhas = include_str!("nomes-dos-sinais.txt").lines().filter(|l| !l.starts_with('#'));
        let codigo = |u| u32::from_str_radix(u, 16).ok().and_then(char::from_u32);
        linhas.filter_map(|l| l.split_once(' ')).filter_map(|(n, us)| Some((n, us.split(' ').map(codigo).collect::<Option<String>>()?))).collect()
    })
}

/// O texto do nome de um sinal ("eacute", "uni00E9", "summationtext", "f_f_i"), do jeito que a Adobe manda ler.
fn texto_do_nome(nome: &str) -> Option<String> {
    nome.split('.').next()?.split('_').map(|sinal| {
        if let Some((Some(c), _)) = lista_de_sempre().sinais.get(sinal) {
            return Some(c.to_string());
        }
        if let Some(t) = lista_dos_nomes().get(sinal) {
            return Some(t.clone());
        }
        let hex = sinal.strip_prefix("uni").filter(|h| h.len() == 4).or_else(|| sinal.strip_prefix('u').filter(|h| (4..=6).contains(&h.len())))?;
        u32::from_str_radix(hex, 16).ok().and_then(char::from_u32).map(String::from)
    }).collect()
}

/// O nome que todo leitor conhece para uma letra.
pub fn nome_do_unicode(c: char) -> String {
    static NOMES: OnceLock<HashMap<char, &'static str>> = OnceLock::new();
    let nomes = NOMES.get_or_init(|| {
        let mut v: Vec<_> = lista_de_sempre().sinais.iter().filter_map(|(nome, (c, _))| Some(((*c)?, *nome))).collect();
        // Um sinal com dois nomes fica sempre com o mesmo.
        v.sort_unstable_by(|a, b| b.cmp(a));
        v.into_iter().collect()
    });
    nomes.get(&c).map_or_else(|| format!("uni{:04X}", u32::from(c)), |n| (*n).into())
}

/// O código Unicode do nome de um sinal, quando ele é uma letra só.
pub fn unicode_do_nome(nome: &str) -> Option<char> {
    let texto = texto_do_nome(nome)?;
    let mut letras = texto.chars();
    letras.next().filter(|_| letras.next().is_none())
}

/// O nome do sinal de cada código de uma letra de códigos curtos, pelo que o PDF diz ou, sem isso, pelo arquivo da letra.
pub fn nomes_da_letra(pdf: &Inteiro, f: &Dictionary) -> Vec<Vec<u8>> {
    let desenhada = nome(pdf, f, "Subtype") == b"Type3";
    let Some(do_arquivo) = pdf.dicionario(f, "FontDescriptor").filter(|_| !desenhada).and_then(|m| nomes_do_arquivo(pdf, m)) else {
        // A que não veio no arquivo segue a tabela de sempre.
        return nomes_dos_sinais(pdf, f, (!desenhada).then_some("StandardEncoding"));
    };
    let mut nomes = nomes_dos_sinais(pdf, f, None);
    for (n, da_letra) in nomes.iter_mut().zip(do_arquivo).filter(|(n, _)| n.is_empty()) {
        *n = da_letra;
    }
    nomes
}

/// O nome do sinal de cada código de uma letra simples. Vazio onde não se sabe.
pub fn nomes_dos_sinais(pdf: &Inteiro, f: &Dictionary, base: Option<&str>) -> Vec<Vec<u8>> {
    let l = lista_de_sempre();
    let (tabela, trocas) = match pdf.campo(f, "Encoding") {
        Some(Object::Name(n)) => (std::str::from_utf8(n).ok(), None),
        Some(Object::Dictionary(e)) => (std::str::from_utf8(nome(pdf, e, "BaseEncoding")).ok().filter(|n| !n.is_empty()), pdf.campo(e, "Differences")),
        _ => (None, None),
    };
    let mut nomes = vec![Vec::new(); 256];
    if let Some(t) = tabela.and_then(|t| l.tabelas.get(t)).or_else(|| l.tabelas.get(base?)) {
        for (c, n) in (32..256).zip(t).filter(|(_, n)| **n != "-") {
            nomes[c] = n.as_bytes().to_vec();
        }
    }
    if let Some(Object::Array(v)) = trocas {
        let mut c = 0usize;
        for o in v {
            match pdf.seguir(o) {
                Some(Object::Name(n)) => {
                    if let Some(lugar) = nomes.get_mut(c) {
                        lugar.clone_from(n);
                    }
                    c += 1;
                }
                Some(Object::Integer(n)) => c = usize::try_from(*n).unwrap_or(256),
                _ => {}
            }
        }
    }
    nomes
}

/// Os da Symbol e da ZapfDingbats, que têm a sua própria tabela: só as trocas uma a uma valem nelas.
pub fn nomes_de_simbolos(pdf: &Inteiro, f: &Dictionary, enfeites: bool) -> Vec<Vec<u8>> {
    let mut so_trocas = Dictionary::new();
    if let Some(Object::Dictionary(e)) = pdf.campo(f, "Encoding") {
        let mut e = e.clone();
        e.remove(b"BaseEncoding");
        so_trocas.set("Encoding", e);
    }
    let mut nomes = nomes_dos_sinais(pdf, &so_trocas, None);
    for (c, n) in lista_de_sempre().nomes_dos_simbolos.get(if enfeites { "ZapfDingbats" } else { "Symbol" }).into_iter().flatten() {
        if let Some(lugar) = nomes.get_mut(*c as usize).filter(|l| l.is_empty()) {
            *lugar = n.as_bytes().to_vec();
        }
    }
    nomes
}

fn de_sempre(pdf: &Inteiro, f: &Dictionary) -> Option<HashMap<u32, f64>> {
    let l = lista_de_sempre();
    let chamada: String = String::from_utf8_lossy(nome(pdf, f, "BaseFont")).to_lowercase().chars().filter(|c| c.is_ascii_alphabetic()).collect();
    if chamada == "symbol" {
        return l.simbolos.get("Symbol").cloned();
    }
    if chamada == "zapfdingbats" {
        return l.simbolos.get("ZapfDingbats").cloned();
    }
    let (negrito, italico) = (chamada.contains("bold"), chamada.contains("italic") || chamada.contains("oblique"));
    let nomes = nomes_dos_sinais(pdf, f, Some("StandardEncoding"));
    if chamada.starts_with("courier") {
        return Some((0..256).map(|c| (c, 0.6)).collect());
    }
    let coluna = if chamada.starts_with("helvetica") || chamada.starts_with("arial") {
        usize::from(negrito)
    } else if chamada.starts_with("times") {
        2 + usize::from(negrito) + 2 * usize::from(italico)
    } else {
        return None;
    };
    Some((0..256).zip(&nomes).filter_map(|(c, n)| Some((c, l.sinais.get(std::str::from_utf8(n).ok()?)?.1[coluna]))).collect())
}

/// "eacute", "quoteleft"…
pub fn sinal_de_sempre(nome: &str) -> bool {
    lista_de_sempre().sinais.contains_key(nome)
}

/// O código de um sinal numa das tabelas de sempre.
pub fn codigo_na_tabela(tabela: &str, sinal: &str) -> Option<u32> {
    (32..).zip(lista_de_sempre().tabelas.get(tabela)?).find(|(_, n)| **n == sinal).map(|(c, _)| c)
}

/// O contrário: o sinal de um código.
pub fn sinal_na_tabela(tabela: &str, codigo: u32) -> Option<&'static str> {
    lista_de_sempre().tabelas.get(tabela)?.get(codigo.checked_sub(32)? as usize).copied().filter(|n| *n != "-")
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn o_nome_de_um_sinal_diz_que_letra_ele_e() {
        let casos = [
            ("eacute", "é"), ("summationtext", "∑"), ("summationdisplay", "∑"), ("Psi", "Ψ"), ("radicalbig", "√"), ("afii10017", "А"),
            ("uni00E9", "é"), ("u1D6FC", "\u{1d6fc}"), ("f_f_i", "ffi"), ("a.sc", "a"), ("parenleftbig.alt2", "("),
        ];
        for (nome, texto) in casos {
            assert_eq!(texto_do_nome(nome).as_deref(), Some(texto), "{nome}");
        }
        for nome in ["", "g12", ".notdef", "MartaFreire", "uniD800", "uni00", "f_g12"] {
            assert_eq!(texto_do_nome(nome), None, "{nome}");
        }
        assert_eq!((unicode_do_nome("summationtext"), unicode_do_nome("f_f_i")), (Some('∑'), None));
    }
}
