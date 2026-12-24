//! A página como a pessoa a vê: onde fica o topo e a margem, mesmo quando ela está girada no arquivo.

use crate::documento::Documento;
use crate::{ler, Quadro};
use lopdf::Dictionary;

pub struct Folha {
    /// O pedaço da página que aparece, em pontos do PDF.
    caixa: Quadro,
    /// Quanto se gira, no sentido do relógio, para mostrar: 0, 90, 180 ou 270.
    pub giro: i64,
}

impl Folha {
    pub fn de(doc: &Documento, pagina: &Dictionary) -> Self {
        let caixa = |chave| ler::um_quadro(doc, doc.herdado(pagina, chave));
        let inteira = caixa("MediaBox").unwrap_or(Quadro { x1: 0.0, y1: 0.0, x2: 612.0, y2: 792.0 });
        let caixa = caixa("CropBox")
            .map(|c| Quadro { x1: c.x1.max(inteira.x1), y1: c.y1.max(inteira.y1), x2: c.x2.min(inteira.x2), y2: c.y2.min(inteira.y2) })
            .filter(|c| c.x1 < c.x2 && c.y1 < c.y2)
            .unwrap_or(inteira);
        let giro = doc.herdado(pagina, "Rotate").and_then(|o| o.as_i64().ok()).unwrap_or(0).rem_euclid(360);
        Self { caixa, giro: if giro % 90 == 0 { giro } else { 0 } }
    }

    /// Do lugar na tela (a partir do canto de cima, à esquerda) para o lugar no PDF.
    fn ponto(&self, x: f64, y: f64) -> (f64, f64) {
        let c = &self.caixa;
        match self.giro {
            90 => (c.x1 + y, c.y1 + x),
            180 => (c.x2 - x, c.y1 + y),
            270 => (c.x2 - y, c.y2 - x),
            _ => (c.x1 + x, c.y2 - y),
        }
    }

    fn na_tela(&self, (px, py): (f64, f64)) -> (f64, f64) {
        let c = &self.caixa;
        match self.giro {
            90 => (py - c.y1, px - c.x1),
            180 => (c.x2 - px, py - c.y1),
            270 => (c.y2 - py, c.x2 - px),
            _ => (px - c.x1, c.y2 - py),
        }
    }

    /// Um quadrado de `lado` pontos, com o canto de cima, à esquerda, em (x, y) da tela.
    pub fn quadrado(&self, x: f64, y: f64, lado: f64) -> Quadro {
        let (a, b) = (self.ponto(x, y), self.ponto(x + lado, y + lado));
        Quadro {
            x1: ler::arredondar(a.0.min(b.0)),
            y1: ler::arredondar(a.1.min(b.1)),
            x2: ler::arredondar(a.0.max(b.0)),
            y2: ler::arredondar(a.1.max(b.1)),
        }
    }

    /// A que altura da tela o quadro começa.
    pub fn topo(&self, q: &Quadro) -> f64 {
        self.na_tela((q.x1, q.y1)).1.min(self.na_tela((q.x2, q.y2)).1)
    }

    /// A esquerda, o alto, a largura e a altura do quadro, como a pessoa o vê.
    pub fn como_se_ve(&self, q: &Quadro) -> [f64; 4] {
        let (a, b) = (self.na_tela((q.x1, q.y1)), self.na_tela((q.x2, q.y2)));
        [a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs()]
    }

    pub fn altura(&self) -> f64 {
        let c = &self.caixa;
        if self.giro % 180 == 0 { c.y2 - c.y1 } else { c.x2 - c.x1 }
    }

    pub fn largura(&self) -> f64 {
        let c = &self.caixa;
        if self.giro % 180 == 0 { c.x2 - c.x1 } else { c.y2 - c.y1 }
    }
}

/// Os quatro cantos de uma linha, para quem a lê: em cima à esquerda, em cima à direita, embaixo à esquerda, embaixo à
/// direita. `giro` é quanto se gira a página para o texto ficar em pé.
pub fn cantos(q: &Quadro, giro: i64) -> [(f64, f64); 4] {
    let (a, b, c, d) = ((q.x1, q.y2), (q.x2, q.y2), (q.x1, q.y1), (q.x2, q.y1));
    match giro {
        90 => [c, a, d, b],
        180 => [d, c, b, a],
        270 => [b, d, a, c],
        _ => [a, b, c, d],
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    const CAIXA: Quadro = Quadro { x1: 10.0, y1: 20.0, x2: 110.0, y2: 220.0 };

    #[test]
    fn o_canto_de_cima_a_esquerda_em_cada_giro() {
        for (giro, x1, y1) in [(0, 10.0, 210.0), (90, 10.0, 20.0), (180, 100.0, 20.0), (270, 100.0, 210.0)] {
            let folha = Folha { caixa: CAIXA, giro };
            assert_eq!(folha.quadrado(0.0, 0.0, 10.0), Quadro { x1, y1, x2: x1 + 10.0, y2: y1 + 10.0 }, "{giro}");
        }
    }

    #[test]
    fn os_cantos_seguem_a_leitura() {
        let q = Quadro { x1: 30.0, y1: 40.0, x2: 50.0, y2: 100.0 };
        for (giro, certos) in [
            (0, [(30.0, 100.0), (50.0, 100.0), (30.0, 40.0), (50.0, 40.0)]),
            (90, [(30.0, 40.0), (30.0, 100.0), (50.0, 40.0), (50.0, 100.0)]),
            (180, [(50.0, 40.0), (30.0, 40.0), (50.0, 100.0), (30.0, 100.0)]),
            (270, [(50.0, 100.0), (50.0, 40.0), (30.0, 100.0), (30.0, 40.0)]),
        ] {
            assert_eq!(super::cantos(&q, giro), certos, "{giro}");
        }
    }
}
