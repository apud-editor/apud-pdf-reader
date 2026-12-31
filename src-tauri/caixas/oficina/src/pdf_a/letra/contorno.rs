//! O desenho de um sinal: linhas e curvas, na régua da própria letra. E o jeito de o tirar de uma letra Type 1, que é um
//! pequeno programa (as outras, a ttf-parser lê).

use crate::cobrir::letra::sinal_na_tabela;
use crate::cobrir::tipo1::Tipo1;
use ttf_parser::OutlineBuilder;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Traco {
    Mover(f64, f64),
    Reta(f64, f64),
    Curva([f64; 6]),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Contorno(pub Vec<Traco>);

impl Contorno {
    fn fim(&self) -> (f64, f64) {
        match self.0.last() {
            Some(Traco::Mover(x, y) | Traco::Reta(x, y)) | Some(Traco::Curva([_, _, _, _, x, y])) => (*x, *y),
            None => (0.0, 0.0),
        }
    }

    /// O mesmo, com cada ponto levado a outro lugar.
    pub fn levado(&self, levar: impl Fn(f64, f64) -> (f64, f64)) -> Self {
        Self(self.0.iter().map(|t| match *t {
            Traco::Mover(x, y) => { let (x, y) = levar(x, y); Traco::Mover(x, y) }
            Traco::Reta(x, y) => { let (x, y) = levar(x, y); Traco::Reta(x, y) }
            Traco::Curva([a, b, c, d, e, f]) => {
                let ((a, b), (c, d), (e, f)) = (levar(a, b), levar(c, d), levar(e, f));
                Traco::Curva([a, b, c, d, e, f])
            }
        }).collect())
    }

    pub fn bom(&self) -> bool {
        self.0.iter().all(|t| match t {
            Traco::Mover(x, y) | Traco::Reta(x, y) => x.abs() < 3e4 && y.abs() < 3e4,
            Traco::Curva(v) => v.iter().all(|n| n.abs() < 3e4),
        })
    }
}

impl OutlineBuilder for Contorno {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.push(Traco::Mover(x.into(), y.into()));
    }

    fn line_to(&mut self, x: f32, y: f32) {
        self.0.push(Traco::Reta(x.into(), y.into()));
    }

    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let (x0, y0) = self.fim();
        let [x1, y1, x, y] = [x1, y1, x, y].map(f64::from);
        let entre = |a: f64, b: f64| a + (b - a) * 2.0 / 3.0;
        self.0.push(Traco::Curva([entre(x0, x1), entre(y0, y1), entre(x, x1), entre(y, y1), x, y]));
    }

    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.0.push(Traco::Curva([x1, y1, x2, y2, x, y].map(f64::from)));
    }

    fn close(&mut self) {}
}

const FUNDO: usize = 12;

/// Quanto o sinal anda e o desenho dele, na régua da letra.
pub fn do_tipo1(letra: &Tipo1, nome: &[u8]) -> Option<(f64, Contorno)> {
    let mut m = Maquina::nova(letra);
    m.sinal(nome, 0)?;
    Some((m.largura, m.c))
}

/// Cada ordem do desenho tem os números que pede, nem mais nem menos, e ele acaba onde diz. Com um número a mais, uns leitores
/// usam os primeiros e outros os últimos.
pub fn tipo1_bem_feito(letra: &Tipo1, nome: &[u8]) -> bool {
    let mut m = Maquina::nova(letra);
    m.sinal(nome, 0).is_some() && !m.torto
}

struct Maquina<'a> {
    letra: &'a Tipo1,
    pilha: Vec<f64>,
    de_fora: Vec<f64>,
    x: f64,
    y: f64,
    largura: f64,
    lado: f64,
    /// Os pontos de uma curva quase reta, que o formato escreve de um jeito só dele.
    dobra: Option<Vec<(f64, f64)>>,
    c: Contorno,
    passos: usize,
    /// Alguma ordem veio com números a mais ou a menos, ou não existe.
    torto: bool,
}

impl<'a> Maquina<'a> {
    fn nova(letra: &'a Tipo1) -> Self {
        Self { letra, pilha: Vec::new(), de_fora: Vec::new(), x: 0.0, y: 0.0, largura: 0.0, lado: 0.0, dobra: None, c: Contorno::default(), passos: 0, torto: false }
    }

    fn pede(&mut self, quantos: usize) {
        self.torto |= self.pilha.len() != quantos;
    }

    fn sinal(&mut self, nome: &[u8], fundo: usize) -> Option<()> {
        let desenho = self.letra.desenhos.get(nome)?;
        self.pilha.clear();
        let acabou = self.andar(desenho, fundo)?;
        self.torto |= !acabou;
        Some(())
    }

    fn mover(&mut self, dx: f64, dy: f64) {
        self.x += dx;
        self.y += dy;
        match &mut self.dobra {
            Some(d) => d.push((self.x, self.y)),
            None => self.c.0.push(Traco::Mover(self.x, self.y)),
        }
    }

    fn reta(&mut self, dx: f64, dy: f64) {
        self.x += dx;
        self.y += dy;
        self.c.0.push(Traco::Reta(self.x, self.y));
    }

    fn curva(&mut self, d: [f64; 6]) {
        let (x1, y1) = (self.x + d[0], self.y + d[1]);
        let (x2, y2) = (x1 + d[2], y1 + d[3]);
        (self.x, self.y) = (x2 + d[4], y2 + d[5]);
        self.c.0.push(Traco::Curva([x1, y1, x2, y2, self.x, self.y]));
    }

    /// `true` quando o sinal acabou.
    fn andar(&mut self, b: &[u8], fundo: usize) -> Option<bool> {
        let mut i = 0;
        while let Some(&c) = b.get(i) {
            i += 1;
            self.passos += 1;
            if self.passos > 200_000 || self.pilha.len() > 64 || fundo > FUNDO {
                return None;
            }
            let p = |m: &Self, k: usize| m.pilha.get(k).copied();
            match c {
                32..=246 => self.pilha.push(f64::from(c) - 139.0),
                247..=250 => {
                    self.pilha.push((f64::from(c) - 247.0) * 256.0 + f64::from(*b.get(i)?) + 108.0);
                    i += 1;
                }
                251..=254 => {
                    self.pilha.push(-(f64::from(c) - 251.0) * 256.0 - f64::from(*b.get(i)?) - 108.0);
                    i += 1;
                }
                255 => {
                    self.pilha.push(f64::from(i32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?)));
                    i += 4;
                }
                10 => {
                    let qual = self.pilha.pop()?;
                    self.torto |= qual < 0.0 || qual.fract() != 0.0;
                    let qual = qual as usize;
                    let letra = self.letra;
                    if self.andar(letra.pedacos.get(qual)?, fundo + 1)? {
                        return Some(true);
                    }
                }
                11 => return Some(false),
                14 => {
                    self.pede(0);
                    return Some(true);
                }
                12 => {
                    let c = *b.get(i)?;
                    i += 1;
                    match c {
                        0 => self.pede(0),
                        1 | 2 => self.pede(6),
                        7 => self.pede(4),
                        33 => self.pede(2),
                        6 | 12 | 16 | 17 => {}
                        _ => self.torto = true,
                    }
                    match c {
                        6 => {
                            // Um sinal feito de dois: a letra e, por cima, o acento.
                            let [lado, dx, dy, base, acento] = self.pilha[..] else { return None };
                            let de_sempre = |n: f64| sinal_na_tabela("StandardEncoding", n as u32);
                            let (largura, x0) = (self.largura, self.lado);
                            let antes = std::mem::take(&mut self.c);
                            self.sinal(de_sempre(base)?.as_bytes(), fundo + 1)?;
                            let da_base = std::mem::take(&mut self.c);
                            self.sinal(de_sempre(acento)?.as_bytes(), fundo + 1)?;
                            let do_acento = std::mem::take(&mut self.c).levado(|x, y| (x + x0 - lado + dx, y + dy));
                            self.c = Contorno([antes.0, da_base.0, do_acento.0].concat());
                            self.largura = largura;
                            return Some(true);
                        }
                        7 => {
                            (self.x, self.y, self.lado, self.largura) = (p(self, 0)?, p(self, 1)?, p(self, 0)?, p(self, 2)?);
                            self.pilha.clear();
                        }
                        12 => {
                            let (d, n) = (self.pilha.pop()?, self.pilha.pop()?);
                            self.pilha.push(n / d);
                        }
                        16 => {
                            let (qual, quantos) = (self.pilha.pop()?, self.pilha.pop()? as usize);
                            let resto = self.pilha.len().checked_sub(quantos)?;
                            self.de_fora = self.pilha.split_off(resto);
                            self.de_fora.reverse();
                            match qual as i64 {
                                1 => self.dobra = Some(Vec::new()),
                                0 => {
                                    let d = self.dobra.take()?;
                                    let [_, a, b, c, e, f, g] = d[..] else { return None };
                                    self.c.0.push(Traco::Curva([a.0, a.1, b.0, b.1, c.0, c.1]));
                                    self.c.0.push(Traco::Curva([e.0, e.1, f.0, f.1, g.0, g.1]));
                                }
                                _ => {}
                            }
                        }
                        17 => {
                            let n = if self.de_fora.is_empty() { 0.0 } else { self.de_fora.remove(0) };
                            self.pilha.push(n);
                        }
                        _ => self.pilha.clear(),
                    }
                }
                _ => {
                    self.pede(match c {
                        9 => 0,
                        4 | 6 | 7 | 22 => 1,
                        1 | 3 | 5 | 13 | 21 => 2,
                        30 | 31 => 4,
                        8 => 6,
                        _ => usize::MAX,
                    });
                    match c {
                        13 => {
                            (self.x, self.y, self.lado, self.largura) = (p(self, 0)?, 0.0, p(self, 0)?, p(self, 1)?);
                        }
                        21 => self.mover(p(self, 0)?, p(self, 1)?),
                        22 => self.mover(p(self, 0)?, 0.0),
                        4 => self.mover(0.0, p(self, 0)?),
                        5 => self.reta(p(self, 0)?, p(self, 1)?),
                        6 => self.reta(p(self, 0)?, 0.0),
                        7 => self.reta(0.0, p(self, 0)?),
                        8 => self.curva(self.pilha.get(..6)?.try_into().ok()?),
                        30 => self.curva([0.0, p(self, 0)?, p(self, 1)?, p(self, 2)?, p(self, 3)?, 0.0]),
                        31 => self.curva([p(self, 0)?, 0.0, p(self, 1)?, p(self, 2)?, 0.0, p(self, 3)?]),
                        // 9 fecha o contorno, que no formato novo se fecha sozinho; os outros só ajudam em letra pequena.
                        _ => {}
                    }
                    self.pilha.clear();
                }
            }
        }
        Some(false)
    }
}
