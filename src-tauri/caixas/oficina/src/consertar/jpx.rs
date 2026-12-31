//! Conferir um JPEG 2000. Ele não traz conta que prove o conteúdo, mas diz de que tamanho é cada pedaço: a figura se divide
//! em ladrilhos, cada ladrilho em pacotes, e cada pacote traz um pouco de cada bloco. Lê-se tudo isso como quem vai desenhar,
//! só que sem desenhar: um byte trocado faz a leitura se perder, e ela não acaba onde devia.

mod bloco;

use bloco::{Bloco, Faixa};
use std::collections::BTreeMap;
use std::ops::Range;

const PERTO: usize = 2048;
/// Um pedaço liso da figura pode virar zeros: só um buraco grande prova alguma coisa.
const BURACO: usize = 512;

/// O que ainda se pode gastar com uma figura.
struct Folga {
    /// Um cabeçalho malfeito de propósito pode dizer que há mais blocos do que cabe na memória.
    blocos: usize,
    /// Pontos vezes passagens. Acima disso, conferem-se os pacotes, e não o que há nos blocos.
    pontos: usize,
}

enum Nao {
    Estragado,
    /// Um jeito de guardar que quase ninguém usa, e que aqui não se lê.
    NaoSei,
}

type Certo<T> = Result<T, Nao>;

pub fn inteiro(b: &[u8]) -> bool {
    let Some(b) = codigo(b) else { return false };
    match ler(b) {
        Ok(()) => true,
        Err(Nao::Estragado) => false,
        Err(Nao::NaoSei) => pedacos(b).is_some() && memchr::memmem::find(b, &[0; BURACO]).is_none(),
    }
}

fn dois(b: &[u8], i: usize) -> Option<usize> {
    Some(usize::from(u16::from_be_bytes(b.get(i..i.checked_add(2)?)?.try_into().ok()?)))
}

fn quatro(b: &[u8], i: usize) -> Option<usize> {
    Some(u32::from_be_bytes(b.get(i..i.checked_add(4)?)?.try_into().ok()?) as usize)
}

/// A imagem sozinha, ou dentro de uma caixa que vem depois das outras.
fn codigo(b: &[u8]) -> Option<&[u8]> {
    if b.starts_with(&[0xff, 0x4f]) {
        return Some(b);
    }
    let mut i = 0;
    loop {
        let (tamanho, tipo) = (quatro(b, i)?, b.get(i + 4..i + 8)?);
        let (cabeca, tamanho) = match tamanho {
            0 => (8, b.len() - i),
            1 => (16, quatro(b, i + 12)?),
            n => (8, n),
        };
        if tipo == b"jp2c" {
            return b.get(i + cabeca..);
        }
        i = i.checked_add(tamanho.max(8))?;
    }
}

/// Um retângulo: de um canto até antes do outro.
#[derive(Debug, Clone, Copy, Default)]
struct Area {
    x: [usize; 2],
    y: [usize; 2],
}

impl Area {
    fn vazia(&self) -> bool {
        self.x[0] >= self.x[1] || self.y[0] >= self.y[1]
    }

    /// Cada lado dividido, para cima.
    fn dividida(&self, x: usize, y: usize) -> Self {
        Self { x: self.x.map(|v| v.div_ceil(x)), y: self.y.map(|v| v.div_ceil(y)) }
    }

    fn cruza(&self, x: [usize; 2], y: [usize; 2]) -> Self {
        Self { x: [self.x[0].max(x[0]), self.x[1].min(x[1])], y: [self.y[0].max(y[0]), self.y[1].min(y[1])] }
    }
}

/// Como se guardou uma das cores da figura.
#[derive(Debug, Clone, Default)]
struct Cor {
    passo: [usize; 2],
    niveis: usize,
    /// O lado dos blocos, em potências de dois.
    lado: [u32; 2],
    estilo: u8,
    /// O lado dos canteiros, em potências de dois, em cada nível.
    canteiros: Vec<[u32; 2]>,
    /// Bits a mais que não se usam, e quantos bits tem cada faixa.
    guarda: u32,
    bits: Vec<u32>,
    /// Há um número só, e os das outras faixas saem dele.
    derivados: bool,
    subida: u32,
    /// Já se disse só para ela, e não vale o que se diz para todas.
    sua: [bool; 2],
}

#[derive(Debug, Clone, Default)]
struct Jeito {
    cores: Vec<Cor>,
    ordem: u8,
    camadas: usize,
    /// Há uma marca antes de cada pacote, ou depois da cabeça dele.
    marcas: [bool; 2],
}

fn ler(b: &[u8]) -> Certo<()> {
    let nada = || Nao::Estragado;
    if dois(b, 2).ok_or_else(nada)? != 0xff51 {
        return Err(Nao::Estragado);
    }
    let em = |i: usize| quatro(b, 8 + i * 4).ok_or_else(nada);
    let figura = Area { x: [em(2)?, em(0)?], y: [em(3)?, em(1)?] };
    let (ladrilho, canto) = ([em(4)?, em(5)?], [em(6)?, em(7)?]);
    let quantas = dois(b, 40).ok_or_else(nada)?;
    let cores = b.get(42..42 + quantas * 3).ok_or_else(nada)?.chunks_exact(3).map(|c| Cor { passo: [usize::from(c[1]), usize::from(c[2])], ..Cor::default() }).collect::<Vec<_>>();
    if figura.vazia() || ladrilho.contains(&0) || canto[0] > figura.x[0] || canto[1] > figura.y[0] || cores.is_empty() || cores.iter().any(|c| c.passo.contains(&0)) {
        return Err(Nao::Estragado);
    }
    let colunas = (figura.x[1] - canto[0]).div_ceil(ladrilho[0]);
    let linhas = (figura.y[1] - canto[1]).div_ceil(ladrilho[1]);

    let mut geral = Jeito { cores, ..Jeito::default() };
    let mut i = marcas(b, 2, 0xff90, &mut geral)?;
    // Um ladrilho pode vir em vários pedaços, no meio dos outros.
    let mut ladrilhos: BTreeMap<usize, (Jeito, Vec<Range<usize>>)> = BTreeMap::new();
    loop {
        let numero = dois(b, i + 4).filter(|n| *n < colunas.saturating_mul(linhas)).ok_or_else(nada)?;
        let fim = match quatro(b, i + 6).ok_or_else(nada)? {
            // O último pode ir até o fim, sem dizer o tamanho.
            0 => b.windows(2).rposition(|j| j == [0xff, 0xd9]).ok_or_else(nada)?,
            n => i + n,
        };
        let (jeito, dados) = ladrilhos.entry(numero).or_insert_with(|| {
            let mut jeito = geral.clone();
            jeito.cores.iter_mut().for_each(|c| c.sua = [false; 2]);
            (jeito, Vec::new())
        });
        let de = marcas(b, i + 12, 0xff93, jeito)? + 2;
        if de > fim || fim > b.len() {
            return Err(Nao::Estragado);
        }
        dados.push(de..fim);
        match dois(b, fim) {
            Some(0xff90) => i = fim,
            Some(0xffd9) => break,
            _ => return Err(Nao::Estragado),
        }
    }
    let mut folga = Folga { blocos: 600_000, pontos: 3_000_000_000 };
    for (numero, (jeito, dados)) in &ladrilhos {
        let (x, y) = (canto[0] + numero % colunas * ladrilho[0], canto[1] + numero / colunas * ladrilho[1]);
        let area = figura.cruza([x, x + ladrilho[0]], [y, y + ladrilho[1]]);
        let juntos: Vec<u8>;
        let dados = match &dados[..] {
            [um] => &b[um.clone()],
            varios => {
                juntos = varios.iter().flat_map(|r| &b[r.clone()]).copied().collect();
                &juntos
            }
        };
        Ladrilho::novo(jeito, area, &mut folga)?.ler(dados, &mut folga)?;
    }
    Ok(())
}

/// Lê as marcas a partir de `i`, até a que se procura.
fn marcas(b: &[u8], mut i: usize, qual: usize, jeito: &mut Jeito) -> Certo<usize> {
    loop {
        let marca = dois(b, i).ok_or(Nao::Estragado)?;
        if marca == qual {
            return if jeito.cores.iter().all(|c| !c.canteiros.is_empty() && !c.bits.is_empty()) { Ok(i) } else { Err(Nao::Estragado) };
        }
        let tamanho = dois(b, i + 2).filter(|n| marca >= 0xff00 && *n >= 2).ok_or(Nao::Estragado)?;
        let dentro = b.get(i + 4..i + 2 + tamanho).ok_or(Nao::Estragado)?;
        ler_marca(marca, dentro, jeito).unwrap_or(Err(Nao::Estragado))?;
        i += 2 + tamanho;
    }
}

/// O que diz uma marca, ou nada, se ela é curta demais.
fn ler_marca(marca: usize, v: &[u8], jeito: &mut Jeito) -> Option<Certo<()>> {
    // Algumas falam de uma cor só, e o número dela ocupa um byte ou dois.
    let largo = 1 + usize::from(jeito.cores.len() > 256);
    let da_cor = || Some((v.get(..largo)?.iter().fold(0, |n, c| n << 8 | usize::from(*c)), v.get(largo..)?));
    match marca {
        0xff52 => {
            let como = *v.first()?;
            (jeito.ordem, jeito.camadas, jeito.marcas) = (*v.get(1)?, dois(v, 2)?, [como & 2 != 0, como & 4 != 0]);
            for c in jeito.cores.iter_mut().filter(|c| !c.sua[0]) {
                dos_blocos(c, como, v.get(5..)?)?;
            }
        }
        0xff53 => {
            let (qual, v) = da_cor()?;
            let c = jeito.cores.get_mut(qual)?;
            dos_blocos(c, *v.first()?, v.get(1..)?)?;
            c.sua[0] = true;
        }
        0xff5c => jeito.cores.iter_mut().filter(|c| !c.sua[1]).try_for_each(|c| dos_bits(c, v))?,
        0xff5d => {
            let (qual, v) = da_cor()?;
            let c = jeito.cores.get_mut(qual)?;
            dos_bits(c, v)?;
            c.sua[1] = true;
        }
        0xff5e => {
            let (qual, v) = da_cor()?;
            jeito.cores.get_mut(qual)?.subida = u32::from(*v.get(1)?);
        }
        // A ordem que muda no meio, e as cabeças dos pacotes guardadas em outro lugar.
        0xff5f..=0xff61 => return Some(Err(Nao::NaoSei)),
        _ => {}
    }
    Some(Ok(()))
}

fn dos_blocos(c: &mut Cor, como: u8, v: &[u8]) -> Option<()> {
    let niveis = usize::from(*v.first()?);
    let lado = [u32::from(*v.get(1)?) + 2, u32::from(*v.get(2)?) + 2];
    (c.niveis, c.lado, c.estilo) = (niveis, lado, *v.get(3)?);
    c.canteiros = if como & 1 == 0 { vec![[15; 2]; niveis + 1] } else { v.get(5..6 + niveis)?.iter().map(|n| [u32::from(n & 15), u32::from(n >> 4)]).collect() };
    (niveis <= 32 && lado[0] <= 10 && lado[1] <= 10 && lado[0] + lado[1] <= 12).then_some(())
}

fn dos_bits(c: &mut Cor, v: &[u8]) -> Option<()> {
    let como = *v.first()?;
    c.guarda = u32::from(como >> 5);
    c.derivados = como & 31 == 1;
    c.bits = match como & 31 {
        0 => v[1..].iter().map(|n| u32::from(n >> 3)).collect(),
        1 | 2 => v[1..].chunks_exact(2).map(|n| u32::from(n[0] >> 3)).collect(),
        _ => return None,
    };
    (!c.bits.is_empty()).then_some(())
}

/// Um bloco, com o que os pacotes já trouxeram dele.
struct Guardado {
    como: Bloco,
    /// A partir de que camada ele aparece, e quantos bits do começo são zeros: isso se diz para todos os do canteiro juntos.
    visto: bool,
    passagens: u32,
    bits_do_tamanho: u32,
    trechos: Vec<(u32, usize)>,
}

/// Os blocos de uma faixa num canteiro.
struct Quadro {
    colunas: usize,
    blocos: Range<usize>,
    aparece: Arvore,
    zeros: Arvore,
}

/// Um canteiro: um pedaço da figura, numa cor e num nível de detalhe. Cada camada traz um pacote para cada um.
struct Canteiro {
    cor: usize,
    nivel: usize,
    lugar: usize,
    /// Onde fica na figura.
    x: usize,
    y: usize,
    quadros: Vec<Quadro>,
}

struct Ladrilho<'j> {
    jeito: &'j Jeito,
    canteiros: Vec<Canteiro>,
    blocos: Vec<Guardado>,
}

impl<'j> Ladrilho<'j> {
    fn novo(jeito: &'j Jeito, area: Area, folga: &mut Folga) -> Certo<Self> {
        let mut este = Self { jeito, canteiros: Vec::new(), blocos: Vec::new() };
        for (i, cor) in jeito.cores.iter().enumerate() {
            let da_cor = area.dividida(cor.passo[0], cor.passo[1]);
            for nivel in 0..=cor.niveis {
                este.nivel(i, cor, nivel, area, da_cor, folga)?;
            }
        }
        Ok(este)
    }

    fn nivel(&mut self, i: usize, cor: &Cor, nivel: usize, area: Area, da_cor: Area, folga: &mut Folga) -> Certo<()> {
        let abaixo = cor.niveis - nivel;
        let aqui = da_cor.dividida(1 << abaixo, 1 << abaixo);
        if aqui.vazia() {
            return Ok(());
        }
        let lado = cor.canteiros[nivel];
        if nivel > 0 && lado.contains(&0) {
            return Err(Nao::Estragado);
        }
        let (de, ate) = ([aqui.x[0] >> lado[0], aqui.y[0] >> lado[1]], [aqui.x[1].div_ceil(1 << lado[0]), aqui.y[1].div_ceil(1 << lado[1])]);
        let detalhe = u32::from(nivel > 0);
        let faixas: &[(Faixa, usize, usize)] = if nivel == 0 { &[(Faixa::Deitada, 0, 0)] } else { &[(Faixa::EmPe, 1, 0), (Faixa::Deitada, 0, 1), (Faixa::Cruzada, 1, 1)] };
        // De quantas vezes a figura diminuiu até esta faixa.
        let vezes = abaixo + usize::from(nivel > 0);
        folga.blocos = (ate[0] - de[0]).checked_mul(ate[1] - de[1]).and_then(|n| folga.blocos.checked_sub(n)).ok_or(Nao::NaoSei)?;
        let mut lugar = 0;
        for cy in de[1]..ate[1] {
            for cx in de[0]..ate[0] {
                let mut quadros = Vec::new();
                for (qual, (faixa, dx, dy)) in faixas.iter().enumerate() {
                    let meio = if vezes == 0 { 0 } else { 1 << (vezes - 1) };
                    let baixo = |v: [usize; 2], d: usize| v.map(|v| v.saturating_sub(meio * d).div_ceil(1 << vezes));
                    let tudo = Area { x: baixo(da_cor.x, *dx), y: baixo(da_cor.y, *dy) };
                    let (px, py) = (lado[0] - detalhe, lado[1] - detalhe);
                    let parte = tudo.cruza([cx << px, (cx + 1) << px], [cy << py, (cy + 1) << py]);
                    if parte.vazia() {
                        continue;
                    }
                    let (bx, by) = (cor.lado[0].min(px), cor.lado[1].min(py));
                    let (colunas, linhas) = (parte.x[0] >> bx..parte.x[1].div_ceil(1 << bx), parte.y[0] >> by..parte.y[1].div_ceil(1 << by));
                    let primeiro = self.blocos.len();
                    folga.blocos = colunas.len().checked_mul(linhas.len()).and_then(|n| folga.blocos.checked_sub(n)).ok_or(Nao::NaoSei)?;
                    let numero = if nivel == 0 { 0 } else { 3 * nivel - 2 + qual };
                    let bits = if cor.derivados { (cor.bits[0] + vezes as u32).checked_sub(cor.niveis as u32) } else { cor.bits.get(numero).copied() };
                    let planos = (cor.guarda + bits.ok_or(Nao::Estragado)? + cor.subida).saturating_sub(1);
                    for y in linhas.clone() {
                        for x in colunas.clone() {
                            let b = parte.cruza([x << bx, (x + 1) << bx], [y << by, (y + 1) << by]);
                            let como = Bloco { largura: b.x[1] - b.x[0], altura: b.y[1] - b.y[0], faixa: *faixa, estilo: cor.estilo, planos };
                            self.blocos.push(Guardado { como, visto: false, passagens: 0, bits_do_tamanho: 3, trechos: Vec::new() });
                        }
                    }
                    quadros.push(Quadro { colunas: colunas.len(), blocos: primeiro..self.blocos.len(), aparece: Arvore::nova(colunas.len(), linhas.len()), zeros: Arvore::nova(colunas.len(), linhas.len()) });
                }
                // O primeiro de cada fileira começa onde o ladrilho começa.
                let onde = |c: usize, lado: u32, de: usize, passo: usize, eixo: [usize; 2]| if (c << lado) < de { eixo[0] } else { (c << lado << abaixo) * passo };
                self.canteiros.push(Canteiro { cor: i, nivel, lugar, x: onde(cx, lado[0], aqui.x[0], cor.passo[0], area.x), y: onde(cy, lado[1], aqui.y[0], cor.passo[1], area.y), quadros });
                lugar += 1;
            }
        }
        Ok(())
    }

    fn ler(mut self, dados: &[u8], folga: &mut Folga) -> Certo<()> {
        let mut partes: Vec<(usize, Range<usize>)> = Vec::new();
        let mut vez: Vec<usize> = (0..self.canteiros.len()).collect();
        let c = &self.canteiros;
        match self.jeito.ordem {
            0 | 1 => vez.sort_by_key(|i| (c[*i].nivel, c[*i].cor, c[*i].lugar)),
            2 => vez.sort_by_key(|i| (c[*i].nivel, c[*i].y, c[*i].x, c[*i].cor, c[*i].lugar)),
            3 => vez.sort_by_key(|i| (c[*i].y, c[*i].x, c[*i].cor, c[*i].nivel, c[*i].lugar)),
            4 => vez.sort_by_key(|i| (c[*i].cor, c[*i].y, c[*i].x, c[*i].nivel, c[*i].lugar)),
            _ => return Err(Nao::Estragado),
        }
        let mut i = 0;
        // As camadas vêm por fora de tudo, por fora só dos níveis, ou por dentro.
        let grupos: Vec<&[usize]> = match self.jeito.ordem {
            0 => vec![&vez],
            1 => vez.chunk_by(|a, b| c[*a].nivel == c[*b].nivel).collect(),
            _ => vez.chunks(1).collect(),
        };
        'tudo: for grupo in grupos {
            for camada in 0..self.jeito.camadas {
                for &qual in grupo {
                    // Há quem corte a figura entre um pacote e outro, para ela ocupar menos.
                    if i >= dados.len() {
                        break 'tudo;
                    }
                    pacote(&mut self.canteiros[qual], &mut self.blocos, dados, &mut i, camada as u32, self.jeito.marcas, &mut partes)?;
                }
            }
        }
        if i < dados.len() {
            return Err(Nao::Estragado);
        }
        // Os pedaços de cada bloco, na ordem em que vieram.
        partes.sort_by_key(|(bloco, _)| *bloco);
        let mut juntos = Vec::new();
        for grupo in partes.chunk_by(|a, b| a.0 == b.0) {
            let b = &self.blocos[grupo[0].0];
            let gasto = b.como.largura * b.como.altura * b.passagens as usize;
            let Some(sobra) = folga.pontos.checked_sub(gasto) else { break };
            folga.pontos = sobra;
            juntos.clear();
            let dados = if let [(_, um)] = grupo { &dados[um.clone()] } else {
                grupo.iter().for_each(|(_, r)| juntos.extend_from_slice(&dados[r.clone()]));
                &juntos
            };
            if !bloco::inteiro(&b.como, dados, &b.trechos) {
                return Err(Nao::Estragado);
            }
        }
        Ok(())
    }
}

/// Lê um pacote: a cabeça, que diz quanto há de cada bloco, e depois os pedaços deles.
fn pacote(c: &mut Canteiro, blocos: &mut [Guardado], dados: &[u8], i: &mut usize, camada: u32, marcas: [bool; 2], partes: &mut Vec<(usize, Range<usize>)>) -> Certo<()> {
    if marcas[0] && dados[*i..].starts_with(&[0xff, 0x91]) {
        *i += 6;
    }
    let mut l = Bits { b: dados, i: *i, faltam: 0, este: 0 };
    let mut vem: Vec<(usize, usize)> = Vec::new();
    cabeca(c, blocos, &mut l, camada, &mut vem).ok_or(Nao::Estragado)?;
    *i = l.fim();
    if marcas[1] && dados.get(*i..).is_some_and(|b| b.starts_with(&[0xff, 0x92])) {
        *i += 2;
    }
    for (bloco, tamanho) in vem {
        let ate = i.checked_add(tamanho).filter(|ate| *ate <= dados.len()).ok_or(Nao::Estragado)?;
        partes.push((bloco, *i..ate));
        *i = ate;
    }
    Ok(())
}

fn cabeca(c: &mut Canteiro, blocos: &mut [Guardado], l: &mut Bits, camada: u32, vem: &mut Vec<(usize, usize)>) -> Option<()> {
    if l.bit()? == 0 {
        return Some(());
    }
    for q in &mut c.quadros {
        for (n, qual) in q.blocos.clone().enumerate() {
            let (x, y) = (n % q.colunas, n / q.colunas);
            let b = &mut blocos[qual];
            if b.visto {
                if l.bit()? == 0 {
                    continue;
                }
            } else {
                if !q.aparece.menor(x, y, camada + 1, l)? {
                    continue;
                }
                let mut zeros = 0;
                while !q.zeros.menor(x, y, zeros + 1, l)? {
                    zeros += 1;
                }
                b.visto = true;
                b.como.planos = b.como.planos.checked_sub(zeros)?;
            }
            let mut novas = passagens(l)?;
            while l.bit()? == 1 {
                b.bits_do_tamanho += 1;
            }
            // Cada trecho fechado diz o seu tamanho.
            while novas > 0 {
                let cabem = cabem(b.como.estilo, b.passagens);
                let estas = novas.min(cabem);
                let tamanho = l.numero(b.bits_do_tamanho + estas.ilog2())?;
                // Um trecho que não se fechou na camada de antes continua nesta.
                let continua = !b.trechos.is_empty() && cabem_do_comeco(b.como.estilo, b.passagens);
                match b.trechos.last_mut().filter(|_| continua) {
                    Some(t) => (t.0, t.1) = (t.0 + estas, t.1 + tamanho),
                    None => b.trechos.push((estas, tamanho)),
                }
                vem.push((qual, tamanho));
                b.passagens += estas;
                novas -= estas;
            }
        }
    }
    Some(())
}

/// Quantas passagens ainda cabem no trecho, a partir da de número `vez`.
fn cabem(estilo: u8, vez: u32) -> u32 {
    if estilo & bloco::FECHA_TODAS != 0 {
        1
    } else if estilo & bloco::SEM_APERTAR == 0 {
        u32::MAX
    } else if vez < 10 {
        10 - vez
    } else {
        // Duas sem apertar, e uma apertada.
        match (vez - 10) % 3 {
            0 => 2,
            _ => 1,
        }
    }
}

/// A passagem de número `vez` é do mesmo trecho que a de antes.
fn cabem_do_comeco(estilo: u8, vez: u32) -> bool {
    estilo & bloco::FECHA_TODAS == 0 && (estilo & bloco::SEM_APERTAR == 0 || vez < 10 || (vez - 10) % 3 == 1)
}

/// Quantas passagens vêm: um número pequeno gasta poucos bits.
fn passagens(l: &mut Bits) -> Option<u32> {
    for (n, bits, maior) in [(1, 1, 1), (2, 1, 1), (3, 2, 3), (6, 5, 31)] {
        let v = l.numero(bits)?;
        if v < maior {
            return Some(n + v as u32);
        }
    }
    Some(37 + l.numero(7)? as u32)
}

/// Os bits da cabeça de um pacote. Depois de um FF vêm só sete.
struct Bits<'a> {
    b: &'a [u8],
    i: usize,
    faltam: u32,
    este: u8,
}

impl Bits<'_> {
    fn bit(&mut self) -> Option<u32> {
        if self.faltam == 0 {
            self.faltam = if self.este == 0xff { 7 } else { 8 };
            self.este = *self.b.get(self.i)?;
            self.i += 1;
        }
        self.faltam -= 1;
        Some(u32::from(self.este >> self.faltam & 1))
    }

    fn numero(&mut self, bits: u32) -> Option<usize> {
        (bits <= 32).then_some(())?;
        (0..bits).try_fold(0, |n, _| Some(n << 1 | self.bit()? as usize))
    }

    /// Onde a cabeça acaba.
    fn fim(&self) -> usize {
        self.i + usize::from(self.este == 0xff)
    }
}

/// Um número para cada bloco, dito aos poucos: primeiro o menor de todos, depois o de cada quarto, até o de cada um.
struct Arvore {
    /// De cada andar, a largura e onde ele começa.
    andares: Vec<(usize, usize)>,
    /// O que já se sabe que ele não é menor que, e se já se sabe tudo.
    nos: Vec<(u32, bool)>,
}

impl Arvore {
    fn nova(mut largura: usize, mut altura: usize) -> Self {
        let (mut andares, mut total) = (Vec::new(), 0);
        loop {
            andares.push((largura, total));
            total += largura * altura;
            if largura * altura <= 1 {
                break;
            }
            (largura, altura) = (largura.div_ceil(2), altura.div_ceil(2));
        }
        Self { andares, nos: vec![(0, false); total] }
    }

    /// Se o número do bloco é menor que `limite`.
    fn menor(&mut self, x: usize, y: usize, limite: u32, l: &mut Bits) -> Option<bool> {
        let mut baixo = 0;
        let mut achou = false;
        for (i, (largura, de)) in self.andares.iter().enumerate().rev() {
            let no = &mut self.nos[de + (y >> i) * largura + (x >> i)];
            no.0 = no.0.max(baixo);
            while no.0 < limite && !no.1 {
                if l.bit()? == 1 { no.1 = true } else { no.0 += 1 }
            }
            (baixo, achou) = *no;
        }
        Some(achou && baixo < limite)
    }
}

/// Sem ler por dentro: o tamanho dos pedaços, e um FF que quase nunca vem antes de um byte acima de 8F, a não ser nas marcas.
fn pedacos(b: &[u8]) -> Option<()> {
    let marca = |i: usize| Some(u16::from_be_bytes(b.get(i..i.checked_add(2)?)?.try_into().ok()?));
    // As marcas do começo, cada uma com o seu tamanho, até a que se procura.
    let ate = |mut i: usize, qual: u16| loop {
        match marca(i)? {
            m if m == qual => return Some(i),
            m if m >= 0xff00 => i += 2 + usize::from(marca(i + 2)?).max(2),
            _ => return None,
        }
    };
    let mut i = ate(2, 0xff90)?;
    loop {
        let fim = match quatro(b, i + 6)? {
            // O último pode ir até o fim, sem dizer o tamanho.
            0 => b.windows(2).rposition(|j| j == [0xff, 0xd9])?,
            n => i.checked_add(n)?,
        };
        let de = ate(i, 0xff93)? + 2;
        // Um só aparece por acaso, de muito em muito. Dois perto um do outro, só em bytes que não são dali.
        let dados = b.get(de..fim)?;
        let mut ultimo = None;
        for i in memchr::memchr_iter(0xff, dados).filter(|i| dados.get(i + 1).is_some_and(|c| *c > 0x92)) {
            if ultimo.replace(i).is_some_and(|u| i - u < PERTO) {
                return None;
            }
        }
        match marca(fim)? {
            0xff90 => i = fim,
            0xffd9 => return Some(()),
            _ => return None,
        }
    }
}

#[cfg(test)]
mod testes {
    use super::{inteiro, pedacos};

    /// As figuras de um PDF inventado, cada uma guardada de um jeito.
    fn figuras() -> Vec<Vec<u8>> {
        let b = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/pdfs/jpeg-2000.pdf")).unwrap();
        let acha = |que: &[u8], de: usize| memchr::memmem::find(&b[de..], que).map(|p| p + de);
        let mut v = Vec::new();
        let mut i = 0;
        while let Some(p) = acha(b"/JPXDecode", i) {
            let de = acha(b"stream\n", p).unwrap() + 7;
            i = acha(b"\nendstream", de).unwrap();
            v.push(b[de..i].to_vec());
        }
        v
    }

    /// De quantos lugares em que se estraga a figura ela ainda passa por inteira.
    fn passam(tamanho: usize, mut estrago: impl FnMut(&mut [u8])) -> (usize, usize) {
        let (mut passam, mut total) = (0, 0);
        for sao in figuras() {
            let dados = sao.windows(2).position(|m| m == [0xff, 0x93]).unwrap() + 2;
            for de in (dados..sao.len() - 2 - tamanho).step_by(7) {
                let mut b = sao.clone();
                estrago(&mut b[de..de + tamanho]);
                passam += usize::from(b != sao && inteiro(&b));
                total += 1;
            }
        }
        (passam, total)
    }

    #[test]
    fn os_jeitos_de_guardar_se_leem_ate_o_fim() {
        let v = figuras();
        assert_eq!(v.len(), 3);
        for (i, b) in v.iter().enumerate() {
            assert!(inteiro(b), "{i}");
            assert!(!inteiro(&b[..b.len() / 2]) && !inteiro(&[&b[..700], &b[710..]].concat()), "{i}");
        }
    }

    /// Um recorte de uma página inventada, comprimido com perda pelo Pillow: um dos blocos acaba antes do que devia.
    #[test]
    fn o_que_se_cortou_um_pouco_antes_do_fim_esta_inteiro() {
        for b in [&include_bytes!("../../tests/figuras/com-perda-1.jp2")[..], include_bytes!("../../tests/figuras/com-perda-2.jp2")] {
            assert!(inteiro(b) && !inteiro(&b[..b.len() - 40]) && !inteiro(&[&b[..900], &[0; 80], &b[980..]].concat()));
        }
    }

    #[test]
    fn o_estrago_no_meio_se_nota() {
        let mut n = 1u32;
        let mut lixo = |b: &mut [u8]| b.iter_mut().for_each(|c| {
            n = n.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            *c = (n >> 24) as u8;
        });
        let vezes = [("64 zeros", passam(64, |b| b.fill(0))), ("200 de lixo", passam(200, &mut lixo)), ("um byte", passam(1, |b| b[0] ^= 0x24))];
        for ((nome, (passam, total)), cento) in vezes.into_iter().zip([3, 2, 40]) {
            assert!(total > 900 && passam * 100 <= total * cento, "{nome}: {passam} de {total}");
        }
    }

    /// Uma imagem com dois pedaços, só com as marcas.
    fn imagem(primeiro: &[u8]) -> Vec<u8> {
        let mut b = vec![0xff, 0x4f, 0xff, 0x51, 0, 4, 1, 2];
        for (i, dados) in [primeiro, &[7; 40]].into_iter().enumerate() {
            b.extend([0xff, 0x90, 0, 10, 0, i as u8]);
            b.extend((14 + dados.len() as u32).to_be_bytes());
            b.extend([0, 1, 0xff, 0x93]);
            b.extend(dados);
        }
        b.extend([0xff, 0xd9]);
        b
    }

    /// Dos jeitos que não se leem por dentro, conferem-se as marcas.
    #[test]
    fn os_pedacos_tem_o_tamanho_que_dizem() {
        let certo = |b: &[u8]| pedacos(b).is_some();
        let sao = imagem(&[5; 300]);
        assert!(certo(&sao));
        for ruim in [&sao[..sao.len() - 2], &sao[..200], &[&sao[..90], &sao[70..]].concat(), &[&sao[..70], &sao[90..]].concat(), b"nada"] {
            assert!(!certo(ruim));
        }
        // Um FF antes de um byte alto acontece; dois juntos, não.
        assert!(certo(&imagem(&[1, 0xff, 0xf0, 3])));
        assert!(!certo(&imagem(&[1, 0xff, 0xf0, 3, 0xff, 0xa0, 9])));
        assert!(certo(&imagem(&[1, 0xff, 0x91, 3, 0xff, 0x92, 9])));
    }

    /// As marcas do começo dizem o tamanho de tudo: nenhuma delas, trocada, pode derrubar a leitura, nem fazê-la não acabar.
    #[test]
    fn nenhum_lixo_a_derruba() {
        for sao in figuras().into_iter().chain([imagem(&[5; 60])]) {
            for i in 0..sao.len().min(500) {
                for v in [0, 1, 0x7f, 0xff] {
                    let mut b = sao.clone();
                    b[i] = v;
                    inteiro(&b);
                    inteiro(&b[i..]);
                }
            }
        }
    }
}
