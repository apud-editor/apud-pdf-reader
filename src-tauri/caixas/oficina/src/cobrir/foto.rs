//! Quando uma página não dá para limpar com certeza, ela vira uma imagem, já com as tarjas pintadas nela. Some tudo o que
//! não é ponto: o texto, as letras, o que estivesse por baixo.

use super::figuras::{apertada, CINZA_DA_TARJA};
use super::geometria::{Caixa, Matriz, Tarja};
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

pub fn fotografar(pdf: &Pdf, indice: usize, folha: Caixa, giro: i64, tarjas: &[Tarja]) -> Result<Foto, Falha> {
    let (largura, altura) = pdf.tamanho(indice);
    let escala = (NITIDEZ / 72.0).min(MAIOR_LADO / largura.max(altura).max(1.0));
    let medidas = (((largura * escala).round() as i32).max(1), ((altura * escala).round() as i32).max(1));
    let desenho = pdf.desenho_inteiro(indice, medidas)?.ok_or_else(|| Falha::nova(Motivo::Outro, "a página não se desenhou"))?;
    let (l, a) = (medidas.0 as usize, medidas.1 as usize);
    let mut pontos: Vec<u8> = desenho.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
    let lugar = da_tela(folha, giro);
    // Um ponto a mais de cada lado: na beira, a tinta da letra passa um pouco do quadro dela.
    let tarjas: Vec<Tarja> = tarjas.iter().map(|t| t.folgada(1.5 / escala)).collect();
    pintar(&mut pontos, (l, a), lugar, &tarjas);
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
    Ok(Foto { figura: Stream::new(d, conteudo), lugar })
}

fn pintar(pontos: &mut [u8], (l, a): (usize, usize), lugar: Matriz, tarjas: &[Tarja]) {
    // Do ponto da imagem, contado do alto, à página.
    let da_imagem = Matriz([1.0 / l as f64, 0.0, 0.0, -1.0 / a as f64, 0.0, 1.0]).depois(lugar);
    let Some(volta) = da_imagem.inversa() else { return };
    for t in tarjas {
        let Some(c) = Caixa::de(t.cantos().map(|p| volta.ponto(p))) else { continue };
        let ate = |n: f64, fim: usize| (n.max(0.0) as usize).min(fim);
        for y in ate(c.y1.floor(), a)..ate(c.y2.ceil(), a) {
            for x in ate(c.x1.floor(), l)..ate(c.x2.ceil(), l) {
                if t.tem(da_imagem.ponto([x as f64 + 0.5, y as f64 + 0.5])) {
                    pontos[(y * l + x) * 3..][..3].fill(CINZA_DA_TARJA);
                }
            }
        }
    }
}
