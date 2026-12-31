//! Uma assinatura posta na página (src/ferramentas/assinar). É uma cor só, com uma máscara que diz quanto ela cobre em
//! cada ponto: a mesma coisa que a tela desenha. Vai no desenho da página, e não como anotação, que se tira com um clique.

use super::copia::Objetos;
use super::{conteudo, debaixo};
use crate::falha::{Falha, Motivo};
use crate::imagens_em_pdf::comprimir;
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{write::ZlibEncoder, Compression};
use jpeg_encoder::{ColorType, Encoder};
use lopdf::{dictionary, Object, ObjectId, Stream};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::io::Write;

/// Uma assinatura não precisa de mais, e um pedido errado não pode encher a memória.
const MAIOR_LADO: u32 = 4000;
/// Uma imagem colorida maior que isto, em bytes, deve ser uma foto.
const PESA: usize = 200_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Imagem {
    pub cor: [u8; 3],
    pub largura: u32,
    pub altura: u32,
    /// Quanto a cor cobre em cada ponto, de 0 a 255, do alto para baixo. No pedido, vem em base64.
    #[serde(serialize_with = "em_base64", deserialize_with = "de_base64")]
    pub alfa: Vec<u8>,
    /// Quando ela tem mais de uma cor: a de cada ponto, em vermelho, verde e azul, na mesma ordem. Aí `cor` não vale.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "talvez_em_base64", deserialize_with = "talvez_de_base64")]
    pub cores: Option<Vec<u8>>,
}

/// Uma das imagens numa página. Onde ela fica é conta da tela, a mesma da prévia (src/ferramentas/assinar/conta.ts).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Desenho {
    /// O lugar da página no PDF novo, a partir de 1.
    pub pagina: u32,
    /// A posição na lista das imagens.
    pub imagem: usize,
    /// O canto de baixo, à esquerda de quem vê a página em pé, em pontos do PDF.
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
    /// Para onde a imagem corre, em graus, no sentido contrário ao do relógio.
    pub giro: u16,
}

impl Desenho {
    /// A conta que estica a imagem no lugar dela, com o zero em `(x, y)`.
    pub fn conta(&self, x: f64, y: f64) -> String {
        let ((seno, cosseno), l, a) = (self.rumo(), self.largura, self.altura);
        format!("{:.3} {:.3} {:.3} {:.3} {:.3} {:.3}", cosseno * l, seno * l, -seno * a, cosseno * a, self.x - x, self.y - y)
    }

    /// O seno e o cosseno do giro.
    pub const fn rumo(&self) -> (f64, f64) {
        match self.giro % 360 {
            0 => (0.0, 1.0),
            90 => (1.0, 0.0),
            180 => (0.0, -1.0),
            _ => (-1.0, 0.0),
        }
    }
}

fn em_base64<S: Serializer>(bytes: &[u8], para: S) -> Result<S::Ok, S::Error> {
    para.serialize_str(&STANDARD.encode(bytes))
}

fn de_base64<'de, D: Deserializer<'de>>(de: D) -> Result<Vec<u8>, D::Error> {
    STANDARD.decode(String::deserialize(de)?).map_err(serde::de::Error::custom)
}

fn talvez_em_base64<S: Serializer>(bytes: &Option<Vec<u8>>, para: S) -> Result<S::Ok, S::Error> {
    em_base64(bytes.as_deref().unwrap_or_default(), para)
}

fn talvez_de_base64<'de, D: Deserializer<'de>>(de: D) -> Result<Option<Vec<u8>>, D::Error> {
    de_base64(de).map(Some)
}

impl Imagem {
    pub fn tem_medida(&self) -> bool {
        let lado = 1..=MAIOR_LADO;
        let pontos = self.largura as usize * self.altura as usize;
        lado.contains(&self.largura) && lado.contains(&self.altura) && self.alfa.len() == pontos && self.cores.as_ref().is_none_or(|c| c.len() == 3 * pontos)
    }
}

pub fn conferir(imagens: &[Imagem], desenhos: &[Desenho], paginas: usize) -> Result<(), Falha> {
    let errado = |o_que: &str| Err(Falha::nova(Motivo::PedidoErrado, o_que));
    if !imagens.iter().all(Imagem::tem_medida) {
        return errado("imagem fora de medida");
    }
    let cabe = |n: f64| n.is_finite() && n.abs() < 1e6;
    let serve = |d: &Desenho| {
        (1..=paginas).contains(&(d.pagina as usize)) && d.imagem < imagens.len() && d.giro % 90 == 0 && [d.x, d.y, d.largura, d.altura].into_iter().all(cabe) && d.largura > 0.0 && d.altura > 0.0
    };
    if desenhos.iter().all(serve) { Ok(()) } else { errado("desenho fora da página") }
}

/// Cada imagem entra uma vez no arquivo, mesmo que apareça em todas as páginas. `refaz`: quem abre o PDF redesenha os campos.
pub fn desenhar(novos: &mut Objetos, paginas: &[ObjectId], imagens: &[Imagem], desenhos: &[Desenho], refaz: bool) -> Result<(), Falha> {
    conferir(imagens, desenhos, paginas.len())?;
    let postas = imagens.iter().map(|i| por(novos, i)).collect::<Result<Vec<_>, _>>()?;
    debaixo::soltar_campos(novos, paginas, imagens, desenhos, &postas, refaz);
    for d in desenhos {
        // O "Alt" é o que o leitor de tela diz no lugar do desenho.
        let por_cima = format!("/Span <</Alt (Assinatura)>> BDC {} cm {{0}} Do EMC", d.conta(0.0, 0.0));
        conteudo::estampar(novos, paginas[d.pagina as usize - 1], &por_cima, &[("XObject", "Assinatura", postas[d.imagem])]);
    }
    Ok(())
}

/// As cores, com a máscara por cima. De uma cor só, é um ponto dela, esticado.
pub fn por(novos: &mut Objetos, i: &Imagem) -> Result<ObjectId, Falha> {
    let imagem = |largura: u32, altura: u32, espaco: &str| {
        dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(largura), "Height" => i64::from(altura),
            "ColorSpace" => Object::Name(espaco.into()), "BitsPerComponent" => 8
        }
    };
    let falhou = |e: std::io::Error| Falha::nova(Motivo::Outro, e.to_string());
    let mut fechado = ZlibEncoder::new(Vec::new(), Compression::best());
    fechado.write_all(&i.alfa).map_err(falhou)?;
    let mut mascara = imagem(i.largura, i.altura, "DeviceGray");
    mascara.set("Filter", Object::Name(b"FlateDecode".to_vec()));
    let mascara = novos.por_repetivel(Stream::new(mascara, fechado.finish().map_err(falhou)?));
    let Some(cores) = &i.cores else {
        let mut ponto = imagem(1, 1, "DeviceRGB");
        ponto.set("SMask", mascara);
        return Ok(novos.por_repetivel(Stream::new(ponto, i.cor.to_vec())));
    };
    let mut colorida = imagem(i.largura, i.altura, "DeviceRGB");
    colorida.set("SMask", mascara);
    let sem_perda = comprimir(cores, i.largura as usize * 3)?;
    // Um desenho encolhe bem assim, e fica exato. Uma foto, não: ela vai em JPEG.
    let foto = if sem_perda.len() > PESA { em_jpeg(cores, i.largura as u16, i.altura as u16).filter(|j| j.len() < sem_perda.len() / 2) } else { None };
    let dados = match foto {
        Some(jpeg) => {
            colorida.set("Filter", Object::Name(b"DCTDecode".to_vec()));
            jpeg
        }
        None => {
            colorida.set("Filter", Object::Name(b"FlateDecode".to_vec()));
            colorida.set("DecodeParms", dictionary! { "Predictor" => 12, "Colors" => 3, "BitsPerComponent" => 8, "Columns" => i64::from(i.largura) });
            sem_perda
        }
    };
    Ok(novos.por_repetivel(Stream::new(colorida, dados)))
}

fn em_jpeg(cores: &[u8], largura: u16, altura: u16) -> Option<Vec<u8>> {
    let mut jpeg = Vec::new();
    let mut escritor = Encoder::new(&mut jpeg, 90);
    escritor.set_optimized_huffman_tables(true);
    escritor.encode(cores, largura, altura, ColorType::Rgb).ok()?;
    Some(jpeg)
}
