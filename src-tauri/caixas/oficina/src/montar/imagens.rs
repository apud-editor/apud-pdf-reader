//! Uma assinatura posta na página (src/ferramentas/assinar). É uma cor só, com uma máscara que diz quanto ela cobre em
//! cada ponto: a mesma coisa que a tela desenha. Vai no desenho da página, e não como anotação, que se tira com um clique.

use super::copia::Objetos;
use super::{conteudo, debaixo};
use crate::falha::{Falha, Motivo};
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{write::ZlibEncoder, Compression};
use lopdf::{dictionary, Object, ObjectId, Stream};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::io::Write;

/// Uma assinatura não precisa de mais, e um pedido errado não pode encher a memória.
const MAIOR_LADO: u32 = 4000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Imagem {
    pub cor: [u8; 3],
    pub largura: u32,
    pub altura: u32,
    /// Quanto a cor cobre em cada ponto, de 0 a 255, do alto para baixo. No pedido, vem em base64.
    #[serde(serialize_with = "em_base64", deserialize_with = "de_base64")]
    pub alfa: Vec<u8>,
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

pub fn conferir(imagens: &[Imagem], desenhos: &[Desenho], paginas: usize) -> Result<(), Falha> {
    let errado = |o_que: &str| Err(Falha::nova(Motivo::PedidoErrado, o_que));
    let lado = 1..=MAIOR_LADO;
    if imagens.iter().any(|i| !lado.contains(&i.largura) || !lado.contains(&i.altura) || i.alfa.len() != i.largura as usize * i.altura as usize) {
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

/// Um ponto da cor, esticado, com a máscara por cima.
fn por(novos: &mut Objetos, i: &Imagem) -> Result<ObjectId, Falha> {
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
    let mut ponto = imagem(1, 1, "DeviceRGB");
    ponto.set("SMask", mascara);
    Ok(novos.por_repetivel(Stream::new(ponto, i.cor.to_vec())))
}
