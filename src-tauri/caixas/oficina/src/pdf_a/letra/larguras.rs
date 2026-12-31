//! Quanto anda cada sinal de um arquivo CFF. A ttf-parser só diz o número inteiro, e nada nas letras de dois bytes.

use crate::cobrir::fontes::{dicionario_cff, lista_cff, numero_cff, Onde};
use std::collections::BTreeMap;

const PEDACOS: u16 = 19;
const COMUM: u16 = 20;
const NOMINAL: u16 = 21;
const DESENHOS: u16 = 17;
const PARTICULAR: u16 = 18;
const REGUA: u16 = 0x0c07;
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

fn numeros(b: &[u8], onde: Onde) -> Option<BTreeMap<u16, Vec<f64>>> {
    // Um número que não se entende só faz falta se for um dos que se usam: os lugares e as larguras são inteiros.
    let ordens = dicionario_cff(b, onde)?;
    // Só estas podem vir sem número nenhum: as listas de alturas e de grossuras.
    if ordens.iter().any(|(qual, n, _)| n.is_empty() && !matches!(qual, 6..=9 | 14 | 0x0c0c | 0x0c0d)) {
        return None;
    }
    Some(ordens.into_iter().map(|(qual, n, _)| (qual, n.into_iter().map(|n| numero_cff(&b[n]).unwrap_or(f64::NAN)).collect())).collect())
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
