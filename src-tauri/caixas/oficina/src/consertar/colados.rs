//! Um arquivo pode ter mais de um PDF, um depois do outro. Lidos juntos, os objetos do segundo ficariam por cima dos do
//! primeiro, que têm os mesmos números, e as páginas dele sumiriam. Quem diz onde um acaba e o outro começa é a primeira linha
//! de cada um ("%PDF-") e, se ela se perdeu, o índice: ele conta os lugares a partir do começo do seu PDF, e não do arquivo.

use super::achar::{separa, Achado, Lugar, Varrido};
use super::mapa::{e_do_tipo, indice_moderno};
use memchr::memmem;
use std::collections::BTreeMap;
use std::ops::Range;

/// Um dos PDFs do arquivo.
#[derive(Debug, Clone)]
pub struct Parte {
    pub onde: Range<usize>,
    /// De onde o índice dele conta os lugares.
    pub comeco: usize,
}

/// Quantas linhas de cada índice se conferem.
const LINHAS: usize = 200;
/// O quanto se abre, somados todos, dos índices apertados.
const INDICES_DEMAIS: usize = 16 << 20;
/// Quantas vezes o mesmo número se procura no arquivo.
const VERSOES: usize = 16;

pub fn partes(b: &[u8], lido: &Varrido) -> Vec<Parte> {
    let dali = |onde: &Range<usize>| &lido.achados[lido.achados.partition_point(|a| a.lugar < onde.start)..lido.achados.partition_point(|a| a.lugar < onde.end)];
    // Uma versão nova do mesmo PDF também pode trazer um começo; ela não se sustenta sozinha.
    let sozinho = |r: Range<usize>| dali(&r).iter().any(|a| e_do_tipo(&a.objeto, b"Page") || e_do_tipo(&a.objeto, b"ObjStm"));
    let mut v = vec![Parte { onde: 0..b.len(), comeco: lido.comecos.first().copied().filter(|c| !sozinho(0..*c)).unwrap_or(0) }];
    let mut corta = |onde: usize, comeco: usize| {
        let ultima = v.last_mut().expect("nunca fica vazia");
        ultima.onde.end = onde;
        v.push(Parte { onde: onde..b.len(), comeco });
    };
    let mut de = 0;
    let sem_capa = sem_capa(b, lido);
    let mut candidatos: Vec<(usize, usize, bool)> = lido.comecos.iter().map(|c| (*c, *c, true)).chain(sem_capa.into_iter().map(|(c, comeco)| (c, comeco, false))).collect();
    candidatos.sort_unstable();
    for (i, &(c, comeco, tem_capa)) in candidatos.iter().enumerate().filter(|(_, c)| c.0 > 0) {
        // O de antes pode ter sido cortado antes da primeira página. Então quem diz que este é outro é o índice dele.
        let ha = !dali(&(de..c)).is_empty();
        let ate = candidatos.get(i + 1).map_or(b.len(), |c| c.0);
        let e_outro = || ha && onde_diz_o_fim(&b[c..ate]).is_some_and(|i| e_indice(b, c.saturating_add(i)));
        if if tem_capa { (sozinho(de..c) || e_outro()) && sozinho(c..b.len()) && !continua(b, c) } else { ha } {
            corta(c, comeco);
            de = c;
        }
    }
    // Um download que recomeçou deixa um pedaço do mesmo PDF antes dele, ou depois.
    let capa = |p: &Parte| lido.comecos.iter().find(|c| p.onde.contains(c)).map_or(p.onde.start, |c| *c);
    let mut i = 0;
    while v.len() > 1 && i < v.len() {
        let este = &b[capa(&v[i])..v[i].onde.end];
        let e_pedaco = |outro: &Parte| {
            let outro = &b[capa(outro)..outro.onde.end];
            este.len() <= outro.len() && outro.starts_with(&este[..este.len() - este.len().min(16)])
        };
        if v.iter().enumerate().any(|(j, outro)| j != i && e_pedaco(outro)) {
            v.remove(i);
        } else {
            i += 1;
        }
    }
    v
}

/// Onde começa cada PDF que perdeu a primeira linha, e de onde o índice dele conta.
fn sem_capa(b: &[u8], lido: &Varrido) -> Vec<(usize, usize)> {
    let mut lugares: Vec<(u32, usize)> = lido.achados.iter().map(|a| (a.numero, a.lugar)).collect();
    lugares.sort_unstable();
    let mut primeiros: BTreeMap<usize, usize> = BTreeMap::new();
    let mut olhar = |indice: usize, fim: usize, linhas: &[(u32, usize)]| {
        let mut votos: BTreeMap<usize, usize> = BTreeMap::new();
        // Só num PDF feito para a internet o índice vem antes do que ele diz.
        let da_web = lido.achados[..lido.achados.partition_point(|a| a.lugar < indice)].last().is_some_and(|a| a.objeto.as_dict().is_ok_and(|d| d.has(b"Linearized")));
        let ate = if da_web { b.len() } else { indice };
        for (n, dito) in linhas.iter().step_by(linhas.len().div_ceil(LINHAS).max(1)) {
            let ha = lugares[lugares.partition_point(|l| l.0 < *n)..].iter().take_while(|l| l.0 == *n && l.1 < ate).take(VERSOES);
            ha.filter_map(|l| l.1.checked_sub(*dito)).for_each(|comeco| *votos.entry(comeco).or_default() += 1);
        }
        // Dois PDFs do mesmo programa se parecem: as linhas de um quase servem para o outro. Vale o começo mais adiante, se ali
        // pode mesmo começar um PDF.
        let bastam = (votos.values().max().copied().unwrap_or(0) / 4).max(2);
        let primeiro = |comeco: usize| linhas.iter().map(|(n, dito)| (*n, dito.saturating_add(comeco))).filter(|l| l.1 < ate && lugares.binary_search(l).is_ok()).map(|l| l.1).min();
        // O fim do arquivo também diz onde está o índice.
        let do_fim = memmem::find(&b[fim..], b"startxref").and_then(|p| indice.checked_sub(numero(&b[fim + p + 9..])));
        let certos = votos.into_iter().rev().filter(|(comeco, quantos)| *quantos + 2 * usize::from(do_fim == Some(*comeco)) >= bastam).map(|v| v.0);
        // Depois do começo de um PDF, só o índice do outro contaria os lugares de antes dele. Se este também os conta, há um pedaço
        // a mais no meio, e o PDF é um só.
        let um_so = |comeco: usize| {
            let capa = lido.comecos.iter().rev().find(|c| **c <= comeco).copied().unwrap_or(0);
            linhas.iter().any(|(n, dito)| capa < comeco && capa.saturating_add(*dito) > comeco && lugares.binary_search(&(*n, capa.saturating_add(*dito))).is_ok())
        };
        let certo = do_fim.filter(|c| acaba_outro(b, *c)).into_iter().chain(certos).filter(|c| *c > 0 && *c < indice && !um_so(*c)).find_map(|comeco| {
            let primeiro = primeiro(comeco).unwrap_or(indice);
            pode_comecar(b, lido, comeco, primeiro).then_some((comeco, primeiro))
        });
        let Some((comeco, primeiro)) = certo else { return };
        let este = primeiros.entry(comeco).or_insert(primeiro);
        *este = primeiro.min(*este);
    };
    let em = |ditos: &mut dyn Iterator<Item = (u32, Lugar)>| -> Vec<(u32, usize)> { ditos.filter_map(|(n, l)| if let Lugar::Em(i) = l { Some((n, i)) } else { None }).collect() };
    lido.indices.iter().for_each(|(i, linhas)| olhar(*i, *i, &em(&mut linhas.iter().copied())));
    let mut folga = INDICES_DEMAIS;
    for a in lido.achados.iter().filter(|a| e_do_tipo(&a.objeto, b"XRef")) {
        if let (Ok(d), Some(f)) = (a.objeto.as_dict(), &a.fluxo) {
            let mut ditos = BTreeMap::new();
            indice_moderno(d, &b[f.onde.clone()], &mut ditos, &mut folga);
            olhar(a.lugar, f.onde.end, &em(&mut ditos.into_iter()));
        }
    }
    let acabou = |antes: usize| memmem::rfind(&b[..antes], b"%%EOF").map_or(0, |p| p + 5).max(fim_marcado(lido, antes) + 1);
    primeiros.into_iter().filter(|(comeco, primeiro)| !lido.comecos.iter().any(|c| (comeco.saturating_sub(16)..=*primeiro).contains(c))).map(|(comeco, primeiro)| (acabou(primeiro).max(comeco), comeco)).collect()
}

/// O último final, ou índice, antes de um lugar.
fn fim_marcado(lido: &Varrido, antes: usize) -> usize {
    let final_ = lido.finais.iter().rev().map(|f| f.0).find(|i| *i < antes);
    let indice = lido.indices.iter().rev().map(|f| f.0).find(|i| *i < antes);
    final_.max(indice).unwrap_or(0)
}

/// Logo antes acaba um PDF, ou há um buraco.
fn acaba_outro(b: &[u8], comeco: usize) -> bool {
    memmem::find(&b[comeco.saturating_sub(9)..comeco], b"%%EOF").is_some() || b[comeco..].starts_with(&[0; 8])
}

/// Ali acaba outro PDF, ou pelo menos não é o meio de um objeto inteiro. Se faltam as primeiras linhas deste, o começo cai
/// dentro do de antes, e o fim dele está entre ali e o primeiro objeto.
fn pode_comecar(b: &[u8], lido: &Varrido, comeco: usize, primeiro: usize) -> bool {
    let antes = |i: usize| lido.achados[..lido.achados.partition_point(|a| a.lugar < i)].last();
    let dentro = |a: &Achado| a.fluxo.as_ref().map_or_else(|| memmem::find(&b[a.lugar..comeco], b"endobj").is_none() && !a.estrago, |f| f.onde.end > comeco && f.dito == Some(f.onde.len()));
    acaba_outro(b, comeco) || antes(comeco).is_some_and(|a| !dentro(a)) || antes(primeiro).is_some_and(|a| e_do_tipo(&a.objeto, b"XRef") || fim_marcado(lido, primeiro) > a.lugar)
}

/// O fim do arquivo diz onde está o índice, e lá há um.
pub fn aponta_um_indice(b: &[u8], lido: &Varrido) -> bool {
    let comeco = lido.comecos.first().copied().unwrap_or(0);
    onde_diz_o_fim(b).is_some_and(|i| e_indice(b, i) || e_indice(b, i.saturating_add(comeco)))
}

fn onde_diz_o_fim(b: &[u8]) -> Option<usize> {
    let p = memmem::rfind(b, b"startxref")?;
    Some(numero(&b[p + 9..]))
}

fn numero(b: &[u8]) -> usize {
    b.iter().skip_while(|c| separa(**c)).take_while(|c| c.is_ascii_digit()).fold(0usize, |n, c| n.saturating_mul(10).saturating_add(usize::from(c - b'0')))
}

fn e_indice(b: &[u8], i: usize) -> bool {
    let resto = b.get(i..).unwrap_or(&[]);
    let resto = &resto[resto.iter().take(40).take_while(|c| separa(**c)).count()..];
    resto.starts_with(b"xref") || resto.iter().take(20).position(|c| *c == b'o').is_some_and(|p| resto[p..].starts_with(b"obj"))
}

/// O que começa em `c` é a continuação do que vem antes: o fim dele aponta um índice contando desde o começo do arquivo.
fn continua(b: &[u8], c: usize) -> bool {
    let Some(numero) = onde_diz_o_fim(&b[c..]) else { return false };
    numero >= c && e_indice(b, numero) && !e_indice(b, c.saturating_add(numero))
}
