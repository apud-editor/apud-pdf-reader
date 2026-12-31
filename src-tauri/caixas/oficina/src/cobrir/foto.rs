//! Quando uma página não dá para limpar com certeza, ela vira uma imagem, já com as tarjas pintadas nela. Some tudo o que
//! não é ponto: o texto, as letras, o que estivesse por baixo.

use super::figuras::{apertada, CINZA_DA_TARJA};
use super::geometria::{Caixa, Matriz, Ponto, Tarja};
use crate::conferir::medidas;
use crate::falha::{Falha, Motivo};
use crate::pdfium::Pdf;
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use lopdf::{Dictionary, Object, Stream};

/// Pontos por polegada: o bastante para ler e imprimir.
const NITIDEZ: f64 = 200.0;
const MAIOR_LADO: f64 = 6000.0;

pub struct Foto {
    pub figura: Stream,
    /// Do quadrado de lado 1 à página.
    pub lugar: Matriz,
}

/// Onde fica, na página, cada ponto do que se vê na tela. `giro`: quanto a página se vira para se ler, em graus.
pub fn da_tela(folha: Caixa, giro: i64) -> Matriz {
    let (l, a) = (folha.x2 - folha.x1, folha.y2 - folha.y1);
    Matriz(match giro.rem_euclid(360) {
        90 => [0.0, a, -l, 0.0, folha.x2, folha.y1],
        180 => [-l, 0.0, 0.0, -a, folha.x2, folha.y2],
        270 => [0.0, -a, l, 0.0, folha.x1, folha.y2],
        _ => [l, 0.0, 0.0, a, folha.x1, folha.y1],
    })
}

/// Quantos pontos tem o lado maior da foto de uma página.
pub fn lado(pdf: &Pdf, indice: usize) -> f64 {
    let (largura, altura) = pdf.tamanho(indice);
    (largura.max(altura) * NITIDEZ / 72.0).min(MAIOR_LADO)
}

/// A página desenhada, em que ainda se mexe.
pub struct Chapa {
    /// Quatro bytes por ponto, linha por linha, do alto.
    pontos: Vec<u8>,
    pub medidas: (i32, i32),
    escala: f64,
    lugar: Matriz,
    /// De um ponto da imagem à página, e a volta.
    da_imagem: Matriz,
    volta: Matriz,
}

impl Chapa {
    pub fn nova(pdf: &Pdf, indice: usize, folha: Caixa, giro: i64) -> Result<Self, Falha> {
        Self::da_pagina(pdf, indice, folha, giro, true)
    }

    /// `com_anotacoes`: também os comentários e os campos.
    pub fn da_pagina(pdf: &Pdf, indice: usize, folha: Caixa, giro: i64, com_anotacoes: bool) -> Result<Self, Falha> {
        let (largura, altura) = pdf.tamanho(indice);
        let escala = lado(pdf, indice) / largura.max(altura).max(1.0);
        let medidas = medidas((largura, altura), lado(pdf, indice));
        let ruim = || Falha::nova(Motivo::Outro, "a página não se desenhou");
        let pontos = if com_anotacoes { pdf.desenho_inteiro(indice, medidas)? } else { pdf.desenho(indice, medidas, false)? }.ok_or_else(ruim)?;
        let lugar = da_tela(folha, giro);
        let da_imagem = Matriz([1.0 / f64::from(medidas.0), 0.0, 0.0, -1.0 / f64::from(medidas.1), 0.0, 1.0]).depois(lugar);
        Ok(Self { pontos, medidas, escala, lugar, da_imagem, volta: da_imagem.inversa().ok_or_else(ruim)? })
    }

    pub fn cor(&self, x: i32, y: i32) -> [u8; 3] {
        let i = (y * self.medidas.0 + x) as usize * 4;
        [self.pontos[i], self.pontos[i + 1], self.pontos[i + 2]]
    }

    pub fn por(&mut self, x: i32, y: i32, cor: [u8; 3]) {
        let i = (y * self.medidas.0 + x) as usize * 4;
        self.pontos[i..i + 3].copy_from_slice(&cor);
    }

    /// Quantos pontos da imagem se anda, para andar isto na página.
    pub fn andar(&self, anda: Ponto) -> Ponto {
        self.volta.vetor(anda)
    }

    /// O pedaço da imagem em que este quadro cabe: x, y, largura e altura.
    pub fn pedaco(&self, t: &Tarja) -> [i32; 4] {
        let c = Tarja { m: t.m.depois(self.volta) }.caixa();
        let ate = |n: f64, fim: i32| (n.max(0.0) as i32).min(fim);
        let (x, y) = (ate(c.x1.floor(), self.medidas.0), ate(c.y1.floor(), self.medidas.1));
        [x, y, ate(c.x2.ceil(), self.medidas.0) - x, ate(c.y2.ceil(), self.medidas.1) - y]
    }

    /// Os pontos da imagem que caem neste quadro.
    pub fn dentro(&self, t: &Tarja) -> Vec<(i32, i32)> {
        let Some(volta) = t.m.inversa() else { return Vec::new() };
        let m = self.da_imagem.depois(volta);
        let [x, y, l, a] = self.pedaco(t);
        (y..y + a).flat_map(|y| (x..x + l).map(move |x| (x, y))).filter(|(x, y)| {
            let [u, v] = m.ponto([f64::from(*x) + 0.5, f64::from(*y) + 0.5]);
            (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v)
        }).collect()
    }

    /// Com um ponto a mais de cada lado: na beira, a tinta da letra passa um pouco do quadro dela.
    pub fn tapar(&mut self, tarjas: &[Tarja]) {
        for t in tarjas {
            for (x, y) in self.dentro(&t.folgada(1.5 / self.escala)) {
                self.por(x, y, [CINZA_DA_TARJA; 3]);
            }
        }
    }

    pub fn revelar(self) -> Result<Foto, Falha> {
        let (l, a) = (self.medidas.0 as usize, self.medidas.1 as usize);
        let mut pontos: Vec<u8> = self.pontos.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
        let cinza = pontos.chunks_exact(3).all(|p| p[0] == p[1] && p[1] == p[2]);
        if cinza {
            pontos = pontos.chunks_exact(3).map(|p| p[0]).collect();
        }
        let cores = if cinza { 1 } else { 3 };
        let mut d = Dictionary::new();
        for (chave, nome) in [("Type", "XObject"), ("Subtype", "Image"), ("ColorSpace", if cinza { "DeviceGray" } else { "DeviceRGB" })] {
            d.set(chave, Object::Name(nome.into()));
        }
        d.set("Width", l as i64);
        d.set("Height", a as i64);
        d.set("BitsPerComponent", 8);
        let mut jpeg = Vec::new();
        let mut escritor = Encoder::new(&mut jpeg, 88);
        escritor.set_sampling_factor(SamplingFactor::F_1_1);
        escritor.set_optimized_huffman_tables(true);
        escritor.encode(&pontos, l as u16, a as u16, if cinza { ColorType::Luma } else { ColorType::Rgb }).map_err(|_| Falha::nova(Motivo::Outro, "a página não virou foto"))?;
        let (sem_perda, parametros) = apertada(&pontos, l * cores, cores, 8);
        // Uma página de texto fica menor sem perda, e uma foto, com ela.
        let conteudo = if sem_perda.len() <= jpeg.len() {
            d.set("Filter", Object::Name(b"FlateDecode".to_vec()));
            if let Some(p) = parametros {
                d.set("DecodeParms", p);
            }
            sem_perda
        } else {
            d.set("Filter", Object::Name(b"DCTDecode".to_vec()));
            jpeg
        };
        Ok(Foto { figura: Stream::new(d, conteudo), lugar: self.lugar })
    }
}
