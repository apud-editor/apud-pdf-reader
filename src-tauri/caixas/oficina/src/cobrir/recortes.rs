//! Numa página que vira imagem as letras são só pontos, mas o resto da linha também encosta na tarja: parado, deixaria um
//! buraco da largura exata do que havia ali.
//!
//! Cada pedaço que anda se desenha outra vez, já no lugar novo, em vez de se copiar: a cópia guardaria em que fração de
//! ponto ele estava, que também é a largura do que sumiu. Só se faz isso quando em volta das palavras a página é lisa.
//! Com uma foto ou um risco no meio, a linha fica como estava.

use super::foto::Chapa;
use super::geometria::{Matriz, Ponto, Tarja};
use super::leitura::{so_pelo_lugar, NaTela};
use super::linhas::{planejar, quadros_parados, Faixa, Pedido};
use super::pagina::{Destino, Glifo};
use super::trabalho::Onde;
use crate::falha::Falha;
use crate::pdfium::Pagina;
use std::collections::{HashMap, HashSet};

/// Quanto a tinta de uma letra pode passar do lugar dela, para os lados e para cima, em alturas da linha.
const FOLGA: Ponto = [0.1, 0.06];
/// Quanto a cor de um ponto liso pode variar.
const LISO: u8 = 12;

#[derive(Debug, Clone, Default)]
pub struct Arrumada {
    pub tarjas: Vec<Tarja>,
    /// As linhas em que algo andou.
    pub faixas: Vec<Faixa>,
}

/// `pagina`: a do PDF limpo, de onde vieram as letras. `chapa`: o desenho dela, que se muda.
pub fn arrumar(pagina: &Pagina, chapa: &mut Chapa, letras: &[NaTela], trechos: &[Onde]) -> Result<Arrumada, Falha> {
    let (glifos, quais) = so_pelo_lugar(letras);
    let mut da_letra = vec![None; letras.len()];
    quais.iter().enumerate().for_each(|(glifo, letra)| da_letra[*letra] = Some(glifo));
    let pedidos: Vec<Pedido> = trechos.iter().map(|onde| match onde {
        Onde::Letras(de, ate) => Pedido::Letras(da_letra.get(*de..*ate).unwrap_or(&[]).iter().flatten().copied().collect()),
        Onde::Area(q) => Pedido::Area((*q).into()),
    }).collect();
    let m = planejar(&glifos, &pedidos, &[]);
    let mut pronta = vec![false; glifos.len()];
    let mut saida = Arrumada::default();
    for f in m.faixas {
        let dela: Vec<usize> = (0..glifos.len()).filter(|i| f.tem(&[glifos[*i].quadro().m.ponto([0.5, 0.5])], 0.0)).collect();
        let tarjas = &m.tarjas[f.tarjas.clone()];
        if arrumar_linha(pagina, chapa, &glifos, &m.destinos, tarjas, &f, &dela)? {
            dela.iter().for_each(|i| pronta[*i] = true);
            saida.tarjas.extend_from_slice(tarjas);
            saida.faixas.push(f);
        }
    }
    for onde in trechos {
        match onde {
            Onde::Letras(de, ate) => {
                let paradas = (*de..(*ate).min(letras.len())).filter(|i| !letras[*i].suposta && !da_letra[*i].is_some_and(|g| pronta[g]));
                saida.tarjas.extend(quadros_parados(paradas.map(|i| (letras[i].quadro, letras[i].angulo.sin().abs() > 0.7))));
            }
            Onde::Area(q) => saida.tarjas.push(Tarja::reta((*q).into())),
        }
    }
    Ok(saida)
}

/// Letras seguidas a que acontece o mesmo.
struct Grupo {
    ini: f64,
    fim: f64,
    /// `None` quando sumiram.
    anda: Option<Ponto>,
}

/// `false`: em volta dela a página não é lisa, e nada mudou.
fn arrumar_linha(pagina: &Pagina, chapa: &mut Chapa, glifos: &[Glifo], destinos: &[Destino], tarjas: &[Tarja], f: &Faixa, dela: &[usize]) -> Result<bool, Falha> {
    let mut letras: Vec<(f64, f64, usize)> = dela.iter().filter(|i| !glifos[**i].espaco).map(|i| {
        let (ini, fim) = f.alcance([glifos[*i].quadro()]);
        (ini, fim, *i)
    }).collect();
    letras.sort_by(|a, b| a.0.total_cmp(&b.0));
    // Uma fração, um expoente: o que passa da altura da linha não se recorta com ela.
    if f.tem_altos() {
        return Ok(false);
    }
    let altura = f.altura();
    let quadro = |ini: f64, fim: f64| Tarja { m: Matriz([1.0, 0.0, 0.0, 1.0 + 2.0 * FOLGA[1], 0.0, -FOLGA[1]]).depois(f.pedaco(ini, fim).m) };

    // Cada letra com a sua folga, que não passa do meio do caminho até a vizinha.
    let folga = |vao: f64| (vao / 2.0).clamp(0.0, FOLGA[0] * altura);
    let mut fim_de_antes = f64::NEG_INFINITY;
    let com_folga: Vec<(f64, f64)> = (0..letras.len()).map(|k| {
        let (ini, fim, _) = letras[k];
        let antes = folga(ini - fim_de_antes);
        fim_de_antes = fim_de_antes.max(fim);
        (ini - antes, fim + letras.get(k + 1).map_or(FOLGA[0] * altura, |s| folga(s.0 - fim_de_antes)))
    }).collect();

    let mut grupos: Vec<Grupo> = Vec::new();
    let mut anterior = None;
    for ((ini, fim), (_, _, i)) in com_folga.iter().zip(&letras) {
        let anda = match destinos[*i] {
            Destino::Some => None,
            Destino::Fica => Some([0.0, 0.0]),
            Destino::Vai { para, .. } => Some([para[0] - glifos[*i].origem()[0], para[1] - glifos[*i].origem()[1]]),
        };
        let iguais = |a: Option<Ponto>, b: Option<Ponto>| match (a, b) {
            (Some(a), Some(b)) => (a[0] - b[0]).abs() + (a[1] - b[1]).abs() < 1e-6,
            (a, b) => a.is_none() && b.is_none(),
        };
        match grupos.last_mut().filter(|_| anterior.is_some_and(|a| iguais(a, anda))) {
            Some(g) => g.fim = g.fim.max(*fim),
            None => grupos.push(Grupo { ini: *ini, fim: *fim, anda }),
        }
        anterior = Some(anda);
    }
    grupos.retain(|g| g.anda != Some([0.0, 0.0]));

    let novo = |g: &Grupo, anda: Ponto| Tarja { m: quadro(g.ini, g.fim).m.movida(anda) };
    let mexidos = grupos.iter().flat_map(|g| [Some(quadro(g.ini, g.fim)), g.anda.map(|a| novo(g, a))]).flatten();
    let (desde, ate) = f.alcance(mexidos.chain(tarjas.iter().copied()));
    if desde >= ate {
        return Ok(false);
    }
    let toda = quadro(desde, ate);
    let de_outra_linha = |i: usize| !glifos[i].espaco && toda.cobre(&glifos[i].quadro()) > 0.3;
    if (0..glifos.len()).any(|i| !dela.contains(&i) && de_outra_linha(i)) {
        return Ok(false);
    }

    // A cor do fundo é a que mais aparece, e fora das letras não há outra.
    let pontos = chapa.dentro(&toda);
    let mut cores: HashMap<[u8; 3], usize> = HashMap::new();
    pontos.iter().for_each(|(x, y)| *cores.entry(chapa.cor(*x, *y)).or_default() += 1);
    let Some((fundo, _)) = cores.into_iter().max_by_key(|(cor, n)| (*n, *cor)) else { return Ok(false) };
    let longe = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).map(|(a, b)| a.abs_diff(b)).max().unwrap_or(0);
    let mut das_letras = HashSet::new();
    com_folga.iter().for_each(|(ini, fim)| das_letras.extend(chapa.dentro(&quadro(*ini, *fim))));
    let onde = chapa.pedaco(&toda);
    let desenhar = |anda: Ponto, onde: [i32; 4]| pagina.pedaco(chapa.medidas, chapa.andar(anda), onde);
    let cor_em = |bytes: &[u8], [x0, y0, l, _]: [i32; 4], x: i32, y: i32| <[u8; 3]>::try_from(&bytes[((y - y0) * l + x - x0) as usize * 4..][..3]).expect("são três cores");
    let limpa = desenhar([0.0, 0.0], onde)?;
    if pontos.iter().any(|p| (!das_letras.contains(p) && longe(chapa.cor(p.0, p.1), fundo) > LISO) || longe(chapa.cor(p.0, p.1), cor_em(&limpa, onde, p.0, p.1)) > 2 * LISO) {
        return Ok(false);
    }

    // O que anda, já no lugar novo. A tinta é a mesma: se não for, uma letra ficou pelo caminho.
    let mut colar: Vec<((i32, i32), [u8; 3])> = Vec::new();
    for g in &grupos {
        let Some(anda) = g.anda else { continue };
        let para = novo(g, anda);
        let onde = chapa.pedaco(&para);
        if onde[2] <= 0 || onde[3] <= 0 {
            return Ok(false);
        }
        let nova = desenhar(anda, onde)?;
        let tinta = |c: [u8; 3]| c.iter().zip(fundo).map(|(a, b)| u64::from(a.abs_diff(b))).sum::<u64>();
        let era: u64 = chapa.dentro(&quadro(g.ini, g.fim)).iter().map(|(x, y)| tinta(chapa.cor(*x, *y))).sum();
        let mut ficou = 0;
        for (x, y) in chapa.dentro(&para) {
            let cor = cor_em(&nova, onde, x, y);
            if cor != fundo {
                ficou += tinta(cor);
                colar.push(((x, y), cor));
            }
        }
        if era.abs_diff(ficou) > era / 5 + 1000 {
            return Ok(false);
        }
    }
    for g in &grupos {
        for (x, y) in chapa.dentro(&quadro(g.ini, g.fim)) {
            chapa.por(x, y, fundo);
        }
    }
    colar.into_iter().for_each(|((x, y), cor)| chapa.por(x, y, cor));
    Ok(true)
}
