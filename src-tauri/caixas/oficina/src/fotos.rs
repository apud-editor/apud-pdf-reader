//! As fotos de um PDF: quais se sabe refazer sem errar a cor, e como. As outras ficam como estão: em CMYK, em JPEG 2000,
//! em preto e branco puro, com poucas cores contadas, com transparência presa a elas.

use crate::inteiro::Inteiro;
use crate::onde::{onde, Aparece};
use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeSet, HashSet};
use zune_jpeg::zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
use zune_jpeg::JpegDecoder;

/// Uma figura menor que isto não pesa: não vale mexer.
const PEQUENA: usize = 4096;
/// Abertas na memória. Uma maior só aparece em arquivo forjado, ou num mapa que não se quer borrar.
const PONTOS_DEMAIS: u64 = 200_000_000;
/// Com menos cores que isto é um desenho, e um desenho sai sujo de um JPEG.
const POUCAS_CORES: usize = 256;

#[derive(Debug, Clone)]
pub struct Foto {
    pub id: ObjectId,
    pub largura: u32,
    pub altura: u32,
    /// 1 é cinza, 3 é colorida.
    pub cores: u8,
    /// Já é um JPEG.
    jpeg: bool,
    pub aparece: Option<Aparece>,
    /// As que se montam do mesmo jeito. Se uma sair errada, nenhuma igual a ela se refaz.
    pub especie: String,
}

impl Foto {
    /// Quanta memória ela ocupa aberta.
    pub fn aberta(&self) -> usize {
        self.largura as usize * self.altura as usize * usize::from(self.cores)
    }
}

pub fn fotos(pdf: &Inteiro) -> Vec<Foto> {
    // O que serve de transparência para outra não é foto: um JPEG sujaria a borda.
    let mascaras: BTreeSet<ObjectId> = pdf
        .objetos()
        .values()
        .filter_map(|o| o.as_stream().ok())
        .flat_map(|s| [b"SMask".as_slice(), b"Mask"].into_iter().filter_map(|c| s.dict.get(c).ok()?.as_reference().ok()))
        .collect();
    let mut achadas: Vec<Foto> = pdf
        .objetos()
        .iter()
        .filter(|(id, _)| !mascaras.contains(id))
        .filter_map(|(id, o)| uma(pdf, *id, o.as_stream().ok()?))
        .collect();
    if !achadas.is_empty() {
        let lugares = onde(pdf);
        achadas.iter_mut().for_each(|f| f.aparece = lugares.get(&f.id).copied());
    }
    achadas
}

fn uma(pdf: &Inteiro, id: ObjectId, s: &Stream) -> Option<Foto> {
    let d = &s.dict;
    let sim = |chave: &str| matches!(pdf.campo(d, chave), Some(Object::Boolean(true)));
    if d.get(b"Subtype").and_then(Object::as_name).ok()? != b"Image" || s.content.len() < PEQUENA || sim("ImageMask") {
        return None;
    }
    // Uma cor marcada como transparente deixaria de bater; e o que diz como ler o JPEG não vale para o novo.
    let presa = matches!(pdf.campo(d, "Mask"), Some(Object::Array(_)))
        || ["SMaskInData", "Alternates", "OPI"].iter().any(|c| d.has(c.as_bytes()))
        || pdf.dicionario(d, "SMask").is_some_and(|m| m.has(b"Matte"));
    if presa {
        return None;
    }
    let lado = |chave| u32::try_from(pdf.campo(d, chave)?.as_i64().ok()?).ok().filter(|n| (1..=65_000).contains(n));
    let (largura, altura) = (lado("Width")?, lado("Height")?);
    if u64::from(largura) * u64::from(altura) > PONTOS_DEMAIS {
        return None;
    }
    let (cores, espaco) = cores(pdf, pdf.campo(d, "ColorSpace")?)?;
    let filtros = s.filters().unwrap_or_default();
    let jpeg = matches!(filtros.last(), Some(&(b"DCTDecode" | b"DCT")));
    let antes = &filtros[..filtros.len() - usize::from(jpeg)];
    if !antes.iter().all(|f| crate::diminuir::SEM_PERDA.contains(f)) {
        return None;
    }
    if jpeg {
        // `ColorTransform` manda ler as cores de outro jeito.
        let manda = |p: &Object| p.as_dict().is_ok_and(|p| p.has(b"ColorTransform"));
        let parametros = pdf.campo(d, "DecodeParms");
        if parametros.is_some_and(|p| manda(p) || p.as_array().is_ok_and(|v| v.iter().any(|p| pdf.seguir(p).is_some_and(manda)))) {
            return None;
        }
    } else if pdf.campo(d, "BitsPerComponent")?.as_i64().ok()? != 8 {
        return None;
    }
    let extras: Vec<&str> = ["Decode", "SMask", "Mask"].into_iter().filter(|c| d.has(c.as_bytes())).collect();
    let especie = format!("{} {espaco} {}", if jpeg { "jpeg" } else { "crua" }, extras.join(" "));
    Some(Foto { id, largura, altura, cores, jpeg, aparece: None, especie })
}

/// Quantas cores por ponto, só nos jeitos em que o número é a própria cor.
fn cores(pdf: &Inteiro, espaco: &Object) -> Option<(u8, String)> {
    let nome = |n: &[u8]| match n {
        b"DeviceGray" | b"G" | b"CalGray" => Some((1, "cinza".to_string())),
        b"DeviceRGB" | b"RGB" | b"CalRGB" => Some((3, "rgb".to_string())),
        _ => None,
    };
    match espaco {
        Object::Name(n) => nome(n),
        Object::Array(v) => match (pdf.seguir(v.first()?)?, v.get(1).and_then(|o| pdf.seguir(o))) {
            (Object::Name(n), Some(Object::Stream(perfil))) if n == b"ICCBased" => match pdf.campo(&perfil.dict, "N")?.as_i64().ok()? {
                n @ (1 | 3) => Some((n as u8, format!("icc{n}"))),
                _ => None,
            },
            (Object::Name(n), _) => nome(n),
            _ => None,
        },
        _ => None,
    }
}

/// A foto aberta, ponto por ponto.
pub struct Aberta {
    largura: u32,
    altura: u32,
    cores: u8,
    pontos: Vec<u8>,
}

/// `None` quando ela não se abre sem dúvida nenhuma.
pub fn abrir(pdf: &Inteiro, foto: &Foto) -> Option<Aberta> {
    let s = pdf.objetos().get(&foto.id)?.as_stream().ok()?;
    let pontos = if foto.jpeg { do_jpeg(s, foto)? } else { s.decompressed_content_with_limit(foto.aberta() + foto.altura as usize + 4096).ok()? };
    // Um conteúdo mais comprido que a foto é comum (uma quebra de linha no fim); mais curto é foto estragada.
    if pontos.len() < foto.aberta() || (!foto.jpeg && poucas_cores(&pontos[..foto.aberta()], foto.cores)) {
        return None;
    }
    let mut pontos = pontos;
    pontos.truncate(foto.aberta());
    Some(Aberta { largura: foto.largura, altura: foto.altura, cores: foto.cores, pontos })
}

fn do_jpeg(s: &Stream, foto: &Foto) -> Option<Vec<u8>> {
    let filtros = s.filters().ok()?;
    let desembrulhado;
    let jpeg = if filtros.len() > 1 {
        let mut so_o_de_fora = Dictionary::new();
        so_o_de_fora.set("Filter", Object::Array(filtros[..filtros.len() - 1].iter().map(|f| Object::Name(f.to_vec())).collect()));
        desembrulhado = Stream::new(so_o_de_fora, s.content.clone()).decompressed_content_with_limit(foto.aberta() + (1 << 20)).ok()?;
        &desembrulhado
    } else {
        &s.content
    };
    let quer = if foto.cores == 1 { ColorSpace::Luma } else { ColorSpace::RGB };
    let opcoes = DecoderOptions::default().set_max_width(65_535).set_max_height(65_535).set_strict_mode(true).jpeg_set_out_colorspace(quer);
    let mut leitor = JpegDecoder::new_with_options(ZCursor::new(jpeg), opcoes);
    leitor.decode_headers().ok()?;
    let info = leitor.info()?;
    let bate = u32::from(info.width) == foto.largura && u32::from(info.height) == foto.altura && info.components == foto.cores;
    // O JPEG cinza que se diz colorido, e o contrário, cada leitor resolve de um jeito.
    bate.then(|| leitor.decode().ok()).flatten()
}

fn poucas_cores(pontos: &[u8], cores: u8) -> bool {
    if cores == 1 {
        // Em cinza nunca passam de 256: conta quantas a foto usa de verdade.
        let mut usadas = [false; 256];
        pontos.iter().for_each(|p| usadas[usize::from(*p)] = true);
        return usadas.iter().filter(|u| **u).count() <= 32;
    }
    let mut vistas = HashSet::new();
    pontos.chunks_exact(3).all(|p| {
        vistas.insert([p[0], p[1], p[2]]);
        vistas.len() <= POUCAS_CORES
    })
}

/// Quantos pontos por polegada sobram, no máximo, e a qualidade do JPEG, de 1 a 100.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Nivel {
    pub por_polegada: f64,
    pub qualidade: u8,
}

pub struct Refeita {
    pub jpeg: Vec<u8>,
    largura: u32,
    altura: u32,
}

/// Quantas vezes a foto encolhe neste nível. Uma redução pequena só borraria.
fn encolhe(foto: &Foto, nivel: Nivel) -> f64 {
    let sobra = foto.aparece.map_or(1.0, |a| a.por_polegada / nivel.por_polegada);
    if sobra > 1.15 { sobra } else { 1.0 }
}

pub fn refazer(foto: &Foto, aberta: &Aberta, nivel: Nivel) -> Option<Refeita> {
    let vezes = encolhe(foto, nivel);
    let lado = |n: u32| ((f64::from(n) / vezes).round() as u32).max(1);
    let (largura, altura) = (lado(aberta.largura), lado(aberta.altura));
    let menor;
    let pontos = if (largura, altura) == (aberta.largura, aberta.altura) {
        &aberta.pontos
    } else {
        menor = reduzir(aberta, largura, altura)?;
        &menor
    };
    let mut jpeg = Vec::new();
    let mut escritor = Encoder::new(&mut jpeg, nivel.qualidade);
    escritor.set_optimized_huffman_tables(true);
    // Nas boas, a cor sai tão nítida quanto a luz; nas outras, com a metade dos pontos, que o olho quase não vê.
    escritor.set_sampling_factor(if nivel.qualidade >= 86 { SamplingFactor::F_1_1 } else { SamplingFactor::F_2_2 });
    let tipo = if aberta.cores == 1 { ColorType::Luma } else { ColorType::Rgb };
    escritor.encode(pontos, largura as u16, altura as u16, tipo).ok()?;
    Some(Refeita { jpeg, largura, altura })
}

fn reduzir(aberta: &Aberta, largura: u32, altura: u32) -> Option<Vec<u8>> {
    let tipo = if aberta.cores == 1 { PixelType::U8 } else { PixelType::U8x3 };
    let de = ImageRef::new(aberta.largura, aberta.altura, &aberta.pontos, tipo).ok()?;
    let mut para = Image::new(largura, altura, tipo);
    let como = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3)).use_alpha(false);
    Resizer::new().resize(&de, &mut para, &como).ok()?;
    Some(para.into_vec())
}

/// A foto refeita no lugar da antiga: mudam o tamanho e o jeito de guardar; a cor, a transparência e o resto ficam.
pub fn trocar(antiga: &Stream, nova: &Refeita) -> Object {
    let mut d = antiga.dict.clone();
    for so_da_antiga in ["Filter", "DecodeParms", "DL", "F", "FFilter", "FDecodeParms"] {
        d.remove(so_da_antiga.as_bytes());
    }
    d.set("Filter", Object::Name(b"DCTDecode".to_vec()));
    d.set("BitsPerComponent", 8);
    d.set("Width", i64::from(nova.largura));
    d.set("Height", i64::from(nova.altura));
    Object::Stream(Stream::new(d, nova.jpeg.clone()))
}
