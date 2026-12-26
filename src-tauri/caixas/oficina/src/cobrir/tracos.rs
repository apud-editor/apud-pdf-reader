//! Os desenhos de linha: tirar deles o que passa embaixo de uma tarja, sem mudar nada fora dela.
//!
//! O que é pintado por dentro se resolve com a volta: o pedaço do contorno que entrava na tarja passa a andar pela borda
//! dela. Por fora, o desenho continua o mesmo, ponto por ponto; por dentro, não resta por onde ele passava.

use super::desenho::escrever_numero;
use super::geometria::{Caixa, Matriz, Ponto, Tarja};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Trecho {
    Reta(Ponto),
    Curva(Ponto, Ponto, Ponto),
}

impl Trecho {
    fn fim(&self) -> Ponto {
        match *self {
            Self::Reta(p) | Self::Curva(_, _, p) => p,
        }
    }

    fn mudado(&self, m: Matriz) -> Self {
        match *self {
            Self::Reta(p) => Self::Reta(m.ponto(p)),
            Self::Curva(a, b, c) => Self::Curva(m.ponto(a), m.ponto(b), m.ponto(c)),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Contorno {
    pub inicio: Ponto,
    pub trechos: Vec<Trecho>,
    pub fechado: bool,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Caminho(pub Vec<Contorno>);

impl Caminho {
    pub fn mover(&mut self, p: Ponto) {
        self.0.push(Contorno { inicio: p, ..Contorno::default() });
    }

    /// `false` quando não havia de onde sair.
    pub fn seguir(&mut self, t: Trecho) -> bool {
        // Depois de fechar, o próximo traço sai do começo do contorno fechado.
        if let Some(inicio) = self.0.last().filter(|c| c.fechado).map(|c| c.inicio) {
            self.mover(inicio);
        }
        let Some(c) = self.0.last_mut() else { return false };
        c.trechos.push(t);
        true
    }

    pub fn ponta(&self) -> Option<Ponto> {
        let c = self.0.last()?;
        Some(if c.fechado { c.inicio } else { c.trechos.last().map_or(c.inicio, Trecho::fim) })
    }

    pub fn fechar(&mut self) {
        if let Some(c) = self.0.last_mut() {
            c.fechado = true;
        }
    }

    pub fn retangulo(&mut self, [x, y, l, a]: [f64; 4]) {
        let trechos = [[x + l, y], [x + l, y + a], [x, y + a]].map(Trecho::Reta).to_vec();
        self.0.push(Contorno { inicio: [x, y], trechos, fechado: true });
    }

    pub fn caixa(&self, m: Matriz) -> Option<Caixa> {
        let pontos = self.0.iter().flat_map(|c| {
            std::iter::once(c.inicio).chain(c.trechos.iter().flat_map(|t| match *t {
                Trecho::Reta(p) => vec![p],
                Trecho::Curva(a, b, c) => vec![a, b, c],
            }))
        });
        Caixa::de(pontos.map(|p| m.ponto(p)))
    }

    /// Cada contorno que é de alguém, com os pontos levados a outro lugar por ele, e os outros, com os pontos em `parado`.
    /// `None` quando nenhum é.
    pub fn levado<Q>(&self, de_quem: impl Fn(&[Ponto]) -> Option<Q>, levar: impl Fn(&Q, Ponto) -> Ponto, parado: impl Fn(Ponto) -> Ponto) -> Option<Self> {
        let mut mudou = false;
        let novos = self.0.iter().map(|c| {
            let pontos: Vec<Ponto> = std::iter::once(c.inicio).chain(c.trechos.iter().flat_map(|t| match *t {
                Trecho::Reta(p) => vec![p],
                Trecho::Curva(a, b, c) => vec![a, b, c],
            })).collect();
            let quem = de_quem(&pontos);
            let levar = |p| quem.as_ref().map_or_else(|| parado(p), |q| levar(q, p));
            mudou |= quem.is_some();
            let trechos = c.trechos.iter().map(|t| match *t {
                Trecho::Reta(p) => Trecho::Reta(levar(p)),
                Trecho::Curva(a, b, c) => Trecho::Curva(levar(a), levar(b), levar(c)),
            });
            Contorno { inicio: levar(c.inicio), trechos: trechos.collect(), fechado: c.fechado }
        }).collect();
        mudou.then_some(Self(novos))
    }

    pub fn escrever(&self, saida: &mut Vec<u8>) {
        let mut comando = |pontos: &[Ponto], nome: &str| {
            for n in pontos.iter().flatten() {
                escrever_numero(*n, saida);
                saida.push(b' ');
            }
            saida.extend_from_slice(nome.as_bytes());
            saida.push(b'\n');
        };
        for c in &self.0 {
            comando(&[c.inicio], "m");
            for t in &c.trechos {
                match *t {
                    Trecho::Reta(p) => comando(&[p], "l"),
                    Trecho::Curva(a, b, c) => comando(&[a, b, c], "c"),
                }
            }
            if c.fechado {
                comando(&[], "h");
            }
        }
    }

    pub fn mudado(&self, m: Matriz) -> Self {
        Self(self.0.iter().map(|c| Contorno { inicio: m.ponto(c.inicio), trechos: c.trechos.iter().map(|t| t.mudado(m)).collect(), fechado: c.fechado }).collect())
    }

    /// Para pintar por dentro (e para recortar). `None` quando o caminho não passa pela tarja. `m`: do desenho à página.
    pub fn sem_o_miolo(&self, m: Matriz, tarja: &Tarja) -> Option<Self> {
        let (ida, volta) = ida_e_volta(m, tarja)?;
        let mut mudou = false;
        let mut novo = Vec::new();
        for c in &self.mudado(ida).0 {
            let mut c = c.clone();
            // Pintar fecha o que estava aberto.
            if c.trechos.last().is_some_and(|t| t.fim() != c.inicio) {
                c.trechos.push(Trecho::Reta(c.inicio));
            }
            let pedacos = pedacos(&c);
            if !pedacos.iter().any(|p| p.dentro) {
                novo.push(Contorno { fechado: true, ..c });
                continue;
            }
            mudou = true;
            // Um contorno inteiro lá dentro não muda nada do lado de fora.
            let Some(primeiro) = pedacos.iter().position(|p| !p.dentro) else { continue };
            let em_ordem = pedacos[primeiro..].iter().chain(&pedacos[..primeiro]);
            let mut feito = Contorno { inicio: pedacos[primeiro].de, trechos: Vec::new(), fechado: true };
            let mut entrou: Option<Ponto> = None;
            for p in em_ordem {
                if p.dentro {
                    entrou.get_or_insert(p.de);
                    continue;
                }
                if let Some(de) = entrou.take() {
                    feito.trechos.extend(pela_borda(de, p.de));
                }
                feito.trechos.push(p.trecho);
            }
            if let Some(de) = entrou {
                feito.trechos.extend(pela_borda(de, feito.inicio));
            }
            novo.push(feito);
        }
        mudou.then(|| Self(novo).mudado(volta))
    }

    /// Para riscar: o risco para na borda da tarja e recomeça do outro lado. Cada resto vem com quanto do risco já tinha
    /// passado, em medidas do desenho, para um tracejado continuar no passo.
    pub fn sem_o_risco(&self, m: Matriz, tarja: &Tarja) -> Option<Vec<(Self, f64)>> {
        let (ida, volta) = ida_e_volta(m, tarja)?;
        let mut mudou = false;
        let mut restos = Vec::new();
        for c in &self.mudado(ida).0 {
            let mut inteiro = c.clone();
            if c.fechado && c.trechos.last().is_some_and(|t| t.fim() != c.inicio) {
                inteiro.trechos.push(Trecho::Reta(c.inicio));
            }
            let pedacos = pedacos(&inteiro);
            if !pedacos.iter().any(|p| p.dentro) {
                restos.push((Self(vec![c.clone()]).mudado(volta), 0.0));
                continue;
            }
            mudou = true;
            let (mut andado, mut resto) = (0.0, None::<(Contorno, f64)>);
            for p in &pedacos {
                let comprido = comprimento(p.de, p.trecho, volta);
                if p.dentro {
                    restos.extend(resto.take().map(|(c, a)| (Self(vec![c]).mudado(volta), a)));
                } else {
                    resto.get_or_insert_with(|| (Contorno { inicio: p.de, ..Contorno::default() }, andado)).0.trechos.push(p.trecho);
                }
                andado += comprido;
            }
            restos.extend(resto.map(|(c, a)| (Self(vec![c]).mudado(volta), a)));
        }
        mudou.then_some(restos)
    }
}

/// Do desenho ao quadrado de lado 1 em que a tarja se transforma, e a volta.
fn ida_e_volta(m: Matriz, tarja: &Tarja) -> Option<(Matriz, Matriz)> {
    let ida = m.depois(tarja.m.inversa()?);
    Some((ida, ida.inversa()?))
}

struct Pedaco {
    de: Ponto,
    trecho: Trecho,
    dentro: bool,
}

/// Encostar na borda não é entrar.
const BORDA: f64 = 1e-7;

fn dentro([x, y]: Ponto) -> bool {
    (BORDA..=1.0 - BORDA).contains(&x) && (BORDA..=1.0 - BORDA).contains(&y)
}

/// O contorno partido onde ele cruza as bordas do quadrado de lado 1.
fn pedacos(c: &Contorno) -> Vec<Pedaco> {
    let mut saida = Vec::new();
    let mut de = c.inicio;
    for t in &c.trechos {
        let mut cortes = vec![0.0, 1.0];
        for eixo in 0..2 {
            for lado in [0.0, 1.0] {
                match *t {
                    Trecho::Reta(p) => {
                        let anda = p[eixo] - de[eixo];
                        if anda != 0.0 {
                            cortes.push((lado - de[eixo]) / anda);
                        }
                    }
                    Trecho::Curva(a, b, p) => cortes.extend(raizes([de[eixo] - lado, a[eixo] - lado, b[eixo] - lado, p[eixo] - lado])),
                }
            }
        }
        cortes.retain(|c| (0.0..=1.0).contains(c));
        cortes.sort_by(f64::total_cmp);
        cortes.dedup_by(|a, b| (*a - *b).abs() < 1e-12);
        let mut inicio = de;
        for par in cortes.windows(2) {
            let mut trecho = entre(de, *t, par[0], par[1]);
            let meio = no_meio(de, *t, (par[0] + par[1]) / 2.0);
            // O fim do último é o do trecho, sem o erro da conta.
            if par[1] == 1.0 {
                trecho = match trecho {
                    Trecho::Reta(_) => Trecho::Reta(t.fim()),
                    Trecho::Curva(a, b, _) => Trecho::Curva(a, b, t.fim()),
                };
            }
            saida.push(Pedaco { de: inicio, trecho, dentro: dentro(meio) });
            inicio = trecho.fim();
        }
        de = t.fim();
    }
    saida
}

fn mistura(a: Ponto, b: Ponto, t: f64) -> Ponto {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

fn no_meio(de: Ponto, t: Trecho, onde: f64) -> Ponto {
    match t {
        Trecho::Reta(p) => mistura(de, p, onde),
        Trecho::Curva(a, b, p) => {
            let (x, y, z) = (mistura(de, a, onde), mistura(a, b, onde), mistura(b, p, onde));
            mistura(mistura(x, y, onde), mistura(y, z, onde), onde)
        }
    }
}

/// O pedaço de um trecho entre dois momentos dele, de 0 a 1.
fn entre(de: Ponto, t: Trecho, ini: f64, fim: f64) -> Trecho {
    match t {
        Trecho::Reta(p) => Trecho::Reta(mistura(de, p, fim)),
        Trecho::Curva(a, b, p) => {
            // Cada ponto de controle é a curva "florida" nos três momentos.
            let flor = |r: f64, s: f64, u: f64| {
                let (x, y, z) = (mistura(de, a, r), mistura(a, b, r), mistura(b, p, r));
                mistura(mistura(x, y, s), mistura(y, z, s), u)
            };
            Trecho::Curva(flor(ini, ini, fim), flor(ini, fim, fim), flor(fim, fim, fim))
        }
    }
}

/// Os momentos em que uma curva cruza o zero, de 0 a 1.
fn raizes([a, b, c, d]: [f64; 4]) -> Vec<f64> {
    if (a > 0.0 && b > 0.0 && c > 0.0 && d > 0.0) || (a < 0.0 && b < 0.0 && c < 0.0 && d < 0.0) {
        return Vec::new();
    }
    let valor = |t: f64| {
        let s = 1.0 - t;
        s * s * s * a + 3.0 * s * s * t * b + 3.0 * s * t * t * c + t * t * t * d
    };
    // Entre duas viradas a curva só sobe ou só desce: em cada pedaço há no máximo um zero.
    let (p, q, r) = (b - a, c - b, d - c);
    let (x, y, z) = (p - 2.0 * q + r, 2.0 * (q - p), p);
    let mut viradas = vec![0.0, 1.0];
    if x.abs() < 1e-14 {
        if y != 0.0 {
            viradas.push(-z / y);
        }
    } else {
        let delta = y * y - 4.0 * x * z;
        if delta >= 0.0 {
            viradas.extend([(-y + delta.sqrt()) / (2.0 * x), (-y - delta.sqrt()) / (2.0 * x)]);
        }
    }
    viradas.retain(|t| (0.0..=1.0).contains(t));
    viradas.sort_by(f64::total_cmp);
    let mut achadas: Vec<f64> = viradas.iter().copied().filter(|t| valor(*t) == 0.0).collect();
    for par in viradas.windows(2) {
        let (mut ini, mut fim) = (par[0], par[1]);
        if valor(ini) * valor(fim) >= 0.0 {
            continue;
        }
        for _ in 0..60 {
            let meio = (ini + fim) / 2.0;
            if valor(ini) * valor(meio) <= 0.0 {
                fim = meio;
            } else {
                ini = meio;
            }
        }
        achadas.push((ini + fim) / 2.0);
    }
    achadas
}

/// De um ponto da borda a outro, pela própria borda, pelo lado mais curto.
fn pela_borda(de: Ponto, ate: Ponto) -> Vec<Trecho> {
    // Onde o ponto está, andando pela borda a partir do canto de baixo, à esquerda. A volta inteira mede 4.
    let lugar = |[x, y]: Ponto| {
        let (x, y) = (x.clamp(0.0, 1.0), y.clamp(0.0, 1.0));
        let distancias = [y, 1.0 - x, 1.0 - y, x];
        let lado = (0..4).min_by(|a, b| distancias[*a].total_cmp(&distancias[*b])).unwrap_or(0);
        lado as f64 + [x, y, 1.0 - x, 1.0 - y][lado]
    };
    const CANTOS: [Ponto; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let (a, b) = (lugar(de), lugar(ate));
    let adiante = (b - a).rem_euclid(4.0);
    let mut cantos: Vec<Ponto> = if adiante <= 2.0 {
        (1..=4).map(|k| a.floor() + f64::from(k)).filter(|c| *c - a < adiante).map(|c| CANTOS[c as usize % 4]).collect()
    } else {
        let atras = 4.0 - adiante;
        (0..=4).map(|k| a.ceil() - 1.0 - f64::from(k)).chain(std::iter::once(a.ceil())).filter(|c| a - *c > 0.0 && a - *c < atras).map(|c| CANTOS[c.rem_euclid(4.0) as usize]).collect()
    };
    if adiante > 2.0 {
        cantos.dedup();
    }
    cantos.push(ate);
    cantos.into_iter().map(Trecho::Reta).collect()
}

fn comprimento(de: Ponto, t: Trecho, m: Matriz) -> f64 {
    let partes = if matches!(t, Trecho::Reta(_)) { 1 } else { 64 };
    let ponto = |i: i32| m.ponto(no_meio(de, t, f64::from(i) / f64::from(partes)));
    (0..partes).map(|i| (ponto(i), ponto(i + 1))).map(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1])).sum()
}

#[cfg(test)]
mod testes {
    use super::super::geometria::IGUAL;
    use super::*;

    fn tarja() -> Tarja {
        Tarja::reta(Caixa { x1: 10.0, y1: 10.0, x2: 20.0, y2: 20.0 })
    }

    /// Quantas voltas o caminho dá em torno de um ponto: é o que diz se ele é pintado.
    fn voltas(c: &Caminho, p: Ponto) -> i32 {
        let mut n = 0;
        for c in &c.0 {
            let mut pontos = vec![c.inicio];
            let mut de = c.inicio;
            for t in &c.trechos {
                pontos.extend((1..=200).map(|i| no_meio(de, *t, f64::from(i) / 200.0)));
                de = t.fim();
            }
            pontos.push(c.inicio);
            for par in pontos.windows(2) {
                let (a, b) = (par[0], par[1]);
                let lado = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
                if a[1] <= p[1] && b[1] > p[1] && lado > 0.0 {
                    n += 1;
                } else if a[1] > p[1] && b[1] <= p[1] && lado < 0.0 {
                    n -= 1;
                }
            }
        }
        n
    }

    fn igual_por_fora(c: &Caminho, novo: &Caminho) {
        for i in 0..60 * 60 {
            let p = [f64::from(i % 60) * 0.5 + 0.131, f64::from(i / 60) * 0.5 + 0.173];
            if !tarja().tem(p) {
                assert_eq!(voltas(c, p), voltas(novo, p), "em {p:?}");
            }
        }
        for t in novo.0.iter().flat_map(|c| pedacos(&Caminho(vec![c.clone()]).mudado(tarja().m.inversa().unwrap()).0[0])) {
            assert!(!t.dentro, "ainda passa por dentro");
        }
    }

    #[test]
    fn por_fora_o_pintado_nao_muda() {
        // Um triângulo com a ponta na tarja, uma curva que a atravessa, uma forma toda dentro e uma que a cerca.
        let mut c = Caminho::default();
        c.mover([5.0, 5.0]);
        c.seguir(Trecho::Reta([15.0, 18.0]));
        c.seguir(Trecho::Reta([25.0, 3.0]));
        c.fechar();
        c.mover([2.0, 12.0]);
        c.seguir(Trecho::Curva([12.0, 30.0], [18.0, 0.0], [28.0, 25.0]));
        c.seguir(Trecho::Reta([2.0, 28.0]));
        c.retangulo([12.0, 12.0, 3.0, 3.0]);
        c.retangulo([1.0, 1.0, 27.0, 27.0]);
        let novo = c.sem_o_miolo(IGUAL, &tarja()).unwrap();
        assert_eq!(novo.0.len(), 3);
        igual_por_fora(&c, &novo);
        // Quem só cerca a tarja fica igual.
        assert_eq!(Caminho(vec![c.0[3].clone()]).sem_o_miolo(IGUAL, &tarja()), None);
    }

    #[test]
    fn um_contorno_que_entra_e_sai_varias_vezes() {
        let mut c = Caminho::default();
        c.mover([0.0, 12.0]);
        for (i, y) in [25.0, 13.0, 25.0, 14.0, 5.0, 16.0, 27.0].into_iter().enumerate() {
            c.seguir(Trecho::Reta([4.0 * i as f64 + 1.0, y]));
        }
        c.seguir(Trecho::Curva([15.0, 15.0], [15.0, 15.0], [12.0, 1.0]));
        c.fechar();
        igual_por_fora(&c, &c.sem_o_miolo(IGUAL, &tarja()).unwrap());
    }

    #[test]
    fn o_risco_para_na_borda() {
        let mut c = Caminho::default();
        c.mover([0.0, 15.0]);
        c.seguir(Trecho::Reta([30.0, 15.0]));
        let restos = c.sem_o_risco(IGUAL, &tarja()).unwrap();
        let pontas: Vec<_> = restos.iter().map(|(c, a)| (c.0[0].inicio[0].round(), c.0[0].trechos[0].fim()[0].round(), a.round())).collect();
        assert_eq!(pontas, [(0.0, 10.0, 0.0), (20.0, 30.0, 20.0)]);
        let mut longe = Caminho::default();
        longe.retangulo([0.0, 0.0, 5.0, 5.0]);
        assert_eq!(longe.sem_o_risco(IGUAL, &tarja()), None);
        // Riscar em volta da tarja, encostado nela, não é passar por dentro.
        let mut moldura = Caminho::default();
        moldura.retangulo([10.0, 10.0, 10.0, 10.0]);
        assert_eq!(moldura.sem_o_risco(IGUAL, &tarja()), None);
    }
}
