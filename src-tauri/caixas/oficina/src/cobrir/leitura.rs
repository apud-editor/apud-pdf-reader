//! As letras da página como a pessoa as escolhe, cada uma ligada ao que está escrito no PDF.

use super::geometria::{tamanho, Caixa};
use super::pagina::{olhar, Banca, Duvida, Glifo, Olhada};
use crate::inteiro::Inteiro;
use crate::pdfium::{LetraLida, Motor, Pdf};
use lopdf::ObjectId;
use std::collections::HashMap;

/// Até onde o PDFium e este programa podem discordar do lugar de uma letra, em tamanhos dela.
const LONGE: f64 = 0.15;

pub struct NaTela {
    pub sinal: char,
    /// Um espaço ou um fim de linha que não está escrito no PDF.
    pub suposta: bool,
    pub quadro: Caixa,
    pub glifo: Option<usize>,
}

pub struct Lida {
    pub letras: Vec<NaTela>,
    /// O que está escrito, quando se entende a página inteira. Senão ela só pode virar imagem.
    pub olhada: Result<Olhada, Duvida>,
}

/// `pdf` e `base` são o mesmo arquivo, aberto nos dois motores.
pub fn ler(motor: &Motor, pdf: &Pdf, base: &Inteiro, banca: &mut Banca, indice: usize) -> Lida {
    let lidas = pdf.pagina(indice).and_then(|p| p.letras_lidas()).unwrap_or_default();
    let mut olhada = olhar(motor, base, banca, indice);
    let glifos = olhada.as_ref().map_or(&[][..], |o| &o.glifos[..]);
    let pares = casar(&lidas, glifos);
    let figuras = olhada.as_ref().map_or(&[][..], |o| &o.figuras[..]);
    let letras: Vec<NaTela> = lidas.iter().zip(&pares).filter(|(_, par)| !par.is_some_and(|g| esconde(&glifos[g], figuras))).map(|(l, par)| NaTela {
        sinal: l.sinal,
        suposta: l.suposta,
        quadro: par.map_or_else(|| Caixa::from(l.quadro), |g| glifos[g].quadro().caixa()),
        glifo: *par,
    }).collect();
    // O PDFium leu uma letra onde aqui não há nenhuma: um dos dois entendeu errado.
    if olhada.is_ok() && letras.iter().any(|l| !l.suposta && l.glifo.is_none()) {
        olhada = Err(Duvida("as letras não estão onde deviam"));
    }
    Lida { letras, olhada }
}

/// Está no arquivo e ninguém vê: fora da folha, ou sem tinta e sem uma foto por baixo que a explique. Sai de toda cópia, e
/// a pessoa não precisa escolher.
pub fn esconde(g: &Glifo, figuras: &[Caixa]) -> bool {
    g.fora || g.invisivel && !figuras.iter().any(|f| f.toca(&g.quadro().caixa()))
}

fn casar(lidas: &[LetraLida], glifos: &[Glifo]) -> Vec<Option<usize>> {
    const LADO: f64 = 4.0;
    let casa = |p: [f64; 2]| ((p[0] / LADO).floor() as i64, (p[1] / LADO).floor() as i64);
    let mut casas: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (i, g) in glifos.iter().enumerate() {
        casas.entry(casa(g.origem())).or_default().push(i);
    }
    let longe = |i: usize, l: &LetraLida| {
        let (g, o) = (&glifos[i], glifos[i].origem());
        tamanho([o[0] - l.origem[0], o[1] - l.origem[1]]) / tamanho(g.m.vetor([0.0, 1.0])).max(1e-6)
    };
    let mut seguinte = 0;
    lidas.iter().map(|l| {
        if l.suposta || !l.origem.iter().all(|n| n.is_finite()) {
            return None;
        }
        // Quase sempre as duas listas andam juntas.
        if seguinte < glifos.len() && longe(seguinte, l) < 0.02 {
            seguinte += 1;
            return Some(seguinte - 1);
        }
        let (x, y) = casa(l.origem);
        let perto = (x - 1..=x + 1).flat_map(|x| (y - 1..=y + 1).map(move |y| (x, y))).filter_map(|c| casas.get(&c)).flatten();
        let melhor = perto.map(|&i| (i, longe(i, l))).min_by(|a, b| a.1.total_cmp(&b.1)).filter(|m| m.1 < LONGE)?.0;
        seguinte = melhor + 1;
        Some(melhor)
    }).collect()
}

/// De cada letra do PDF que a página usa, os códigos, na ordem em que aparecem.
pub type Usados = Vec<(ObjectId, Vec<u32>)>;

/// `fica` diz quais letras continuam.
pub fn usados(glifos: &[Glifo], fica: impl Fn(usize) -> bool) -> Usados {
    let (mut saida, mut lugares, mut vistos) = (Usados::new(), HashMap::new(), std::collections::HashSet::new());
    for (i, g) in glifos.iter().enumerate() {
        // Uma letra de que nada fica continua na lista, sem códigos.
        let lugar = *lugares.entry(g.letra).or_insert_with(|| {
            saida.push((g.letra, Vec::new()));
            saida.len() - 1
        });
        if fica(i) && vistos.insert((g.letra, g.codigo)) {
            saida[lugar].1.push(g.codigo);
        }
    }
    saida
}
