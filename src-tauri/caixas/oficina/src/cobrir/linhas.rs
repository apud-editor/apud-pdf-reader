//! O que acontece com uma linha em que letras somem.
//!
//! Se as outras ficassem exatamente onde estavam, o buraco teria a largura exata do que havia ali, e com uma lista de
//! nomes e as medidas da letra se descobriria qual cabe. Por isso a tarja tem sempre uma largura redonda, e o resto da
//! linha encosta nela: anda no máximo metade do tamanho da letra. Numa linha esticada até a margem, o espaço entre as
//! palavras também contaria (o que sobra na linha é a largura de tudo junto), e ele também vira um número redondo.

use super::geometria::{tamanho, Caixa, Matriz, Ponto, Tarja};
use super::pagina::{Destino, Glifo};

/// A largura das tarjas é um múltiplo disto, em tamanhos da letra.
const PASSO: f64 = 1.0;
/// O mesmo para o espaço entre as palavras e entre as letras de uma linha esticada.
const PASSO_DO_ESPACO: f64 = 0.05;
const PASSO_DAS_LETRAS: f64 = 0.02;
/// E para o lugar de cada letra. Todo programa arredonda onde ela fica, e o que sobra da conta depende da linha inteira:
/// com uma lista de nomes, daria para conferir qual sumiu.
pub const PASSO_DO_LUGAR: f64 = 0.01;
/// E para o começo de um risco, em pontos. Mais que isto, e duas bordas de uma tabela não se encontrariam.
pub const PASSO_DO_TRACO: f64 = 0.01;
/// O mesmo, para o espaço numa linha que vai até a margem.
const PASSO_ATE_A_MARGEM: f64 = 0.002;
/// Um vão maior que isto, seguido de um lugar dito de novo, é outra coluna.
const OUTRA_COLUNA: f64 = 2.0;
/// E para o que acompanha a linha sem ter a medida das palavras, em alturas dela.
const PASSO_DO_RISCO: f64 = 0.1;
/// Numa página que é foto, o texto por trás dela cai só mais ou menos em cima do que se vê. Para os lados, e para cima e
/// para baixo: a perna de um "j" passa mais.
const FOLGA_NA_FOTO: Ponto = [0.08, 0.14];
/// Quanto de uma letra precisa estar embaixo de uma área para ela sumir. O meio dela sempre basta.
const EMBAIXO: f64 = 0.25;

pub enum Pedido {
    /// As letras de um trecho, pela posição na lista da página.
    Letras(Vec<usize>),
    Area(Caixa),
}

#[derive(Debug, Default)]
pub struct Mudancas {
    pub destinos: Vec<Destino>,
    pub tarjas: Vec<Tarja>,
    pub faixas: Vec<Faixa>,
    /// O que se cobriu está numa conta de várias linhas, e o lugar das outras diz a largura do que havia aqui.
    pub duvida: bool,
}

/// Uma linha que se arrumou, e para onde foi cada lugar dela. O que a acompanha (o risco embaixo de uma palavra, o
/// quadro de um link) anda junto: parado, diria onde ela estava.
#[derive(Debug, Clone)]
pub struct Faixa {
    d: Ponto,
    pe: f64,
    alto: f64,
    /// Das pontas das letras e das tarjas, em ordem, onde estavam e onde ficaram.
    pares: Vec<(f64, f64)>,
    /// Onde estava o que sumiu.
    tapados: Vec<(f64, f64)>,
    /// O que é dela e passa da altura dela: as frações, os sinais grandes.
    altos: Vec<Alto>,
    /// As tarjas dela, na lista das da página.
    pub tarjas: std::ops::Range<usize>,
}

/// Um trecho da linha, ao longo dela e de través.
#[derive(Debug, Clone, Copy)]
struct Alto {
    u: (f64, f64),
    v: (f64, f64),
}

impl Faixa {
    /// Todos os pontos estão na linha, com esta folga; ou são de um risco (o de uma fração, o de uma raiz) que encosta no
    /// que passa da altura dela.
    pub fn tem(&self, pontos: &[Ponto], folga: f64) -> bool {
        let (Some(primeiro), Some(ultimo)) = (self.pares.first(), self.pares.last()) else { return false };
        let folga = folga * (self.alto - self.pe);
        let de = |f: fn(Ponto, Ponto) -> f64| pontos.iter().map(|p| f(self.d, *p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), n| (a.min(n), b.max(n)));
        let (u, v) = (de(ao_longo), de(de_traves));
        let encosta = |a: &Alto| a.u.0 - 0.1 * folga <= u.1 && u.0 <= a.u.1 + 0.1 * folga && a.v.0 <= v.0 && v.1 <= a.v.1;
        primeiro.0 - folga <= u.0 && u.1 <= ultimo.0 + folga && (self.pe - folga <= v.0 && v.1 <= self.alto + folga || self.altos.iter().any(encosta))
    }

    /// A distância, de través, do meio destes pontos ao meio da linha.
    pub fn longe(&self, pontos: &[Ponto]) -> f64 {
        let v = pontos.iter().map(|p| de_traves(self.d, *p)).sum::<f64>() / pontos.len().max(1) as f64;
        (v - (self.pe + self.alto) / 2.0).abs()
    }

    /// Vai com a ponta de letra mais perto. A distância até ela se arredonda: exata, diria quanto a linha andou.
    pub fn levar(&self, p: Ponto) -> Ponto {
        let u = ao_longo(self.d, p);
        let i = self.pares.partition_point(|par| par.0 <= u);
        let vizinhas = [i.checked_sub(1), Some(i)].into_iter().flatten().filter_map(|i| self.pares.get(i));
        let Some((era, e)) = vizinhas.min_by(|a, b| (a.0 - u).abs().total_cmp(&(b.0 - u).abs())) else { return p };
        let passo = PASSO_DO_RISCO * (self.alto - self.pe);
        let novo = if self.tapados.iter().any(|t| t.0 + 1e-6 < u && u < t.1 - 1e-6) {
            *e
        } else if (era - e).abs() < 1e-4 {
            u
        } else {
            e + ((u - era) / passo).round() * passo
        };
        [p[0] + self.d[0] * (novo - u), p[1] + self.d[1] * (novo - u)].map(|n| redondo(n, PASSO_DO_TRACO))
    }

    pub fn parada(&self) -> bool {
        self.pares.iter().all(|(a, b)| (a - b).abs() < 1e-4)
    }

    /// Onde a linha esteve e está, com uma folga.
    pub fn caixa(&self) -> Caixa {
        self.de_a((f64::NEG_INFINITY, f64::INFINITY), (self.pe, self.alto))
    }

    /// O mesmo, com o que passa da altura dela.
    pub fn caixas(&self) -> Vec<Caixa> {
        std::iter::once(self.caixa()).chain(self.altos.iter().map(|a| self.de_a(a.u, a.v))).collect()
    }

    pub fn tem_altos(&self) -> bool {
        !self.altos.is_empty()
    }

    fn de_a(&self, u: (f64, f64), v: (f64, f64)) -> Caixa {
        let us = self.pares.iter().filter(|p| u.0 - 1e-6 <= p.0 && p.0 <= u.1 + 1e-6).flat_map(|(a, b)| [*a, *b]);
        let (u1, u2) = us.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), u| (a.min(u), b.max(u)));
        let d = self.d;
        let ponto = |u: f64, v: f64| [d[0] * u - d[1] * v, d[1] * u + d[0] * v];
        let folga = 0.15 * (self.alto - self.pe);
        Caixa::de([ponto(u1, v.0), ponto(u2, v.0), ponto(u1, v.1), ponto(u2, v.1)]).expect("tem quatro cantos").folgada(folga)
    }

    pub fn altura(&self) -> f64 {
        self.alto - self.pe
    }

    /// De um lugar da linha a outro.
    pub fn pedaco(&self, u1: f64, u2: f64) -> Tarja {
        let (d, a) = (self.d, self.alto - self.pe);
        Tarja { m: Matriz([d[0] * (u2 - u1), d[1] * (u2 - u1), -d[1] * a, d[0] * a, d[0] * u1 - d[1] * self.pe, d[1] * u1 + d[0] * self.pe]) }
    }

    /// De onde a onde estes quadros vão, ao longo dela.
    pub fn alcance(&self, quadros: impl IntoIterator<Item = Tarja>) -> (f64, f64) {
        quadros.into_iter().flat_map(|q| q.cantos()).map(|p| ao_longo(self.d, p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), u| (a.min(u), b.max(u)))
    }
}

/// Uma letra na régua da sua linha: `u` ao longo dela, `v` de través.
struct NaLinha {
    qual: usize,
    u: f64,
    largura: f64,
    corpo: f64,
    /// Não se apoia nela, e a acompanha.
    acompanha: bool,
}

/// A direção da linha e o tamanho da letra na página.
fn regua(g: &Glifo) -> (Ponto, f64) {
    let eixo = g.m.vetor([1.0, 0.0]);
    let t = tamanho(eixo).max(1e-9);
    // Uma letra desenhada à mão pode ter a sua régua própria; a altura diz o tamanho de verdade.
    let corpo = tamanho(g.m.vetor([0.0, 1.0])) * g.altura / 1.2;
    ([eixo[0] / t, eixo[1] / t], corpo.max(1e-6))
}

/// O meio do caminho é sempre para longe do zero, também quando a conta erra por um fio.
pub fn redondo(n: f64, passo: f64) -> f64 {
    ((n / passo).abs() + 0.01).round().copysign(n) * passo
}

fn ao_longo(d: Ponto, p: Ponto) -> f64 {
    p[0] * d[0] + p[1] * d[1]
}

fn de_traves(d: Ponto, p: Ponto) -> f64 {
    p[1] * d[0] - p[0] * d[1]
}

fn meio(g: &Glifo) -> Ponto {
    g.m.ponto([g.avanco / 2.0, (g.alto + g.pe) / 2.0])
}

/// O quadro que cobre estas letras, todas da mesma linha.
fn quadro_de(glifos: &[Glifo], quais: &[usize]) -> Option<Tarja> {
    let (d, _) = regua(&glifos[*quais.first()?]);
    let largura = |g: &Glifo| g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0]));
    let (mut u1, mut u2) = (f64::INFINITY, f64::NEG_INFINITY);
    for g in quais.iter().map(|&i| &glifos[i]) {
        let u = ao_longo(d, g.origem());
        (u1, u2) = (u1.min(u), u2.max(u + largura(g)));
    }
    Some(quadro(glifos, quais, d, u1, u2))
}

/// Na linha destas letras, e da altura delas, do lugar `u1` ao `u2`.
fn quadro(glifos: &[Glifo], quais: &[usize], d: Ponto, u1: f64, u2: f64) -> Tarja {
    let maior = |grandes: bool| quais.iter().map(|&i| &glifos[i]).filter(|g| g.grande == grandes).max_by(|a, b| regua(a).1.total_cmp(&regua(b).1));
    let g = maior(false).or_else(|| maior(true)).expect("há pelo menos uma letra");
    let alto = g.m.vetor([0.0, g.alto - g.pe]);
    let o = g.origem();
    let anda = u1 - ao_longo(d, o);
    let pe = g.m.vetor([0.0, g.pe]);
    let canto = [o[0] + d[0] * anda + pe[0], o[1] + d[1] * anda + pe[1]];
    let da_linha = Matriz([d[0] * (u2 - u1).max(0.01), d[1] * (u2 - u1).max(0.01), alto[0], alto[1], canto[0], canto[1]]);
    // Um sinal que não cabe na altura da linha estica a tarja até ele.
    let (v0, altura) = (de_traves(d, canto), de_traves(d, alto));
    let (mut de, mut ate) = (0.0f64, 1.0f64);
    for g in quais.iter().map(|&i| &glifos[i]).filter(|g| g.grande) {
        let na_tarja = |y: f64| (de_traves(d, g.m.ponto([0.0, y])) - v0) / altura;
        (de, ate) = (de.min(na_tarja(g.pe)), ate.max(na_tarja(g.alto)));
    }
    Tarja { m: Matriz([1.0, 0.0, 0.0, ate - de, 0.0, de]).depois(da_linha) }
}

/// Quanto uma se apoia acima ou abaixo da outra.
fn fora_da_linha(a: &Glifo, b: &Glifo) -> f64 {
    let (pa, pb) = (a.apoio(), b.apoio());
    de_traves(regua(a).0, [pa[0] - pb[0], pa[1] - pb[1]])
}

fn mesma_linha(a: &Glifo, b: &Glifo) -> bool {
    let ((da, ta), (db, tb)) = (regua(a), regua(b));
    ao_longo(da, db) > 0.999 && fora_da_linha(a, b).abs() < 0.45 * ta.max(tb)
}

/// `figuras`: onde a página tem fotos.
pub fn planejar(glifos: &[Glifo], pedidos: &[Pedido], figuras: &[Caixa]) -> Mudancas {
    let mut some = vec![false; glifos.len()];
    let mut m = Mudancas::default();
    // De cada letra que some por ter sido escolhida (e não por uma área), a tarja se desenha pela linha. Aqui se guarda em
    // que pedido, a partir de 1.
    let mut com_tarja = vec![0; glifos.len()];
    for (pedido, vez) in pedidos.iter().zip(1..) {
        match pedido {
            Pedido::Area(c) => {
                let t = Tarja::reta(*c);
                for (i, g) in glifos.iter().enumerate() {
                    let toca = |onde: &Tarja| t.tem(onde.m.ponto([0.5, 0.5])) || t.cobre(onde) >= EMBAIXO;
                    if t.tem(meio(g)) || toca(&g.quadro()) || g.tinta.is_some_and(|c| toca(&Tarja::reta(c))) {
                        some[i] = true;
                    }
                }
                m.tarjas.push(t);
            }
            Pedido::Letras(quais) => {
                let mut faltam = quais.clone();
                while let Some(&primeira) = faltam.first() {
                    let (desta, outras): (Vec<_>, Vec<_>) = faltam.iter().partition(|&&i| mesma_linha(&glifos[primeira], &glifos[i]));
                    faltam = outras;
                    let Some(t) = quadro_de(glifos, &desta) else { continue };
                    for &i in &desta {
                        (some[i], com_tarja[i]) = (true, vez);
                    }
                    // A mesma palavra pode estar escrita duas vezes, uma em cima da outra, ou atrás de uma foto.
                    for (i, g) in glifos.iter().enumerate() {
                        if !some[i] && (t.tem(meio(g)) || t.cobre(&g.quadro()) >= 0.5) {
                            (some[i], com_tarja[i]) = (true, vez);
                        }
                    }
                }
            }
        }
    }
    m.destinos = some.iter().map(|s| if *s { Destino::Some } else { Destino::Fica }).collect();

    let mut vistas = vec![false; glifos.len()];
    for i in 0..glifos.len() {
        if !some[i] || vistas[i] {
            continue;
        }
        let (d, corpo) = regua(&glifos[i]);
        let v = de_traves(d, glifos[i].apoio());
        let mut linha: Vec<NaLinha> = Vec::new();
        // As metades de uma fração, que não se apoiam na linha e estão no meio dela.
        let mut no_meio: Vec<(f64, f64)> = Vec::new();
        for (k, g) in glifos.iter().enumerate() {
            let largura = g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0]));
            let u = ao_longo(d, g.origem());
            if mesma_linha(&glifos[i], g) {
                linha.push(NaLinha { qual: k, u, largura, corpo: regua(g).1, acompanha: false });
            } else if !g.espaco && de_traves(d, g.m.ponto([0.0, g.pe])) < v + 0.25 * corpo && de_traves(d, g.m.ponto([0.0, g.alto])) > v && ao_longo(regua(g).0, d) > 0.999 {
                no_meio.push((u, u + largura));
            }
        }
        linha.sort_by(|a, b| a.u.total_cmp(&b.u).then(a.qual.cmp(&b.qual)));
        let da_letra = colunas(&linha, &no_meio, glifos).into_iter().find(|c| linha[c.clone()].iter().any(|n| n.qual == i));
        let mut coluna = linha.drain(da_letra.expect("a letra está na sua linha")).collect::<Vec<_>>();
        // Duas linhas pequenas ao lado de uma letra grande não são uma linha só.
        if empilhadas(&coluna, glifos) {
            coluna.retain(|n| bem_na_linha(&glifos[i], &glifos[n.qual]));
        }
        for n in &coluna {
            vistas[n.qual] |= some[n.qual];
        }
        let formula = acompanhar(&mut coluna, glifos, d, &some);
        arrumar(&coluna, &formula, glifos, d, &some, &com_tarja, figuras, &mut m);
    }
    m
}

/// Mais exigente que [`mesma_linha`]: vale também para a menor das duas letras.
fn bem_na_linha(a: &Glifo, b: &Glifo) -> bool {
    fora_da_linha(a, b).abs() < 0.45 * regua(a).1.min(regua(b).1)
}

/// O que há numa linha além das letras que se apoiam nela.
#[derive(Default)]
struct Formula {
    /// Os trechos em que tudo anda junto.
    juntos: Vec<Alto>,
    /// Um parêntese ou uma chave dela abraça também outras linhas, que não andam com ela.
    duvida: bool,
}

/// Junta à linha o que faz parte dela sem se apoiar nela: as duas metades de uma fração, os limites de um somatório, o
/// expoente de um parêntese alto. Parado, ficaria longe do resto da fórmula, e contaria quanto a linha andou.
fn acompanhar(coluna: &mut Vec<NaLinha>, glifos: &[Glifo], d: Ponto, some: &[bool]) -> Formula {
    /// Letras com um vão menor que este entre elas são um pedaço só. Assim uma linha vizinha é um pedaço comprido.
    const VAO: f64 = 0.8;
    /// Quanto da altura de um pedaço está ao lado da linha. De uma linha vizinha, quase nada.
    const AO_LADO: f64 = 0.25;
    /// A distância de um limite ao seu somatório, e de uma metade da fração à outra.
    const PERTO: f64 = 0.35;
    /// O que vem no fim da linha, ou antes do começo, encosta nela.
    const ENCOSTA: f64 = 0.6;
    /// Dentro de uma fórmula os vãos são maiores: entre as colunas de uma matriz, e antes do "se" de uma chave.
    const ENCOSTA_NA_FORMULA: f64 = 1.2;
    /// Um sinal muito alto vem em pedaços, um em cima do outro.
    const EMENDA: f64 = 0.1;
    /// Até onde vale a pena procurar, em tamanhos da letra.
    const LONGE: f64 = 4.0;

    struct Pedaco {
        letras: Vec<NaLinha>,
        onde: Alto,
        /// Tem um sinal grande, que pode ter limites em cima e embaixo.
        grande: bool,
    }
    impl Pedaco {
        fn da_formula(&self) -> bool {
            self.grande || self.letras[0].acompanha
        }
    }
    let onde_fica = |n: &NaLinha| {
        let g = &glifos[n.qual];
        let v = |y: f64| de_traves(d, g.m.ponto([0.0, y]));
        (Alto { u: (n.u, n.u + n.largura), v: (v(g.pe), v(g.alto)) }, g.grande)
    };
    let pedaco = |n: NaLinha| {
        let (onde, grande) = onde_fica(&n);
        Pedaco { onde, grande, letras: vec![n] }
    };
    let junta = |a: (f64, f64), b: (f64, f64)| a.1.min(b.1) - a.0.max(b.0);
    let os_dois = |a: Alto, b: Alto| Alto { u: (a.u.0.min(b.u.0), a.u.1.max(b.u.1)), v: (a.v.0.min(b.v.0), a.v.1.max(b.v.1)) };
    let Some(primeira) = coluna.first() else { return Formula::default() };
    let v_da_linha = de_traves(d, glifos[primeira.qual].apoio());
    let corpo = coluna.iter().map(|n| n.corpo).fold(0.0, f64::max);
    let ja: std::collections::HashSet<usize> = coluna.iter().map(|n| n.qual).collect();
    let mut soltas: Vec<NaLinha> = glifos.iter().enumerate().filter(|(k, g)| !ja.contains(k) && (de_traves(d, g.apoio()) - v_da_linha).abs() < LONGE * corpo).filter_map(|(k, g)| {
        let (da_letra, corpo) = regua(g);
        (ao_longo(da_letra, d) > 0.999).then(|| NaLinha { qual: k, u: ao_longo(d, g.origem()), largura: g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0])), corpo, acompanha: true })
    }).collect();
    soltas.sort_by(|a, b| a.u.total_cmp(&b.u).then(a.qual.cmp(&b.qual)));

    let mut pedacos: Vec<Pedaco> = Vec::new();
    for n in soltas {
        let novo = pedaco(n);
        let n = &novo.letras[0];
        let (mut dele, outros): (Vec<_>, Vec<_>) = pedacos.into_iter().partition(|p| p.letras.iter().any(|o| n.u < o.u + o.largura + VAO * corpo && mesma_linha(&glifos[o.qual], &glifos[n.qual])));
        pedacos = outros;
        dele.push(novo);
        pedacos.extend(dele.into_iter().reduce(|mut a, mut b| {
            a.letras.append(&mut b.letras);
            Pedaco { letras: a.letras, onde: os_dois(a.onde, b.onde), grande: a.grande || b.grande }
        }));
    }
    // Tem de caber num vão da linha: onde ela tem letras, em cima e embaixo só há outras linhas. Um índice embaixo de um
    // expoente não conta.
    let (mut pedacos, mut de_outras): (Vec<_>, Vec<_>) = pedacos.into_iter().partition(|p| {
        let u = p.onde.u;
        let cabe = |n: &NaLinha| glifos[n.qual].espaco || glifos[n.qual].grande || n.corpo < 0.85 * corpo || junta(u, (n.u, n.u + n.largura)) <= 0.15 * n.largura.min(u.1 - u.0);
        p.letras.iter().all(|n| !some[n.qual]) && coluna.iter().all(cabe)
    });
    // O fim de outra linha pode caber, e continua a ser dela.
    let seguidos = |p: &Pedaco, o: &Pedaco| junta(p.onde.u, o.onde.u) > -OUTRA_COLUNA * corpo && p.letras.iter().any(|n| o.letras.iter().any(|m| mesma_linha(&glifos[m.qual], &glifos[n.qual])));
    while let Some(i) = pedacos.iter().position(|p| de_outras.iter().any(|o| seguidos(p, o))) {
        de_outras.push(pedacos.swap_remove(i));
    }
    let mut da_linha: Vec<Pedaco> = coluna.drain(..).map(pedaco).collect();
    let ao_lado = |p: &Pedaco, q: &Pedaco| {
        let (a, b) = (p.onde, q.onde);
        junta(a.u, b.u) > -(if q.da_formula() { ENCOSTA_NA_FORMULA } else { ENCOSTA }) * corpo && junta(a.v, b.v) > AO_LADO * (a.v.1 - a.v.0).min(b.v.1 - b.v.0)
    };
    let e_dela = |p: &Pedaco, q: &Pedaco| ao_lado(p, q) || q.da_formula() && junta(p.onde.u, q.onde.u) > 0.0 && junta(p.onde.v, q.onde.v) > -PERTO * corpo;
    let mut juntos = Vec::new();
    while let Some(i) = pedacos.iter().position(|p| da_linha.iter().any(|q| e_dela(p, q))) {
        let p = pedacos.swap_remove(i);
        juntos.push(p.onde);
        juntos.extend(da_linha.iter().filter(|q| q.da_formula() && e_dela(&p, q)).map(|q| os_dois(p.onde, q.onde)));
        da_linha.push(p);
    }
    // O que ficou de fora e está dentro de um sinal grande dela, ou é um pedaço dele, teria de andar também.
    let u = da_linha.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), q| (a.min(q.onde.u.0), b.max(q.onde.u.1)));
    let miolo = (v_da_linha, v_da_linha + 0.5 * corpo);
    let grandes: Vec<Alto> = da_linha.iter().flat_map(|q| &q.letras).map(&onde_fica).filter_map(|(onde, grande)| grande.then_some(onde)).collect();
    let duvida = pedacos.iter().chain(&de_outras).filter(|p| junta(p.onde.u, u) > 0.0).any(|p| {
        let ao_lado = |q: &Alto| junta(p.onde.v, q.v) > AO_LADO * (p.onde.v.1 - p.onde.v.0).min(q.v.1 - q.v.0);
        let pedaco_dele = |n: &Alto| junta(n.v, miolo) > 0.0 || grandes.iter().any(|q| junta(n.u, q.u) > 0.0 && junta(n.v, q.v) > -EMENDA * corpo);
        grandes.iter().any(ao_lado) || p.letras.iter().map(&onde_fica).any(|(onde, grande)| grande && pedaco_dele(&onde))
    });
    coluna.extend(da_linha.into_iter().flat_map(|p| p.letras));
    coluna.sort_by(|a, b| a.u.total_cmp(&b.u).then(a.qual.cmp(&b.qual)));
    Formula { juntos, duvida }
}

/// Há uma letra em cima da outra, de linhas diferentes.
fn empilhadas(linha: &[NaLinha], glifos: &[Glifo]) -> bool {
    linha.iter().enumerate().any(|(i, a)| {
        linha[i + 1..].iter().take_while(|b| b.u < a.u + a.largura).any(|b| {
            let juntas = (a.u + a.largura).min(b.u + b.largura) - b.u;
            juntas > 0.3 * a.largura.min(b.largura) && !bem_na_linha(&glifos[a.qual], &glifos[b.qual])
        })
    })
}

fn colunas(linha: &[NaLinha], no_meio: &[(f64, f64)], glifos: &[Glifo]) -> Vec<std::ops::Range<usize>> {
    let (mut cortes, mut fim) = (vec![0], f64::NEG_INFINITY);
    let mut no_meio = no_meio.to_vec();
    no_meio.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut no_meio = no_meio.into_iter().peekable();
    for (i, n) in linha.iter().enumerate() {
        while let Some((_, ate)) = no_meio.next_if(|m| m.0 < n.u && m.0 - fim <= OUTRA_COLUNA * n.corpo) {
            fim = fim.max(ate);
        }
        if i > 0 && glifos[n.qual].novo && n.u - fim > OUTRA_COLUNA * n.corpo {
            cortes.push(i);
        }
        fim = fim.max(n.u + n.largura);
    }
    cortes.push(linha.len());
    cortes.windows(2).map(|c| c[0]..c[1]).collect()
}

/// Um pedaço da linha que anda junto: uma palavra, ou o que sumiu.
struct Bloco<'l> {
    letras: Vec<&'l NaLinha>,
    some: bool,
    ini: f64,
    fim: f64,
    /// Os espaços escritos entre este e o seguinte.
    espacos: Vec<&'l NaLinha>,
}

/// O espaço entre dois blocos seguidos.
struct Vao {
    largura: f64,
    /// Quanto os espaços escritos ali andam sozinhos.
    natural: f64,
    /// Separa duas palavras que ficam: conta o jeito da linha, e não o que sumiu.
    da_linha: bool,
    junto_da_tarja: bool,
}

impl Vao {
    fn extra(&self) -> f64 {
        self.largura - self.natural
    }
}

#[allow(clippy::too_many_arguments)]
fn arrumar(coluna: &[NaLinha], formula: &Formula, glifos: &[Glifo], d: Ponto, some: &[bool], com_tarja: &[usize], figuras: &[Caixa], m: &mut Mudancas) {
    let blocos = em_blocos(coluna, &formula.juntos, glifos, some, com_tarja);
    let (Some(primeiro), Some(ultimo)) = (blocos.first(), blocos.last()) else { return };
    let primeira_tarja = m.tarjas.len();
    let corpo = coluna.iter().filter(|n| some[n.qual]).map(|n| n.corpo).fold(0.0, f64::max);
    let passo = PASSO * corpo;
    let e_espaco = |v: &Vao| v.largura > 0.1 * corpo;

    let vaos: Vec<Vao> = blocos.windows(2).map(|p| Vao {
        largura: p[1].ini - p[0].fim,
        natural: p[0].espacos.iter().map(|n| n.largura).sum(),
        da_linha: !p[0].some && !p[1].some,
        junto_da_tarja: p[0].some || p[1].some,
    }).collect();
    // Quanto o PDF acrescentou a cada espaço, pelos que não encostam no que sumiu; se todos encostam, por todos.
    let mut extras: Vec<f64> = vaos.iter().filter(|v| v.da_linha && e_espaco(v)).map(Vao::extra).collect();
    if extras.is_empty() {
        extras = vaos.iter().filter(|v| e_espaco(v)).map(Vao::extra).collect();
    }
    extras.sort_by(f64::total_cmp);
    let comum = extras.get(extras.len() / 2).copied().unwrap_or(0.0);
    // Os das palavras esticam todos por igual. Os de dentro de uma fórmula, e os de uma tabela, têm medida própria.
    let igual = |v: &Vao| e_espaco(v) && (v.extra() - comum).abs() < 0.14 * corpo;
    let esticada = extras.iter().any(|e| e.abs() > 0.015 * corpo);
    // E a cada letra.
    let entre_letras = entre_letras(&blocos, glifos, d);
    let aberta = if entre_letras.abs() > 0.002 { (redondo(entre_letras, PASSO_DAS_LETRAS) - entre_letras) * corpo } else { 0.0 };

    let na_ponta = margem_de_outras(primeiro, glifos, d, false).is_some();
    m.duvida |= formula.duvida;
    let inicio = if na_ponta { primeiro.ini } else { redondo(primeiro.ini, passo) };
    let sobre_figura = |b: &Bloco| {
        let quais: Vec<usize> = b.letras.iter().map(|n| n.qual).collect();
        quadro_de(glifos, &quais).is_some_and(|q| figuras.iter().any(|f| f.toca(&q.caixa())))
    };
    let pela_area = |b: &Bloco| b.letras.iter().all(|n| com_tarja[n.qual] == 0);
    let para_cima = |b: &Bloco| pela_area(b) || sobre_figura(b);
    let vezes = |b: &Bloco, certo: f64| (if para_cima(b) { (certo / passo - 1e-6).ceil() } else { (certo / passo).round() }).max(1.0) * passo;
    let arrumados: Vec<(Vec<f64>, f64)> = blocos.iter().map(|b| lugares_no_bloco(b, glifos, aberta)).collect();

    let mut extra = redondo(comum, PASSO_DO_ESPACO * corpo);
    // Uma linha que vai de margem a margem continua assim: os espaços se fazem de novo com o que se vê e com a largura
    // redonda da tarja, e não contam mais nada.
    let iguais = vaos.iter().filter(|v| igual(v)).count();
    let proprio = |v: &Vao| v.natural + redondo(v.extra(), PASSO_DO_ESPACO * corpo);
    let mut na_margem = false;
    let margem = (esticada && iguais > 0 && !ultimo.some).then(|| margem_de_outras(ultimo, glifos, d, true)).flatten();
    if let Some(margem) = margem {
        let ocupado: f64 = blocos.iter().zip(&arrumados).map(|(b, (_, comprido))| if b.some { vezes(b, b.fim - b.ini) } else { *comprido }).sum();
        let naturais: f64 = vaos.iter().filter(|v| e_espaco(v)).map(|v| if igual(v) { v.natural } else { proprio(v) }).sum();
        let cabe = redondo((margem - inicio - ocupado - naturais) / iguais as f64, PASSO_ATE_A_MARGEM * corpo);
        if (cabe - comum).abs() < 0.2 * corpo && blocos.iter().all(|b| !b.some || !para_cima(b)) {
            (extra, na_margem) = (cabe, true);
        }
    }

    let mut lugar = inicio;
    let mut pares: Vec<(f64, f64)> = Vec::new();
    let mut tapados: Vec<(f64, f64)> = Vec::new();
    // Antes do que sumiu, numa linha que começa na margem, nada andou.
    let mut parado = !na_margem;
    for (i, b) in blocos.iter().enumerate() {
        parado &= !b.some && (lugar - b.ini).abs() < 1e-6;
        if !parado {
            lugar = redondo(lugar, PASSO_DO_LUGAR * corpo);
        }
        let novo_comprido = if b.some {
            // O erro que já havia entra na conta: o que vem depois fica o mais perto possível de onde estava.
            let certo = b.fim - b.ini + if na_margem { 0.0 } else { b.ini - lugar };
            let n = if i + 1 == blocos.len() { ((b.fim - b.ini) / passo - 1e-6).ceil().max(1.0) * passo } else { vezes(b, certo) };
            if !pela_area(b) {
                let quais: Vec<usize> = b.letras.iter().map(|n| n.qual).collect();
                let meio_passo = passo / 2.0;
                m.tarjas.push(if b.letras.iter().all(|n| glifos[n.qual].invisivel) {
                    // Atrás de uma foto o que se vê não anda: a tarja fica no lugar do dado, com uma folga.
                    let folga = FOLGA_NA_FOTO[0] * corpo;
                    let sobra = ((b.fim - b.ini + 2.0 * folga) / meio_passo).ceil() * meio_passo - (b.fim - b.ini);
                    let t = quadro(glifos, &quais, d, b.ini - sobra / 2.0, b.fim + sobra / 2.0);
                    Tarja { m: Matriz([1.0, 0.0, 0.0, 1.0 + 2.0 * FOLGA_NA_FOTO[1], 0.0, -FOLGA_NA_FOTO[1]]).depois(t.m) }
                } else if sobre_figura(b) {
                    // A foto pode ter as mesmas letras: nenhuma ponta delas fica de fora.
                    let antes = (((lugar - b.ini) / meio_passo - 1e-6).ceil() * meio_passo).max(0.0);
                    quadro(glifos, &quais, d, lugar - antes, lugar + n)
                } else {
                    quadro(glifos, &quais, d, lugar, lugar + n)
                });
            }
            n
        } else {
            let (lugares, comprido) = &arrumados[i];
            for (n, no_bloco) in b.letras.iter().zip(lugares) {
                let para = if parado { n.u } else { lugar + no_bloco };
                if !parado {
                    mudar(m, glifos, n, d, para);
                }
                pares.extend([(n.u, para), (n.u + n.largura, para + n.largura)]);
            }
            if parado { b.fim - b.ini } else { *comprido }
        };
        pares.extend([(b.ini, lugar), (b.fim, lugar + novo_comprido)]);
        if b.some {
            tapados.push((b.ini, b.fim));
        }
        lugar += novo_comprido;
        // Os espaços vêm logo depois, cada um atrás do outro.
        let mut dos_espacos = lugar;
        for n in &b.espacos {
            mudar(m, glifos, n, d, dos_espacos);
            dos_espacos += n.largura;
        }
        let Some(v) = vaos.get(i) else { continue };
        let sem_tarja = |v: &Vao| if parado { v.largura } else { v.natural + redondo(v.extra(), PASSO_DO_LUGAR * corpo) };
        lugar += if !e_espaco(v) {
            // O ajuste entre duas letras conta qual era a que sumiu.
            if v.junto_da_tarja { 0.0 } else { sem_tarja(v) }
        } else if esticada && igual(v) {
            v.natural + extra
        } else if esticada || v.junto_da_tarja {
            proprio(v)
        } else {
            sem_tarja(v)
        };
    }
    let v = |n: &NaLinha, f: fn(&Glifo) -> f64| de_traves(d, glifos[n.qual].m.ponto([0.0, f(&glifos[n.qual])]));
    let da_linha = |n: &&NaLinha| !n.acompanha && !glifos[n.qual].grande;
    let so_a_linha = coluna.iter().any(|n| da_linha(&n));
    let da_altura = || coluna.iter().filter(|n| !so_a_linha || da_linha(n));
    let (pe, alto) = (da_altura().map(|n| v(n, |g| g.pe)).fold(f64::INFINITY, f64::min), da_altura().map(|n| v(n, |g| g.alto)).fold(f64::NEG_INFINITY, f64::max));
    let grandes = coluna.iter().filter(|n| glifos[n.qual].grande).map(|n| Alto { u: (n.u, n.u + n.largura), v: (v(n, |g| g.pe), v(n, |g| g.alto)) });
    let altos = formula.juntos.iter().copied().chain(grandes).collect();
    pares.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    pares.dedup_by(|a, b| a.0 - b.0 < 1e-6);
    m.faixas.push(Faixa { d, pe, alto, pares, tapados, altos, tarjas: primeira_tarja..m.tarjas.len() });
}

/// As tarjas de um trecho numa página em que nada anda: uma por linha, de medida redonda, no lugar do dado. De cada letra,
/// o quadro dela e se a linha corre de baixo para cima ou de cima para baixo.
pub fn quadros_parados(letras: impl Iterator<Item = (Caixa, bool)>) -> Vec<Tarja> {
    let mut linhas: Vec<(Caixa, bool)> = Vec::new();
    for (c, em_pe) in letras {
        let mesma = |l: &Caixa| if em_pe { c.x1 < l.meio()[0] && c.x2 > l.meio()[0] } else { c.y1 < l.meio()[1] && c.y2 > l.meio()[1] };
        match linhas.last_mut() {
            Some((l, e)) if *e == em_pe && mesma(l) => *l = Caixa { x1: l.x1.min(c.x1), y1: l.y1.min(c.y1), x2: l.x2.max(c.x2), y2: l.y2.max(c.y2) },
            _ => linhas.push((c, em_pe)),
        }
    }
    linhas.into_iter().map(|(c, em_pe)| {
        let (comprida, alta) = if em_pe { (c.y2 - c.y1, c.x2 - c.x1) } else { (c.x2 - c.x1, c.y2 - c.y1) };
        let passo = (alta / 1.2 * PASSO / 2.0).max(1e-6);
        let ao_lado = (((comprida + 2.0 * FOLGA_NA_FOTO[0] * alta) / passo).ceil() * passo - comprida) / 2.0;
        let acima = FOLGA_NA_FOTO[1] * alta;
        let (x, y) = if em_pe { (acima, ao_lado) } else { (ao_lado, acima) };
        Tarja::reta(Caixa { x1: c.x1 - x, y1: c.y1 - y, x2: c.x2 + x, y2: c.y2 + y })
    }).collect()
}

fn em_blocos<'l>(coluna: &'l [NaLinha], juntos: &[Alto], glifos: &[Glifo], some: &[bool], com_tarja: &[usize]) -> Vec<Bloco<'l>> {
    let mut blocos: Vec<Bloco> = Vec::new();
    for n in coluna {
        let fim = n.u + n.largura;
        if glifos[n.qual].espaco && !some[n.qual] {
            // Os espaços antes da primeira palavra não separam nada.
            if let Some(b) = blocos.last_mut() {
                b.espacos.push(n);
            }
            continue;
        }
        // Em muitos PDFs os espaços não estão escritos: as palavras escolhidas de uma vez são um trecho só.
        let do_mesmo_trecho = |b: &Bloco| com_tarja[n.qual] != 0 && b.espacos.is_empty() && b.letras.iter().all(|l| com_tarja[l.qual] == com_tarja[n.qual]) && n.u < b.fim + OUTRA_COLUNA * n.corpo;
        let na_mesma_formula = |b: &Bloco| !b.some && juntos.iter().any(|a| a.u.0 < b.fim - 1e-6 && n.u < a.u.1 - 1e-6);
        match blocos.last_mut() {
            Some(b) if b.some == some[n.qual] && (do_mesmo_trecho(b) || na_mesma_formula(b) || (b.espacos.is_empty() && n.u < b.fim + 0.12 * n.corpo) || n.u < b.fim - 0.05 * n.corpo) => {
                b.fim = b.fim.max(fim);
                b.letras.append(&mut b.espacos);
                b.letras.push(n);
            }
            _ => blocos.push(Bloco { letras: vec![n], some: some[n.qual], ini: n.u, fim, espacos: Vec::new() }),
        }
    }
    blocos
}

/// Onde fica cada letra de um bloco, a partir do começo dele, e onde ele acaba. `aberta`: o que se acrescenta entre elas.
fn lugares_no_bloco(b: &Bloco, glifos: &[Glifo], aberta: f64) -> (Vec<f64>, f64) {
    let mut postas: Vec<(&NaLinha, f64)> = Vec::new();
    // A letra escrita duas vezes, uma por cima da outra, conta como uma.
    let (mut antes, mut anterior) = (0, None::<f64>);
    let (mut lugares, mut comprido) = (Vec::new(), 0.0f64);
    for n in &b.letras {
        let passo = PASSO_DO_LUGAR * n.corpo;
        let da_anterior = postas.iter().rev().find(|(o, _)| o.qual + 1 == n.qual && !glifos[n.qual].novo);
        let lugar = da_anterior.map_or_else(|| redondo(n.u - b.ini, passo), |(o, lugar)| lugar + o.largura + redondo(n.u - o.u - o.largura, passo));
        if anterior.is_none_or(|u| n.u - u > 0.1 * n.corpo) {
            antes += usize::from(anterior.is_some());
            anterior = Some(n.u);
        }
        postas.push((n, lugar));
        lugares.push(lugar + antes as f64 * aberta);
        comprido = comprido.max(lugar + antes as f64 * aberta + n.largura);
    }
    (lugares, comprido)
}

fn mudar(m: &mut Mudancas, glifos: &[Glifo], n: &NaLinha, d: Ponto, u: f64) {
    let v = redondo(de_traves(d, glifos[n.qual].origem()), PASSO_DO_LUGAR * n.corpo);
    m.destinos[n.qual] = Destino::Vai { para: [d[0] * u - d[1] * v, d[1] * u + d[0] * v], comeca: false };
}

/// O espaço que o PDF põe entre as letras de uma mesma palavra, em tamanhos da letra: o mais comum entre elas.
fn entre_letras(blocos: &[Bloco], glifos: &[Glifo], d: Ponto) -> f64 {
    let mut todos: Vec<f64> = Vec::new();
    for b in blocos.iter().filter(|b| !b.some) {
        for n in &b.letras {
            // A letra seguinte no desenho, se estiver na mesma palavra.
            let Some(g) = glifos.get(n.qual + 1).filter(|g| !g.novo) else { continue };
            let u = ao_longo(d, g.origem());
            if u > n.u && u < b.fim {
                todos.push((u - n.u - n.largura) / n.corpo);
            }
        }
    }
    todos.sort_by(f64::total_cmp);
    todos.get(todos.len() / 2).copied().unwrap_or(0.0)
}

/// Onde outra linha começa (ou acaba, se `fim`), quando é no mesmo lugar: é a margem, e não conta nada do que há nesta. O
/// começo de uma linha centrada ou alinhada à direita, sim.
fn margem_de_outras(b: &Bloco, glifos: &[Glifo], d: Ponto, fim: bool) -> Option<f64> {
    /// Uma linha desta largura, em tamanhos da letra, basta. Das mais curtas são precisas duas: o pedaço de uma fração
    /// pode acabar ali por acaso.
    const COMPRIDA: f64 = 8.0;
    let primeira = b.letras.first()?;
    let v = de_traves(d, glifos[primeira.qual].apoio());
    let largura = |g: &Glifo| g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0]));
    let mut curta = None;
    glifos.iter().enumerate().find_map(|(i, g)| {
        let na_ponta = if fim { glifos.get(i + 1).is_none_or(|g| g.novo) || glifos[i + 1].espaco } else { g.novo };
        let u = ao_longo(d, g.origem()) + if fim { largura(g) } else { 0.0 };
        let v_dela = de_traves(d, g.apoio());
        if !(na_ponta && (u - if fim { b.fim } else { b.ini }).abs() < 0.02 * primeira.corpo && (v_dela - v).abs() > 0.5 * primeira.corpo && ao_longo(regua(g).0, d) > 0.999) {
            return None;
        }
        // Só a ponta de uma linha inteira: numa fórmula, quase toda letra tem o seu lugar dito de novo.
        let mut linha: Vec<(f64, f64)> = glifos.iter().filter(|o| !o.espaco && mesma_linha(g, o)).map(|o| (ao_longo(d, o.origem()), ao_longo(d, o.origem()) + largura(o))).collect();
        linha.sort_by(|a, b| a.0.total_cmp(&b.0));
        let vao = OUTRA_COLUNA * regua(g).1;
        let folga = 0.02 * primeira.corpo;
        let (mut de, mut ate) = (u, u);
        if fim {
            if linha.iter().any(|(ini, fim)| *ini < u + vao && *fim > u + folga) {
                return None;
            }
            linha.iter().rev().filter(|l| l.0 < u).for_each(|(ini, fim)| if *fim > de - vao { de = de.min(*ini) });
        } else {
            if linha.iter().any(|(ini, fim)| *fim > u - vao && *ini < u - folga) {
                return None;
            }
            linha.iter().filter(|l| l.1 > u).for_each(|(ini, fim)| if *ini < ate + vao { ate = ate.max(*fim) });
        }
        if ate - de >= COMPRIDA * primeira.corpo {
            return Some(u);
        }
        curta.replace(v_dela).filter(|outra: &f64| (outra - v_dela).abs() > 0.5 * primeira.corpo).map(|_| u)
    })
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Uma linha de texto em que cada letra anda meio tamanho e os espaços, um quarto (mais o que se acrescentar).
    fn linha(texto: &str, x: f64, y: f64, extra: f64) -> Vec<Glifo> {
        let mut u = x;
        let mut g: Vec<Glifo> = Vec::new();
        for (i, c) in texto.chars().enumerate() {
            let avanco = if c == ' ' { 0.25 } else if c == 'i' { 0.2 } else { 0.5 };
            g.push(Glifo { m: Matriz([10.0, 0.0, 0.0, 10.0, u, y]), avanco, alto: 0.95, pe: -0.25, altura: 1.2, desce: 0.0, grande: false, tinta: None, espaco: c == ' ', novo: i == 0, invisivel: false, fora: false, letra: (1, 0), codigo: c as u32 });
            u += avanco * 10.0 + if c == ' ' { extra } else { 0.0 };
        }
        g
    }

    fn lugares(g: &[Glifo], m: &Mudancas) -> Vec<Option<f64>> {
        m.destinos.iter().zip(g).map(|(d, g)| match d {
            Destino::Fica => Some(g.origem()[0]),
            Destino::Some => None,
            Destino::Vai { para, .. } => Some((para[0] * 1000.0).round() / 1000.0),
        }).collect()
    }

    #[test]
    fn a_tarja_tem_largura_redonda_e_o_resto_encosta_nela() {
        // "Rita" e "Lia" têm larguras diferentes, e a mesma tarja: não dá para saber qual era.
        let mut finais = Vec::new();
        for nome in ["Rita", "Lisa"] {
            let mut g = linha("outra linha", 50.0, 80.0, 0.0);
            let antes = g.len();
            g.extend(linha(&format!("Sou {nome} hoje"), 50.0, 100.0, 0.0));
            let m = planejar(&g, &[Pedido::Letras((antes + 4..antes + 8).collect())], &[]);
            let l = lugares(&g, &m);
            assert_eq!(l[antes], Some(50.0));
            assert!(l[antes + 4..antes + 8].iter().all(Option::is_none));
            assert_eq!(m.tarjas.len(), 1);
            let c = m.tarjas[0].caixa();
            assert_eq!(((c.x2 - c.x1) / 5.0).fract(), 0.0);
            finais.push((l[antes + 8..].to_vec(), c));
        }
        assert_eq!(finais[0], finais[1]);
    }

    #[test]
    fn numa_linha_esticada_os_espacos_ficam_redondos() {
        let mut g = linha("outra linha", 50.0, 80.0, 0.0);
        let antes = g.len();
        g.extend(linha("um dois tres quatro cinco seis", 50.0, 100.0, 1.2345));
        let m = planejar(&g, &[Pedido::Letras((antes + 8..antes + 12).collect())], &[]);
        let l = lugares(&g, &m);
        // De "um" a "dois": a largura de "um", mais um espaço que é múltiplo de meio ponto.
        assert_eq!(l[antes + 3].unwrap() - 60.0, 3.5);
        // Ninguém foi parar longe de onde estava.
        for (de, para) in g[antes..].iter().zip(&l[antes..]) {
            assert!(para.is_none_or(|p| (p - de.origem()[0]).abs() <= 2.6), "{:?} {para:?}", de.origem());
        }
    }

    /// "Rita" e "Lisa" numa linha que vai de margem a margem: os espaços não contam qual era.
    #[test]
    fn a_linha_de_margem_a_margem_continua_assim() {
        let mut finais = Vec::new();
        for nome in ["Rita", "Lisa"] {
            let texto = format!("um dois {nome} quatro cinco seis");
            let cheia = |t: &str| t.chars().map(|c| if c == ' ' { 2.5 } else if c == 'i' { 2.0 } else { 5.0 }).sum::<f64>();
            let mut g = linha("a outra linha que vai ate o fim", 50.0, 80.0, (150.0 - cheia("a outra linha que vai ate o fim")) / 7.0);
            let antes = g.len();
            g.extend(linha(&texto, 50.0, 100.0, (150.0 - cheia(&texto)) / 5.0));
            let m = planejar(&g, &[Pedido::Letras((antes + 8..antes + 12).collect())], &[]);
            let l = lugares(&g, &m);
            assert!((l.last().unwrap().unwrap() - 195.0).abs() < 1e-6);
            finais.push(l[antes..].iter().map(|u| u.map(|u| (u * 1000.0).round())).collect::<Vec<_>>());
        }
        assert_eq!(finais[0], finais[1]);
    }

    /// Uma ficha: os vãos são de tamanhos diferentes, e ninguém pode sair do lugar por isso.
    #[test]
    fn vaos_diferentes_continuam_diferentes() {
        let mut g = linha("Nome", 50.0, 100.0, 0.0);
        g.extend(linha("Rita", 80.0, 100.0, 0.0));
        g.extend(linha("Rua", 105.0, 100.0, 0.0));
        g.extend(linha("Azul", 135.0, 100.0, 0.0));
        let m = planejar(&g, &[Pedido::Letras((4..8).collect())], &[]);
        for (de, para) in g.iter().zip(lugares(&g, &m)) {
            assert!(para.is_none_or(|p| (p - de.origem()[0]).abs() <= 5.1), "{:?} {para:?}", de.origem());
        }
    }

    #[test]
    fn o_risco_embaixo_da_palavra_anda_com_ela() {
        let mut g = linha("outra linha", 50.0, 80.0, 0.0);
        let antes = g.len();
        g.extend(linha("Sou Rita hoje", 50.0, 100.0, 0.0));
        let m = planejar(&g, &[Pedido::Letras((antes + 4..antes + 8).collect())], &[]);
        let hoje = lugares(&g, &m)[antes + 9].unwrap();
        let era = g[antes + 9].origem()[0];
        assert_ne!(hoje, era);
        let f = &m.faixas[0];
        assert!(f.tem(&[[era, 98.5], [era + 20.0, 98.5]], 0.1) && !f.tem(&[[era, 80.0]], 0.1) && !f.tem(&[[0.0, 98.5], [300.0, 98.5]], 0.1));
        assert!((f.levar([era, 98.5])[0] - hoje).abs() < 1e-3);
        assert!((f.levar([50.0, 98.5])[0] - 50.0).abs() < 1e-9);
    }

    #[test]
    fn uma_linha_centrada_nao_conta_a_sua_largura_pelo_comeco() {
        let g = linha("Rita da Horta", 101.234, 100.0, 0.0);
        let m = planejar(&g, &[Pedido::Letras((8..13).collect())], &[]);
        assert_eq!(lugares(&g, &m)[0], Some(100.0));
    }

    #[test]
    fn some_tambem_a_copia_escondida_e_a_outra_coluna_nao_se_mexe() {
        let mut g = linha("Rita ali", 50.0, 100.0, 0.0);
        let quantas = g.len();
        g.extend(linha("Rita ali", 50.3, 100.2, 0.0));
        g.extend(linha("coluna", 200.0, 100.0, 0.0));
        let m = planejar(&g, &[Pedido::Letras((0..4).collect())], &[]);
        assert_eq!(m.destinos.iter().filter(|d| **d == Destino::Some).count(), 8);
        assert!(m.destinos[..4].iter().chain(&m.destinos[quantas..quantas + 4]).all(|d| *d == Destino::Some));
        assert!(m.destinos[quantas * 2..].iter().all(|d| *d == Destino::Fica));
    }

    /// Duas linhas pequenas ao lado de uma grande, cada uma com a sua.
    #[test]
    fn linhas_pequenas_ao_lado_de_uma_grande_nao_se_misturam() {
        let mut g = linha("Vale 4", 50.0, 100.0, 0.0);
        for n in &mut g {
            n.m.0[0] = 16.0;
            n.m.0[3] = 16.0;
        }
        g.extend(linha("de cima", 120.0, 104.0, 0.0));
        g.extend(linha("Rita embaixo", 120.0, 96.0, 0.0));
        let m = planejar(&g, &[Pedido::Letras(vec![5]), Pedido::Letras((13..17).collect())], &[]);
        assert!(m.destinos[6..13].iter().all(|d| *d == Destino::Fica));
        assert_eq!(m.tarjas.len(), 2);
    }

    /// A mesma letra, menor ou maior, e em outro lugar.
    fn posta(texto: &str, x: f64, y: f64, corpo: f64) -> Vec<Glifo> {
        let mut g = linha(texto, 0.0, 0.0, 0.0);
        for n in &mut g {
            n.m = Matriz([corpo, 0.0, 0.0, corpo, x + n.m.0[4] * corpo / 10.0, y]);
            n.novo = true;
        }
        g
    }

    /// Um sinal alto, com o meio dele na altura do sinal de mais.
    fn alto(x: f64, y: f64) -> Glifo {
        Glifo { alto: 1.75, pe: -1.25, grande: true, ..posta("(", x, y, 10.0).remove(0) }
    }

    /// "Para Rita vale 7/2 e só", com a fração escrita como o LaTeX faz: as metades antes ou depois, cada uma no seu lugar.
    fn com_fracao(nome: &str, sobra: f64) -> (Vec<Glifo>, usize) {
        let mut g = linha("outra linha comprida", 50.0, 60.0, 0.0);
        let antes = g.len();
        g.extend(linha(&format!("Para {nome} vale"), 50.0, 100.0, 0.0));
        let fim = g.last().unwrap().origem()[0] + 5.0 + sobra;
        g.extend(posta("72", fim + 3.0, 106.8, 10.0));
        g.extend(posta("2", fim + 5.5, 93.1, 10.0));
        g.extend(posta("e", fim + 16.0 - sobra * 0.7, 100.0, 10.0));
        (g, antes)
    }

    #[test]
    fn a_fracao_anda_com_a_linha() {
        let mut finais = Vec::new();
        // O que cada programa arredonda também não conta nada.
        for (nome, sobra) in [("Rita", 0.0), ("Rita", 0.0011), ("Lisa", -0.0008)] {
            let (g, antes) = com_fracao(nome, sobra);
            let m = planejar(&g, &[Pedido::Letras((antes + 5..antes + 9).collect())], &[]);
            let l = lugares(&g, &m);
            let [cima, _, baixo, depois] = [4, 3, 2, 1].map(|n| l[g.len() - n].unwrap());
            assert!((baixo - cima - 2.5).abs() < 1e-6 && depois > baixo + 7.0, "{l:?}");
            assert!(!m.duvida);
            // O risco dela também vai.
            let risco = g[g.len() - 4].origem()[0];
            assert!(m.faixas[0].tem(&[[risco, 102.7], [risco + 10.0, 102.7]], 0.2));
            finais.push(l[antes..].to_vec());
        }
        assert!(finais.iter().all(|f| *f == finais[0]), "{finais:?}");
    }

    #[test]
    fn o_fim_de_outra_linha_nao_e_uma_metade_de_fracao() {
        let (mut g, antes) = com_fracao("Rita", 0.0);
        // Acaba bem em cima da fração, quase encostado nela.
        let outra = linha("esta linha acaba ali", 21.0, 121.0, 0.0);
        let ultima = g[g.len() - 4].origem()[0] - outra.last().unwrap().origem()[0];
        let de = g.len();
        g.extend(linha("esta linha acaba ali", 21.0 + ultima, 121.0, 0.0));
        let m = planejar(&g, &[Pedido::Letras((antes + 5..antes + 9).collect())], &[]);
        assert!(m.destinos[de..].iter().all(|d| *d == Destino::Fica) && !m.duvida);
    }

    /// Dentro de uma chave, ou antes de uma matriz de três linhas, o lugar das outras linhas diz a largura do dado.
    #[test]
    fn a_linha_que_um_sinal_alto_abraca_com_outras_deixa_duvida() {
        let mut g = vec![alto(80.0, 100.0)];
        g.extend(posta("Rita", 86.0, 107.0, 10.0));
        g.extend(posta("ninguem", 86.0, 93.0, 10.0));
        assert!(planejar(&g, &[Pedido::Letras((1..5).collect())], &[]).duvida);
        let mut g = posta("Rita", 50.0, 100.0, 10.0);
        g.extend([alto(73.0, 100.0), alto(100.0, 100.0)]);
        for (i, y) in [112.0, 100.0, 88.0].into_iter().enumerate() {
            g.extend(posta(&i.to_string(), 85.0, y, 10.0));
        }
        assert!(planejar(&g, &[Pedido::Letras((0..4).collect())], &[]).duvida);
        // A de duas linhas anda inteira.
        g.remove(7);
        let m = planejar(&g, &[Pedido::Letras((0..4).collect())], &[]);
        assert!(!m.duvida && m.destinos[4..].iter().all(|d| matches!(d, Destino::Vai { .. })), "{:?}", m.destinos);
    }

    #[test]
    fn as_palavras_cobertas_juntas_sao_uma_tarja_so() {
        // No LaTeX os espaços não estão escritos.
        let mut g = linha("Sou", 50.0, 100.0, 0.0);
        g.extend(linha("Rita", 68.0, 100.0, 0.0));
        g.extend(linha("Horta", 88.0, 100.0, 0.0));
        g.extend(linha("hoje", 117.0, 100.0, 0.0));
        assert_eq!(planejar(&g, &[Pedido::Letras((3..12).collect())], &[]).tarjas.len(), 1);
        assert_eq!(planejar(&g, &[Pedido::Letras((3..7).collect()), Pedido::Letras((7..12).collect())], &[]).tarjas.len(), 2);
    }

    /// Numa página com fórmulas quase tudo tem o seu lugar dito de novo, e uma letra acaba embaixo de outra por acaso.
    #[test]
    fn o_comeco_igual_ao_de_um_pedaco_solto_nao_e_a_margem() {
        let mut g = linha("Rita da Horta", 101.234, 100.0, 0.0);
        g.extend(posta("x", 101.234, 130.0, 10.0));
        let m = planejar(&g, &[Pedido::Letras((8..13).collect())], &[]);
        assert_eq!(lugares(&g, &m)[0], Some(100.0));
    }

    #[test]
    fn onde_nada_anda_a_tarja_tambem_e_redonda() {
        // Duas letras estreitas são uma linha deitada, mesmo mais altas que compridas.
        let letras = [(50.0, 53.0), (53.0, 56.0)].map(|(x1, x2)| Caixa { x1, y1: 100.0, x2, y2: 112.0 });
        let deitada = quadros_parados(letras.iter().map(|c| (*c, false)));
        assert_eq!(deitada.len(), 1);
        let c = deitada[0].caixa();
        assert!((c.x2 - c.x1 - 10.0).abs() < 1e-6 && (c.meio()[0] - 53.0).abs() < 1e-6 && c.y1 < 98.5 && c.y2 > 113.5, "{c:?}");
        assert_eq!(quadros_parados(letras.iter().map(|c| (*c, true))).len(), 2);
    }

    #[test]
    fn uma_area_leva_as_letras_que_toca() {
        let g = linha("abcdef", 50.0, 100.0, 0.0);
        let area = Caixa { x1: 57.0, y1: 95.0, x2: 66.0, y2: 115.0 };
        let m = planejar(&g, &[Pedido::Area(area)], &[]);
        assert_eq!(m.destinos.iter().map(|d| *d == Destino::Some).collect::<Vec<_>>(), [false, true, true, true, false, false]);
        assert_eq!(m.tarjas, [Tarja::reta(area)]);
    }
}
