//! As letras da página como a pessoa as escolhe, cada uma ligada ao que está escrito no PDF.

use super::geometria::{tamanho, Caixa, Matriz, Ponto};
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
    /// O ponto em que ela se apoia, e para onde a linha corre, em radianos, como os ponteiros do relógio.
    pub origem: Ponto,
    pub angulo: f64,
    pub invisivel: bool,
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
        origem: l.origem,
        angulo: l.angulo,
        invisivel: l.invisivel,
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

/// As letras de uma página que virou imagem, montadas com o que se sabe do lugar delas, e a posição de cada uma na lista.
/// Ficam de fora a que está inclinada e a que não tem tinta.
pub fn so_pelo_lugar(letras: &[NaTela]) -> (Vec<Glifo>, Vec<usize>) {
    let (mut glifos, mut quais) = (Vec::<Glifo>::new(), Vec::new());
    // Onde acabou a letra de antes, ao longo da linha e de través.
    let mut antes: Option<(Ponto, f64, f64)> = None;
    for (i, l) in letras.iter().enumerate() {
        let quartos = l.angulo / std::f64::consts::FRAC_PI_2;
        if l.suposta || l.invisivel || (quartos - quartos.round()).abs() > 0.01 {
            antes = None;
            continue;
        }
        let d: Ponto = [[1.0, 0.0], [0.0, -1.0], [-1.0, 0.0], [0.0, 1.0]][(quartos.round() as i64).rem_euclid(4) as usize];
        let regua = |p: Ponto| [p[0] * d[0] + p[1] * d[1], p[1] * d[0] - p[0] * d[1]];
        let cantos = l.quadro.cantos().map(regua);
        let q = Caixa::de(cantos).expect("tem quatro cantos");
        let [u, v] = regua(l.origem);
        // De algumas letras o PDFium só dá a caixa em que qualquer uma delas cabe: vale até onde começa a seguinte.
        let ini = if (q.x1..q.x2).contains(&u) { u } else { q.x1 };
        let da_seguinte = letras.get(i + 1).filter(|s| !s.suposta && s.angulo == l.angulo).map(|s| regua(s.origem)).filter(|s| (s[1] - v).abs() < 0.1 && s[0] > ini && s[0] < q.x2);
        let fim = da_seguinte.map_or(q.x2, |s| s[0]);
        let corpo = (q.y2 - q.y1) / 1.2;
        if !(corpo > 0.1 && fim > ini && corpo.is_finite()) {
            antes = None;
            continue;
        }
        let v = if (q.y1..=q.y2).contains(&v) { v } else { q.y1 };
        let novo = !antes.is_some_and(|(da, ua, va)| da == d && (va - v).abs() < 0.1 * corpo && (ini - ua).abs() < 0.5 * corpo);
        antes = Some((d, fim, v));
        glifos.push(Glifo {
            m: Matriz([corpo * d[0], corpo * d[1], -corpo * d[1], corpo * d[0], ini * d[0] - v * d[1], ini * d[1] + v * d[0]]),
            avanco: (fim - ini) / corpo,
            alto: (q.y2 - v) / corpo,
            pe: (q.y1 - v) / corpo,
            espaco: l.sinal.is_whitespace(),
            novo,
            invisivel: false,
            fora: false,
            letra: (0, 0),
            codigo: 0,
        });
        quais.push(i);
    }
    (glifos, quais)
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
