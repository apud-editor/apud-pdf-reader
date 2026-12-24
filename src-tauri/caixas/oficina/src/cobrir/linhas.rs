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
    /// As tarjas dela, na lista das da página.
    pub tarjas: std::ops::Range<usize>,
}

impl Faixa {
    /// Todos os pontos estão na linha, com esta folga.
    pub fn tem(&self, pontos: &[Ponto], folga: f64) -> bool {
        let (Some(primeiro), Some(ultimo)) = (self.pares.first(), self.pares.last()) else { return false };
        let folga = folga * (self.alto - self.pe);
        pontos.iter().all(|p| {
            let (u, v) = (ao_longo(self.d, *p), de_traves(self.d, *p));
            (primeiro.0 - folga..=ultimo.0 + folga).contains(&u) && (self.pe - folga..=self.alto + folga).contains(&v)
        })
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
        [p[0] + self.d[0] * (novo - u), p[1] + self.d[1] * (novo - u)]
    }

    pub fn parada(&self) -> bool {
        self.pares.iter().all(|(a, b)| (a - b).abs() < 1e-4)
    }

    /// Onde a linha esteve e está, com uma folga.
    pub fn caixa(&self) -> Caixa {
        let us = self.pares.iter().flat_map(|(a, b)| [*a, *b]);
        let (u1, u2) = us.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), u| (a.min(u), b.max(u)));
        let d = self.d;
        let ponto = |u: f64, v: f64| [d[0] * u - d[1] * v, d[1] * u + d[0] * v];
        let folga = 0.15 * (self.alto - self.pe);
        Caixa::de([ponto(u1, self.pe), ponto(u2, self.pe), ponto(u1, self.alto), ponto(u2, self.alto)]).expect("tem quatro cantos").folgada(folga)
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
}

/// A direção da linha e o tamanho da letra na página.
fn regua(g: &Glifo) -> (Ponto, f64) {
    let eixo = g.m.vetor([1.0, 0.0]);
    let t = tamanho(eixo).max(1e-9);
    // Uma letra desenhada à mão pode ter a sua régua própria; a altura diz o tamanho de verdade.
    let corpo = tamanho(g.m.vetor([0.0, 1.0])) * (g.alto - g.pe) / 1.2;
    ([eixo[0] / t, eixo[1] / t], corpo.max(1e-6))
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
    let maior = quais.iter().map(|&i| &glifos[i]).max_by(|a, b| regua(a).1.total_cmp(&regua(b).1))?;
    let (d, _) = regua(maior);
    let largura = |g: &Glifo| g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0]));
    let (mut u1, mut u2) = (f64::INFINITY, f64::NEG_INFINITY);
    for g in quais.iter().map(|&i| &glifos[i]) {
        let u = ao_longo(d, g.origem());
        (u1, u2) = (u1.min(u), u2.max(u + largura(g)));
    }
    Some(quadro(maior, d, u1, u2))
}

/// Na linha da letra `g`, do lugar `u1` ao `u2`.
fn quadro(g: &Glifo, d: Ponto, u1: f64, u2: f64) -> Tarja {
    let alto = g.m.vetor([0.0, g.alto - g.pe]);
    let o = g.origem();
    let anda = u1 - ao_longo(d, o);
    let pe = g.m.vetor([0.0, g.pe]);
    let canto = [o[0] + d[0] * anda + pe[0], o[1] + d[1] * anda + pe[1]];
    Tarja { m: Matriz([d[0] * (u2 - u1).max(0.01), d[1] * (u2 - u1).max(0.01), alto[0], alto[1], canto[0], canto[1]]) }
}

fn mesma_linha(a: &Glifo, b: &Glifo) -> bool {
    let ((da, ta), (db, tb)) = (regua(a), regua(b));
    ao_longo(da, db) > 0.999 && de_traves(da, [a.origem()[0] - b.origem()[0], a.origem()[1] - b.origem()[1]]).abs() < 0.45 * ta.max(tb)
}

/// `figuras`: onde a página tem fotos.
pub fn planejar(glifos: &[Glifo], pedidos: &[Pedido], figuras: &[Caixa]) -> Mudancas {
    let mut some = vec![false; glifos.len()];
    let mut m = Mudancas::default();
    // De cada letra que some por ter sido escolhida (e não por uma área), a tarja se desenha pela linha.
    let mut com_tarja = vec![false; glifos.len()];
    for pedido in pedidos {
        match pedido {
            Pedido::Area(c) => {
                let t = Tarja::reta(*c);
                for (i, g) in glifos.iter().enumerate() {
                    if t.tem(meio(g)) || t.cobre(&g.quadro()) >= EMBAIXO {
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
                        (some[i], com_tarja[i]) = (true, true);
                    }
                    // A mesma palavra pode estar escrita duas vezes, uma em cima da outra, ou atrás de uma foto.
                    for (i, g) in glifos.iter().enumerate() {
                        if !some[i] && (t.tem(meio(g)) || t.cobre(&g.quadro()) >= 0.5) {
                            (some[i], com_tarja[i]) = (true, true);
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
        let (d, _) = regua(&glifos[i]);
        let mut linha: Vec<NaLinha> = Vec::new();
        for (k, g) in glifos.iter().enumerate() {
            if mesma_linha(&glifos[i], g) {
                let largura = g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0]));
                linha.push(NaLinha { qual: k, u: ao_longo(d, g.origem()), largura, corpo: regua(g).1 });
            }
        }
        linha.sort_by(|a, b| a.u.total_cmp(&b.u).then(a.qual.cmp(&b.qual)));
        let da_letra = |linha: &[NaLinha]| {
            let c = colunas(linha, glifos).into_iter().find(|c| linha[c.clone()].iter().any(|n| n.qual == i));
            c.expect("a letra está na sua linha")
        };
        let mut coluna = linha.drain(da_letra(&linha)).collect::<Vec<_>>();
        // Duas linhas pequenas ao lado de uma letra grande não são uma linha só.
        if empilhadas(&coluna, glifos) {
            coluna.retain(|n| bem_na_linha(&glifos[i], &glifos[n.qual]));
            let quais = da_letra(&coluna);
            coluna = coluna.drain(quais).collect();
        }
        for n in &coluna {
            vistas[n.qual] |= some[n.qual];
        }
        arrumar(&coluna, glifos, d, &some, &com_tarja, figuras, &mut m);
    }
    m
}

/// Mais exigente que [`mesma_linha`]: vale também para a menor das duas letras.
fn bem_na_linha(a: &Glifo, b: &Glifo) -> bool {
    let ((da, ta), (_, tb)) = (regua(a), regua(b));
    de_traves(da, [a.origem()[0] - b.origem()[0], a.origem()[1] - b.origem()[1]]).abs() < 0.45 * ta.min(tb)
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

fn colunas(linha: &[NaLinha], glifos: &[Glifo]) -> Vec<std::ops::Range<usize>> {
    let (mut cortes, mut fim) = (vec![0], f64::NEG_INFINITY);
    for (i, n) in linha.iter().enumerate() {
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

fn arrumar(coluna: &[NaLinha], glifos: &[Glifo], d: Ponto, some: &[bool], com_tarja: &[bool], figuras: &[Caixa], m: &mut Mudancas) {
    let blocos = em_blocos(coluna, glifos, some);
    let (Some(primeiro), Some(ultimo)) = (blocos.first(), blocos.last()) else { return };
    let primeira_tarja = m.tarjas.len();
    let corpo = coluna.iter().filter(|n| some[n.qual]).map(|n| n.corpo).fold(0.0, f64::max);
    let passo = PASSO * corpo;
    let redondo = |n: f64, passo: f64| (n / passo).round() * passo;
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
    let iguais = vaos.iter().filter(|v| e_espaco(v)).all(|v| (v.extra() - comum).abs() < 0.12 * corpo);
    let esticada = extras.iter().any(|e| e.abs() > 0.015 * corpo);
    // E a cada letra.
    let entre_letras = entre_letras(&blocos, glifos, d);
    let aberta = if entre_letras.abs() > 0.002 { (redondo(entre_letras, PASSO_DAS_LETRAS) - entre_letras) * corpo } else { 0.0 };

    let inicio = if margem_de_outras(primeiro, glifos, d, false) { primeiro.ini } else { redondo(primeiro.ini, passo) };
    let sobre_figura = |b: &Bloco| {
        let quais: Vec<usize> = b.letras.iter().map(|n| n.qual).collect();
        quadro_de(glifos, &quais).is_some_and(|q| figuras.iter().any(|f| f.toca(&q.caixa())))
    };
    let pela_area = |b: &Bloco| !b.letras.iter().any(|n| com_tarja[n.qual]);
    let para_cima = |b: &Bloco| pela_area(b) || sobre_figura(b);
    let vezes = |b: &Bloco, certo: f64| (if para_cima(b) { (certo / passo - 1e-6).ceil() } else { (certo / passo).round() }).max(1.0) * passo;
    let das_letras = |b: &Bloco| b.fim - b.ini + (distintas(b).max(1) - 1) as f64 * aberta;

    let mut extra = if esticada && iguais { redondo(comum, PASSO_DO_ESPACO * corpo) } else { 0.0 };
    // Uma linha que vai de margem a margem continua assim: os espaços se fazem de novo com o que se vê e com a largura
    // redonda da tarja, e não contam mais nada.
    let espacos = vaos.iter().filter(|v| e_espaco(v)).count();
    let mut na_margem = false;
    if esticada && iguais && espacos > 0 && !ultimo.some && margem_de_outras(ultimo, glifos, d, true) {
        let ocupado: f64 = blocos.iter().map(|b| if b.some { vezes(b, b.fim - b.ini) } else { das_letras(b) }).sum();
        let naturais: f64 = vaos.iter().filter(|v| e_espaco(v)).map(|v| v.natural).sum();
        let cabe = (ultimo.fim - inicio - ocupado - naturais) / espacos as f64;
        if (cabe - comum).abs() < 0.2 * corpo && blocos.iter().all(|b| !b.some || !para_cima(b)) {
            (extra, na_margem) = (cabe, true);
        }
    }

    let mut lugar = inicio;
    let mut pares: Vec<(f64, f64)> = Vec::new();
    let mut tapados: Vec<(f64, f64)> = Vec::new();
    for (i, b) in blocos.iter().enumerate() {
        let novo_comprido = if b.some {
            // O erro que já havia entra na conta: o que vem depois fica o mais perto possível de onde estava.
            let certo = b.fim - b.ini + if na_margem { 0.0 } else { b.ini - lugar };
            let n = if i + 1 == blocos.len() { ((b.fim - b.ini) / passo - 1e-6).ceil().max(1.0) * passo } else { vezes(b, certo) };
            if !pela_area(b) {
                let maior = b.letras.iter().map(|n| &glifos[n.qual]).max_by(|x, y| regua(x).1.total_cmp(&regua(y).1)).expect("um bloco tem letras");
                let meio_passo = passo / 2.0;
                m.tarjas.push(if b.letras.iter().all(|n| glifos[n.qual].invisivel) {
                    // Atrás de uma foto o que se vê não anda: a tarja fica no lugar do dado, com uma folga.
                    let folga = FOLGA_NA_FOTO[0] * corpo;
                    let sobra = ((b.fim - b.ini + 2.0 * folga) / meio_passo).ceil() * meio_passo - (b.fim - b.ini);
                    let t = quadro(maior, d, b.ini - sobra / 2.0, b.fim + sobra / 2.0);
                    Tarja { m: Matriz([1.0, 0.0, 0.0, 1.0 + 2.0 * FOLGA_NA_FOTO[1], 0.0, -FOLGA_NA_FOTO[1]]).depois(t.m) }
                } else if sobre_figura(b) {
                    // A foto pode ter as mesmas letras: nenhuma ponta delas fica de fora.
                    let antes = (((lugar - b.ini) / meio_passo - 1e-6).ceil() * meio_passo).max(0.0);
                    quadro(maior, d, lugar - antes, lugar + n)
                } else {
                    quadro(maior, d, lugar, lugar + n)
                });
            }
            n
        } else {
            let (mut antes, mut anterior) = (0, None::<f64>);
            for n in &b.letras {
                if anterior.is_some_and(|u| n.u - u > 0.1 * n.corpo) {
                    antes += 1;
                }
                if anterior.is_none_or(|u| n.u - u > 0.1 * n.corpo) {
                    anterior = Some(n.u);
                }
                let para = lugar + (n.u - b.ini) + antes as f64 * aberta;
                mudar(m, glifos, n, d, para);
                pares.extend([(n.u, para), (n.u + n.largura, para + n.largura)]);
            }
            das_letras(b)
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
        lugar += if !e_espaco(v) {
            // O ajuste entre duas letras conta qual era a que sumiu.
            if v.junto_da_tarja { 0.0 } else { v.largura }
        } else if esticada && iguais {
            v.natural + extra
        } else if esticada || v.junto_da_tarja {
            v.natural + redondo(v.extra(), PASSO_DO_ESPACO * corpo)
        } else {
            v.largura
        };
    }
    let alturas = |f: fn(&Glifo) -> f64| coluna.iter().map(move |n| &glifos[n.qual]).map(move |g| de_traves(d, g.m.ponto([0.0, f(g)])));
    pares.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    pares.dedup_by(|a, b| a.0 - b.0 < 1e-6);
    m.faixas.push(Faixa { d, pe: alturas(|g| g.pe).fold(f64::INFINITY, f64::min), alto: alturas(|g| g.alto).fold(f64::NEG_INFINITY, f64::max), pares, tapados, tarjas: primeira_tarja..m.tarjas.len() });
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

fn em_blocos<'l>(coluna: &'l [NaLinha], glifos: &[Glifo], some: &[bool]) -> Vec<Bloco<'l>> {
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
        match blocos.last_mut() {
            Some(b) if b.some == some[n.qual] && ((b.espacos.is_empty() && n.u < b.fim + 0.12 * n.corpo) || n.u < b.fim - 0.05 * n.corpo) => {
                b.fim = b.fim.max(fim);
                b.letras.push(n);
            }
            _ => blocos.push(Bloco { letras: vec![n], some: some[n.qual], ini: n.u, fim, espacos: Vec::new() }),
        }
    }
    blocos
}

/// Quantas letras o bloco tem, sem contar duas vezes a que está escrita por cima de si mesma.
fn distintas(b: &Bloco) -> usize {
    let (mut quantas, mut anterior) = (0, None::<f64>);
    for n in &b.letras {
        if anterior.is_none_or(|u| n.u - u > 0.1 * n.corpo) {
            (quantas, anterior) = (quantas + 1, Some(n.u));
        }
    }
    quantas
}

fn mudar(m: &mut Mudancas, glifos: &[Glifo], n: &NaLinha, d: Ponto, para: f64) {
    let anda = para - n.u;
    let de = glifos[n.qual].origem();
    if anda.abs() > 1e-4 {
        m.destinos[n.qual] = Destino::Vai { para: [de[0] + d[0] * anda, de[1] + d[1] * anda], comeca: false };
    }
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

/// Outra linha começa (ou acaba, se `fim`) no mesmo lugar: é a margem, e não conta nada do que há nesta. O começo de uma
/// linha centrada ou alinhada à direita, sim.
fn margem_de_outras(b: &Bloco, glifos: &[Glifo], d: Ponto, fim: bool) -> bool {
    let Some(primeira) = b.letras.first() else { return false };
    let v = de_traves(d, glifos[primeira.qual].origem());
    glifos.iter().enumerate().any(|(i, g)| {
        let na_ponta = if fim { glifos.get(i + 1).is_none_or(|g| g.novo) || glifos[i + 1].espaco } else { g.novo };
        na_ponta && {
            let u = ao_longo(d, g.origem()) + if fim { g.avanco.max(0.0) * tamanho(g.m.vetor([1.0, 0.0])) } else { 0.0 };
            (u - if fim { b.fim } else { b.ini }).abs() < 0.02 * primeira.corpo && (de_traves(d, g.origem()) - v).abs() > 0.5 * primeira.corpo && ao_longo(regua(g).0, d) > 0.999
        }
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
            g.push(Glifo { m: Matriz([10.0, 0.0, 0.0, 10.0, u, y]), avanco, alto: 0.95, pe: -0.25, espaco: c == ' ', novo: i == 0, invisivel: false, fora: false, letra: (1, 0), codigo: c as u32 });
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
