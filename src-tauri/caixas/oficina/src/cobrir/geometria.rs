//! As contas de lugar: matrizes, caixas e quadros girados.

use crate::Quadro;

pub type Ponto = [f64; 2];

/// Como as do PDF: `[a b c d e f]` leva (x, y) a (ax + cy + e, bx + dy + f).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Matriz(pub [f64; 6]);

pub const IGUAL: Matriz = Matriz([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);

impl Matriz {
    pub fn mover(x: f64, y: f64) -> Self {
        Self([1.0, 0.0, 0.0, 1.0, x, y])
    }

    /// Primeiro esta, depois a `outra`.
    pub fn depois(self, outra: Self) -> Self {
        let (a, b) = (self.0, outra.0);
        Self([
            a[0] * b[0] + a[1] * b[2],
            a[0] * b[1] + a[1] * b[3],
            a[2] * b[0] + a[3] * b[2],
            a[2] * b[1] + a[3] * b[3],
            a[4] * b[0] + a[5] * b[2] + b[4],
            a[4] * b[1] + a[5] * b[3] + b[5],
        ])
    }

    pub fn ponto(self, [x, y]: Ponto) -> Ponto {
        let m = self.0;
        [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
    }

    /// Só a direção e o tamanho, sem o lugar.
    pub fn vetor(self, [x, y]: Ponto) -> Ponto {
        let m = self.0;
        [m[0] * x + m[2] * y, m[1] * x + m[3] * y]
    }

    /// `None` para a que achata tudo numa linha: dela não se volta.
    pub fn inversa(self) -> Option<Self> {
        let [a, b, c, d, e, f] = self.0;
        let det = a * d - b * c;
        if !det.is_finite() || det.abs() < 1e-14 {
            return None;
        }
        Some(Self([d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]))
    }

    /// A mesma, com tudo o que ela mede movido.
    pub fn movida(self, [x, y]: Ponto) -> Self {
        let mut m = self;
        m.0[4] += x;
        m.0[5] += y;
        m
    }

    pub fn parecida(self, outra: Self) -> bool {
        self.0.iter().zip(outra.0).all(|(a, b)| (a - b).abs() < 1e-9)
    }

    pub fn boa(self) -> bool {
        self.0.iter().all(|n| n.is_finite() && n.abs() < 1e9)
    }
}

pub fn tamanho([x, y]: Ponto) -> f64 {
    x.hypot(y)
}

/// Um retângulo reto na página.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Caixa {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

impl Caixa {
    pub fn meio(&self) -> Ponto {
        [(self.x1 + self.x2) / 2.0, (self.y1 + self.y2) / 2.0]
    }

    pub fn de(pontos: impl IntoIterator<Item = Ponto>) -> Option<Self> {
        pontos.into_iter().fold(None, |c: Option<Self>, [x, y]| {
            Some(match c {
                None => Self { x1: x, y1: y, x2: x, y2: y },
                Some(c) => Self { x1: c.x1.min(x), y1: c.y1.min(y), x2: c.x2.max(x), y2: c.y2.max(y) },
            })
        })
    }

    pub fn toca(&self, o: &Self) -> bool {
        self.x1 < o.x2 && o.x1 < self.x2 && self.y1 < o.y2 && o.y1 < self.y2
    }

    pub fn folgada(&self, f: f64) -> Self {
        Self { x1: self.x1 - f, y1: self.y1 - f, x2: self.x2 + f, y2: self.y2 + f }
    }

    pub fn cantos(&self) -> [Ponto; 4] {
        [[self.x1, self.y1], [self.x2, self.y1], [self.x2, self.y2], [self.x1, self.y2]]
    }
}

impl From<Quadro> for Caixa {
    fn from(q: Quadro) -> Self {
        Self { x1: q.x1.min(q.x2), y1: q.y1.min(q.y2), x2: q.x1.max(q.x2), y2: q.y1.max(q.y2) }
    }
}

/// Um retângulo em qualquer ângulo: a matriz leva o quadrado de lado 1 até ele.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tarja {
    pub m: Matriz,
}

impl Tarja {
    pub fn reta(c: Caixa) -> Self {
        Self { m: Matriz([c.x2 - c.x1, 0.0, 0.0, c.y2 - c.y1, c.x1, c.y1]) }
    }

    pub fn cantos(&self) -> [Ponto; 4] {
        [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]].map(|p| self.m.ponto(p))
    }

    pub fn caixa(&self) -> Caixa {
        Caixa::de(self.cantos()).expect("tem quatro cantos")
    }

    pub fn tem(&self, p: Ponto) -> bool {
        self.m.inversa().is_some_and(|i| {
            let [x, y] = i.ponto(p);
            (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y)
        })
    }

    /// Maior de todos os lados, em pontos da página.
    pub fn folgada(&self, f: f64) -> Self {
        let (l, a) = (tamanho(self.m.vetor([1.0, 0.0])).max(1e-9), tamanho(self.m.vetor([0.0, 1.0])).max(1e-9));
        let (x, y) = (f / l, f / a);
        Self { m: Matriz([1.0 + 2.0 * x, 0.0, 0.0, 1.0 + 2.0 * y, -x, -y]).depois(self.m) }
    }

    /// Quanto do outro quadro, de 0 a 1, está embaixo desta. Por amostras: basta para decidir por uma letra.
    pub fn cobre(&self, outra: &Self) -> f64 {
        const N: i32 = 8;
        let Some(volta) = self.m.inversa() else { return 0.0 };
        let dentro = (0..N * N).filter(|i| {
            let p = [(f64::from(i % N) + 0.5) / f64::from(N), (f64::from(i / N) + 0.5) / f64::from(N)];
            let [x, y] = volta.ponto(outra.m.ponto(p));
            (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y)
        });
        dentro.count() as f64 / f64::from(N * N)
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn a_volta_desfaz_a_ida() {
        let m = Matriz([2.0, 1.0, -1.0, 3.0, 10.0, -5.0]);
        assert!(m.depois(m.inversa().unwrap()).parecida(IGUAL));
        assert_eq!(Matriz([1.0, 2.0, 2.0, 4.0, 0.0, 0.0]).inversa(), None);
    }

    #[test]
    fn mede_quanto_uma_tarja_cobre() {
        let caixa = |x1, x2| Tarja::reta(Caixa { x1, y1: 0.0, x2, y2: 10.0 });
        assert_eq!(caixa(0.0, 10.0).cobre(&caixa(5.0, 15.0)), 0.5);
        assert_eq!(caixa(0.0, 10.0).cobre(&caixa(10.0, 15.0)), 0.0);
        assert_eq!(caixa(0.0, 10.0).folgada(5.0).cobre(&caixa(10.0, 15.0)), 1.0);
        // Girada um quarto de volta, em pé sobre o eixo.
        let em_pe = Tarja { m: Matriz([0.0, 10.0, -4.0, 0.0, 2.0, 0.0]) };
        assert!(em_pe.tem([0.0, 5.0]) && !em_pe.tem([5.0, 0.0]));
    }
}
