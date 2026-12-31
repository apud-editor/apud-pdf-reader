//! Quanto anda cada sinal de um arquivo CFF. A ttf-parser só diz o número inteiro, e nada nas letras de dois bytes.

use crate::cobrir::fontes::{dicionario_cff, lista_cff, numero_cff, Onde};
use super::escrever::PROPRIOS;
use std::collections::BTreeMap;

const PEDACOS: u16 = 19;
const COMUM: u16 = 20;
const NOMINAL: u16 = 21;
const DESENHOS: u16 = 17;
const PARTICULAR: u16 = 18;
const REGUA: u16 = 0x0c07;
const DE_NUMEROS: u16 = 0x0c1e;
const FAMILIAS: u16 = 0x0c24;
const DE_QUEM: u16 = 0x0c25;

/// O que cada família de sinais tem de seu.
struct Familia {
    pedacos: Vec<Onde>,
    comum: f64,
    nominal: f64,
}

pub struct Larguras {
    /// Pelo lugar no arquivo, na régua da letra.
    pub de: Vec<f64>,
    /// Quanto vale um ponto da régua, em milésimos.
    pub escala: f64,
}

pub fn ler(b: &[u8]) -> Option<Larguras> {
    let (_, i) = lista_cff(b, usize::from(*b.get(2)?))?;
    let (medidas, i) = lista_cff(b, i)?;
    let (_, i) = lista_cff(b, i)?;
    let (globais, _) = lista_cff(b, i)?;
    let topo = numeros(b, medidas.first()?.clone())?;
    let lugar = |chave: u16| topo.get(&chave).and_then(|n| usize::try_from(*n.first()? as i64).ok());
    let (desenhos, _) = lista_cff(b, lugar(DESENHOS)?)?;
    let familias: Vec<_> = match lugar(FAMILIAS) {
        Some(i) => lista_cff(b, i)?.0.into_iter().map(|f| numeros(b, f)).collect::<Option<_>>()?,
        None => vec![topo.clone()],
    };
    // A régua pode estar no arquivo, na família ou dividida entre os dois.
    let regua = |d: &BTreeMap<u16, Vec<f64>>| match d.get(&REGUA).map(|m| &m[..]) {
        None => Some(None),
        Some([a, 0.0, 0.0, d, 0.0, 0.0]) if a == d && *a > 0.0 => Some(Some(*a)),
        _ => None,
    };
    let de_numeros = lugar(FAMILIAS).is_some();
    let mut escala = None;
    for f in &familias {
        let e = match (regua(&topo)?, if de_numeros { regua(f)? } else { None }) {
            (Some(a), Some(b)) => a * b,
            (Some(a), None) | (None, Some(a)) => a,
            (None, None) => 0.001,
        } * 1000.0;
        if escala.is_some_and(|outra: f64| (outra - e).abs() > 1e-9) {
            return None;
        }
        escala = Some(e);
    }
    let familias: Vec<Familia> = familias.iter().map(|f| {
        let [tamanho, de] = match f.get(&PARTICULAR).map(|v| &v[..]) {
            None => return Some(Familia { pedacos: Vec::new(), comum: 0.0, nominal: 0.0 }),
            Some([t, d]) if *t >= 0.0 && *d >= 0.0 => [t, d],
            Some(_) => return None,
        };
        let (tamanho, de) = (*tamanho as usize, *de as usize);
        let dentro = numeros(b, de..de.checked_add(tamanho).filter(|f| *f <= b.len())?)?;
        let um = |chave: u16| dentro.get(&chave).and_then(|v| v.first().copied());
        let pedacos = match um(PEDACOS) {
            Some(n) => lista_cff(b, de + Some(n).filter(|n| *n >= 0.0)? as usize)?.0,
            None => Vec::new(),
        };
        Some(Familia { pedacos, comum: um(COMUM).unwrap_or(0.0), nominal: um(NOMINAL).unwrap_or(0.0) })
    }).collect::<Option<_>>()?;
    let de_quem: Vec<usize> = match lugar(DE_QUEM) {
        Some(i) if de_numeros => familia_de_cada(b, i, desenhos.len())?,
        _ => vec![0; desenhos.len()],
    };
    let de = desenhos.iter().zip(de_quem).map(|(d, f)| {
        let f = familias.get(f)?;
        let mut m = Maquina { b, globais: &globais, pedacos: &f.pedacos, pilha: Vec::new(), passos: 0 };
        Some(match m.andar(d.clone(), 0)? {
            Achado::Dito(n) => f.nominal + n,
            _ => f.comum,
        })
    }).collect::<Option<_>>()?;
    Some(Larguras { de, escala: escala? })
}

/// Quantos números cada ordem do dicionário da letra pede; `None`, quantos vierem. As que a norma não tem não estão aqui.
fn pede(qual: u16, particular: bool) -> Option<Option<usize>> {
    Some(match (particular, qual) {
        (false, 0..=4 | 13 | 15..=17 | 0x0c00..=0x0c06 | 0x0c08 | 0x0c14..=0x0c16 | 0x0c1f..=0x0c26) => Some(1),
        (false, 5) => Some(4),
        (false, 14 | 0x0c17) => None,
        (false, PARTICULAR) => Some(2),
        (false, REGUA) => Some(6),
        (false, DE_NUMEROS) => Some(3),
        (true, 6..=9 | 0x0c0c | 0x0c0d) => None,
        (true, 10 | 11 | PEDACOS..=NOMINAL | 0x0c09..=0x0c0b | 0x0c0e | 0x0c11..=0x0c13) => Some(1),
        _ => return None,
    })
}

/// O arquivo só diz o que a norma tem, com tudo o que ela pede, e nenhum nome falta. Quem lê com rigor larga a letra inteira
/// por um byte errado aqui, mesmo que ele não mude nenhum desenho.
pub fn bem_feito(b: &[u8]) -> bool {
    tudo_certo(b).is_some()
}

fn tudo_certo(b: &[u8]) -> Option<()> {
    let certo = |sim: bool| sim.then_some(());
    let dicionario = |onde: Onde, particular: bool| {
        let fim = onde.end;
        let ordens = dicionario_cff(b, onde.clone())?;
        certo(ordens.last().map_or(onde.start, |o| o.2.end) == fim)?;
        certo(ordens.iter().all(|(qual, n, _)| pede(*qual, particular).is_some_and(|p| p.is_none_or(|p| p == n.len()))))?;
        numeros(b, onde)
    };
    let (nomes, i) = lista_cff(b, usize::from(*b.get(2)?))?;
    let (medidas, i) = lista_cff(b, i)?;
    let (palavras, _) = lista_cff(b, i)?;
    certo(b[0] == 1 && b[2] >= 4 && nomes.len() == 1 && medidas.len() == 1)?;
    let topo = dicionario(medidas[0].clone(), false)?;
    let existe = |sid: f64| sid.fract() == 0.0 && (0.0..(PROPRIOS + palavras.len()) as f64).contains(&sid);
    let com_nome = |d: &BTreeMap<u16, Vec<f64>>| [0, 1, 2, 3, 4, 0x0c00, 0x0c15, 0x0c16, 0x0c26].iter().filter_map(|q| d.get(q)).all(|n| existe(n[0]));
    certo(com_nome(&topo) && topo.get(&0x0c06).is_none_or(|n| n[0] == 2.0))?;
    let de_numeros = topo.get(&DE_NUMEROS);
    certo(de_numeros.is_none_or(|n| existe(n[0]) && existe(n[1])) && de_numeros.is_some() == topo.contains_key(&FAMILIAS))?;
    let lugar = |chave: u16| topo.get(&chave).and_then(|n| usize::try_from(n[0] as i64).ok());
    let mut familias = vec![topo.clone()];
    if let Some(i) = lugar(FAMILIAS) {
        for f in lista_cff(b, i)?.0 {
            let f = dicionario(f, false)?;
            certo(com_nome(&f))?;
            familias.push(f);
        }
    }
    for p in familias.iter().filter_map(|f| f.get(&PARTICULAR)) {
        let (tamanho, de) = (p[0] as usize, p[1] as usize);
        dicionario(de..de.checked_add(tamanho).filter(|f| *f <= b.len())?, true)?;
    }
    let quantos = lista_cff(b, lugar(DESENHOS)?)?.0.len();
    let dois = |i: usize| b.get(i..i + 2).map(|n| usize::from(u16::from_be_bytes([n[0], n[1]])));
    // O nome (ou o número) de cada desenho, menos o primeiro.
    if let Some(i) = lugar(15).filter(|i| *i > 2) {
        let (formato, mut i, mut faltam) = (*b.get(i)?, i + 1, quantos.checked_sub(1)?);
        certo(formato <= 2)?;
        while faltam > 0 {
            let mais = match formato {
                0 => 0,
                1 => usize::from(*b.get(i + 2)?),
                _ => dois(i + 2)?,
            };
            certo(mais < faltam && (de_numeros.is_some() || existe((dois(i)? + mais) as f64)))?;
            faltam -= mais + 1;
            i += 2 + usize::from(formato);
        }
    }
    // O desenho de cada código.
    if let Some(i) = lugar(16).filter(|i| *i > 1) {
        let (formato, n) = (*b.get(i)?, usize::from(*b.get(i + 1)?));
        let largo = usize::from(formato & 0x7f) + 1;
        certo(largo <= 2)?;
        let fim = i + 2 + n * largo;
        let ditos = if largo == 1 { n } else { (0..n).map(|k| b.get(i + 3 + 2 * k).map(|m| usize::from(*m) + 1)).sum::<Option<usize>>()? };
        certo(fim <= b.len() && ditos < quantos.max(1))?;
        if formato & 0x80 != 0 {
            let n = usize::from(*b.get(fim)?);
            certo((0..n).all(|k| dois(fim + 2 + 3 * k).is_some_and(|sid| existe(sid as f64))))?;
        }
    }
    Some(())
}

fn numeros(b: &[u8], onde: Onde) -> Option<BTreeMap<u16, Vec<f64>>> {
    // Um número que não se entende estraga a letra inteira para quem a lê com rigor, mesmo que não se use para nada.
    let ordens = dicionario_cff(b, onde)?;
    // Só estas podem vir sem número nenhum: as listas de alturas e de grossuras.
    if ordens.iter().any(|(qual, n, _)| n.is_empty() && !matches!(qual, 6..=9 | 14 | 0x0c0c | 0x0c0d)) {
        return None;
    }
    ordens.into_iter().map(|(qual, n, _)| Some((qual, n.into_iter().map(|n| numero_cff(&b[n])).collect::<Option<_>>()?))).collect()
}

fn familia_de_cada(b: &[u8], i: usize, quantos: usize) -> Option<Vec<usize>> {
    let dois = |i: usize| b.get(i..i + 2).map(|n| usize::from(u16::from_be_bytes([n[0], n[1]])));
    match b.get(i)? {
        0 => Some(b.get(i + 1..i + 1 + quantos)?.iter().map(|f| usize::from(*f)).collect()),
        3 => {
            let trechos = dois(i + 1)?;
            let mut saida = Vec::with_capacity(quantos);
            for k in 0..trechos {
                let aqui = i + 3 + 3 * k;
                let ate = dois(aqui + 3)?;
                if ate > quantos || ate < saida.len() {
                    return None;
                }
                saida.resize(ate, usize::from(*b.get(aqui + 2)?));
            }
            (saida.len() == quantos).then_some(saida)
        }
        _ => None,
    }
}

enum Achado {
    Dito(f64),
    Comum,
    /// O pedaço acabou sem dizer.
    Nada,
}

/// Anda pelo desenho só até a primeira ordem, que é onde a largura se diz.
struct Maquina<'a> {
    b: &'a [u8],
    globais: &'a [Onde],
    pedacos: &'a [Onde],
    pilha: Vec<f64>,
    passos: usize,
}

impl Maquina<'_> {
    fn andar(&mut self, onde: Onde, fundo: usize) -> Option<Achado> {
        let b = self.b.get(onde)?;
        let mut i = 0;
        while let Some(&c) = b.get(i) {
            self.passos += 1;
            if self.passos > 4096 || self.pilha.len() > 513 || fundo > 10 {
                return None;
            }
            let n = self.pilha.len();
            let dito = match c {
                28 | 32..=254 => {
                    let largo = match c {
                        28 => 3,
                        247..=254 => 2,
                        _ => 1,
                    };
                    self.pilha.push(numero_cff(b.get(i..i + largo)?)?);
                    i += largo;
                    continue;
                }
                255 => {
                    self.pilha.push(f64::from(i32::from_be_bytes(b.get(i + 1..i + 5)?.try_into().ok()?)) / 65536.0);
                    i += 5;
                    continue;
                }
                10 | 29 => {
                    let lista = if c == 10 { self.pedacos } else { self.globais };
                    let salto = match lista.len() {
                        0..=1239 => 107.0,
                        1240..=33899 => 1131.0,
                        _ => 32768.0,
                    };
                    let qual = usize::try_from((self.pilha.pop()? + salto) as i64).ok()?;
                    match self.andar(lista.get(qual)?.clone(), fundo + 1)? {
                        Achado::Nada => {
                            i += 1;
                            continue;
                        }
                        achado => return Some(achado),
                    }
                }
                11 => return Some(Achado::Nada),
                1 | 3 | 18 | 19 | 20 | 23 => n % 2 == 1,
                21 => n > 2,
                4 | 22 => n > 1,
                14 => n == 1 || n == 5,
                // Uma conta antes de tudo é permitida e não se vê.
                12 => return None,
                _ => false,
            };
            return Some(if dito { Achado::Dito(self.pilha[0]) } else { Achado::Comum });
        }
        Some(Achado::Nada)
    }
}
