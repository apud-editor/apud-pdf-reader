//! Imagens em PDF (src/ferramentas/imagens-em-pdf). Que tamanho tem cada folha e onde a foto cai nela, quem decide é a
//! tela (conta.ts), a mesma conta que desenha a prévia; aqui só se cumpre.
//!
//! O PDF é escrito à medida que as fotos chegam, um pedido por foto: assim dá para parar no meio, a tela sabe em qual
//! está, e a memória é a do PDF que vai saindo mais a de uma foto. O trabalho em andamento mora em [`ANDANDO`].
//!
//! O JPG entra como está, sem perder nada, e sem o que o celular escreve escondido nele (o lugar, a hora, a câmera).
//! As outras são abertas e guardadas sem perda, sobre branco.

mod jpeg;

use crate::falha::{Falha, Motivo};
use crate::pedidos::MAIOR_PDF;
use crate::pdfium::motor;
use flate2::{write::ZlibEncoder, Compression};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

/// Uma imagem e a folha em que ela vai. Em pontos do PDF; o quadro conta a partir do canto de cima, à esquerda.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FolhaDeImagem {
    pub caminho: PathBuf,
    pub largura: f64,
    pub altura: f64,
    pub imagem: Retangulo,
}

/// O mesmo JPG, sem o que vai escondido nele. `None` quando ele não se entende.
pub fn sem_o_escondido(jpeg: &[u8]) -> Option<Vec<u8>> {
    jpeg::preparar(jpeg).ok().map(|i| i.dados)
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Retangulo {
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
}

/// O que o PDF aceita como lado de folha, em pontos.
const LADO_DA_FOLHA: std::ops::RangeInclusive<f64> = 3.0..=14_400.0;
/// Uma PNG ou WEBP maior que isto, aberta, passaria de 400 MB. O JPG não se abre, e não tem este limite.
const MAIOR_AREA: u64 = 120_000_000;

/// A imagem pronta para entrar no PDF.
struct Imagem {
    largura: u32,
    altura: u32,
    /// Do espaço de cor: 1 (cinza), 3 (RGB) ou 4 (CMYK).
    canais: u8,
    /// Como a foto se vira para ficar em pé: o número do EXIF, de 1 a 8.
    orientacao: u8,
    dados: Vec<u8>,
    filtro: Filtro,
    perfil: Option<Vec<u8>>,
}

enum Filtro {
    /// O JPG como veio. `invertido`: o CMYK do Photoshop, que guarda as tintas ao contrário.
    Jpeg { invertido: bool },
    /// Sem perda, com a previsão do PNG.
    Flate,
}

/// O PDF sendo escrito.
pub(crate) struct Escritor {
    pdf: Vec<u8>,
    /// Onde começa cada objeto, a partir do 3 (o 1 é o catálogo e o 2, a lista das páginas, escritos no fim).
    lugares: Vec<usize>,
    paginas: Vec<usize>,
}

thread_local! {
    static ANDANDO: RefCell<Option<Escritor>> = const { RefCell::new(None) };
}

pub fn comecar() {
    ANDANDO.set(Some(Escritor::novo()));
}

/// Se uma imagem não serve, o trabalho inteiro é largado.
pub fn por(folha: &FolhaDeImagem) -> Result<(), Falha> {
    let mut andando = ANDANDO.take().ok_or_else(sem_trabalho)?;
    andando.por(folha, &ler(&folha.caminho)?)?;
    ANDANDO.set(Some(andando));
    Ok(())
}

/// O PDF, conferido: o PDFium abre, e cada uma das páginas também.
pub fn acabar() -> Result<Vec<u8>, Falha> {
    let escritor = ANDANDO.take().ok_or_else(sem_trabalho)?;
    let quantas = escritor.paginas.len();
    let pdf = escritor.fechar();
    let motor = motor()?;
    let aberto = motor.abrir(&pdf, None)?;
    if aberto.paginas() != quantas || (0..quantas).any(|i| aberto.pagina(i).is_none()) {
        return Err(Falha::nova(Motivo::Outro, "o PDF novo não saiu inteiro"));
    }
    drop(aberto);
    Ok(pdf)
}

fn sem_trabalho() -> Falha {
    Falha::nova(Motivo::Caiu, "não há PDF começado")
}

fn ler(caminho: &Path) -> Result<Vec<u8>, Falha> {
    if std::fs::metadata(caminho).is_ok_and(|m| m.len() > MAIOR_PDF as u64) {
        return Err(Falha::nova(Motivo::GrandeDemais, "a imagem passa de 1 GB"));
    }
    Ok(leitor_guarda::ler(caminho)?)
}

fn estragada(o_que: impl Into<String>) -> Falha {
    Falha::nova(Motivo::Estragado, o_que)
}

/// Pelo começo do conteúdo, e não pelo final do nome: uma PNG chamada "foto.jpg" entra como PNG.
fn abrir_imagem(bytes: &[u8]) -> Result<Imagem, Falha> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return jpeg::preparar(bytes).map_err(estragada);
    }
    let leitor = ImageReader::new(Cursor::new(bytes)).with_guessed_format().map_err(|e| estragada(e.to_string()))?;
    let formato = leitor.format().filter(|f| matches!(f, ImageFormat::Png | ImageFormat::WebP | ImageFormat::Bmp));
    let Some(formato) = formato else { return Err(estragada("não é uma imagem das que entram")) };
    decodificar(leitor, formato)
}

fn decodificar(mut leitor: ImageReader<Cursor<&[u8]>>, formato: ImageFormat) -> Result<Imagem, Falha> {
    let mut limites = Limits::no_limits();
    limites.max_alloc = Some(1 << 30);
    leitor.limits(limites);
    let mut desenho = leitor.into_decoder().map_err(|e| estragada(e.to_string()))?;
    let (largura, altura) = desenho.dimensions();
    if u64::from(largura) * u64::from(altura) > MAIOR_AREA {
        return Err(Falha::nova(Motivo::GrandeDemais, format!("{largura} × {altura}")));
    }
    // O navegador vira a PNG que pede, mas não a WEBP: aqui é igual, para sair como a prévia mostrou.
    let orientacao = if formato == ImageFormat::Png { desenho.orientation().map_or(1, |o| o.to_exif()) } else { 1 };
    let perfil = desenho.icc_profile().ok().flatten();
    let aberta = DynamicImage::from_decoder(desenho).map_err(|e| estragada(e.to_string()))?;
    let cinza = !aberta.color().has_color();
    let pontos = sobre_branco(aberta, cinza);
    let canais = if cinza { 1 } else { 3 };
    let dados = comprimir(&pontos, largura as usize * canais)?;
    let perfil = perfil.filter(|p| serve_o_perfil(p, canais as u8));
    Ok(Imagem { largura, altura, canais: canais as u8, orientacao, dados, filtro: Filtro::Flate, perfil })
}

/// Oito bits por canal; o que era transparente fica sobre branco.
fn sobre_branco(aberta: DynamicImage, cinza: bool) -> Vec<u8> {
    let branco = |valor: u8, opacidade: u8| {
        let o = u32::from(opacidade);
        ((u32::from(valor) * o + 255 * (255 - o) + 127) / 255) as u8
    };
    match (cinza, aberta.color().has_alpha()) {
        (true, false) => aberta.into_luma8().into_raw(),
        (false, false) => aberta.into_rgb8().into_raw(),
        (true, true) => aberta.into_luma_alpha8().pixels().map(|p| branco(p[0], p[1])).collect(),
        (false, true) => aberta.into_rgba8().pixels().flat_map(|p| [branco(p[0], p[3]), branco(p[1], p[3]), branco(p[2], p[3])]).collect(),
    }
}

/// A previsão "de cima" do PNG (cada byte menos o de cima) e depois o Flate: fotos e capturas de tela encolhem bem mais.
pub(crate) fn comprimir(pontos: &[u8], linha: usize) -> Result<Vec<u8>, Falha> {
    let falhou = |e: std::io::Error| Falha::nova(Motivo::Outro, e.to_string());
    let mut saida = ZlibEncoder::new(Vec::new(), Compression::default());
    let mut filtrada = vec![0u8; linha + 1];
    let zeros = vec![0u8; linha];
    let mut de_cima: &[u8] = &zeros;
    for atual in pontos.chunks_exact(linha) {
        filtrada[0] = 2;
        for (f, (a, c)) in filtrada[1..].iter_mut().zip(atual.iter().zip(de_cima)) {
            *f = a.wrapping_sub(*c);
        }
        saida.write_all(&filtrada).map_err(falhou)?;
        de_cima = atual;
    }
    saida.finish().map_err(falhou)
}

/// O perfil de cores só vale se for do mesmo tipo da imagem (os bytes 16 a 19 dele dizem qual é).
fn serve_o_perfil(perfil: &[u8], canais: u8) -> bool {
    let tipo: &[u8] = match canais {
        1 => b"GRAY",
        3 => b"RGB ",
        _ => b"CMYK",
    };
    perfil.get(16..20) == Some(tipo)
}

/// A matriz que põe a imagem no quadro, virando como o EXIF manda. A imagem ocupa o quadrado de 0 a 1, com o alto dela
/// em 1; `x` e `y` são o canto de baixo, à esquerda, do quadro.
fn matriz(orientacao: u8, x: f64, y: f64, l: f64, a: f64) -> [f64; 6] {
    match orientacao {
        2 => [-l, 0.0, 0.0, a, x + l, y],
        3 => [-l, 0.0, 0.0, -a, x + l, y + a],
        4 => [l, 0.0, 0.0, -a, x, y + a],
        5 => [0.0, -a, -l, 0.0, x + l, y + a],
        6 => [0.0, -a, l, 0.0, x, y + a],
        7 => [0.0, a, l, 0.0, x, y],
        8 => [0.0, a, -l, 0.0, x + l, y],
        _ => [l, 0.0, 0.0, a, x, y],
    }
}

/// Um número como o PDF escreve: sem expoente e sem zeros à toa.
fn numero(n: f64) -> String {
    let texto = format!("{n:.4}");
    let texto = texto.trim_end_matches('0').trim_end_matches('.');
    if texto == "-0" { "0".into() } else { texto.into() }
}

impl Escritor {
    pub(crate) fn novo() -> Self {
        // A segunda linha diz que o arquivo tem bytes que não são letras.
        Self { pdf: b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n".to_vec(), lugares: Vec::new(), paginas: Vec::new() }
    }

    fn objeto(&mut self, corpo: &str, fluxo: Option<&[u8]>) -> usize {
        let n = 3 + self.lugares.len();
        self.lugares.push(self.pdf.len());
        let _ = write!(self.pdf, "{n} 0 obj\n{corpo}\n");
        if let Some(fluxo) = fluxo {
            self.pdf.extend_from_slice(b"stream\n");
            self.pdf.extend_from_slice(fluxo);
            self.pdf.extend_from_slice(b"\nendstream\n");
        }
        self.pdf.extend_from_slice(b"endobj\n");
        n
    }

    pub(crate) fn por(&mut self, folha: &FolhaDeImagem, bytes: &[u8]) -> Result<(), Falha> {
        let q = folha.imagem;
        let dentro = |n: f64| n.is_finite() && n.abs() <= 2.0 * LADO_DA_FOLHA.end();
        if !LADO_DA_FOLHA.contains(&folha.largura) || !LADO_DA_FOLHA.contains(&folha.altura) || ![q.x, q.y, q.largura, q.altura].into_iter().all(dentro) || q.largura <= 0.0 || q.altura <= 0.0 {
            return Err(Falha::nova(Motivo::PedidoErrado, "folha fora de medida"));
        }
        let imagem = abrir_imagem(bytes)?;
        if self.pdf.len() + imagem.dados.len() > MAIOR_PDF {
            return Err(Falha::nova(Motivo::GrandeDemais, "o PDF passaria de 1 GB"));
        }

        let espaco = match imagem.canais {
            1 => "/DeviceGray",
            3 => "/DeviceRGB",
            _ => "/DeviceCMYK",
        };
        let espaco = match &imagem.perfil {
            Some(perfil) => {
                let corpo = format!("<</N {}/Alternate {espaco}/Length {}>>", imagem.canais, perfil.len());
                format!("[/ICCBased {} 0 R]", self.objeto(&corpo, Some(perfil)))
            }
            None => espaco.into(),
        };
        let filtro = match imagem.filtro {
            Filtro::Jpeg { invertido: false } => "/Filter/DCTDecode".into(),
            Filtro::Jpeg { invertido: true } => "/Filter/DCTDecode/Decode[1 0 1 0 1 0 1 0]".into(),
            Filtro::Flate => format!("/Filter/FlateDecode/DecodeParms<</Predictor 12/Colors {}/BitsPerComponent 8/Columns {}>>", imagem.canais, imagem.largura),
        };
        let corpo = format!(
            "<</Type/XObject/Subtype/Image/Width {}/Height {}/ColorSpace{espaco}/BitsPerComponent 8{filtro}/Length {}>>",
            imagem.largura,
            imagem.altura,
            imagem.dados.len(),
        );
        let n = self.objeto(&corpo, Some(&imagem.dados));
        drop(imagem.dados);

        let m = matriz(imagem.orientacao, q.x, folha.altura - q.y - q.altura, q.largura, q.altura);
        let desenho = format!("q {} cm /F Do Q", m.map(numero).join(" "));
        let conteudo = self.objeto(&format!("<</Length {}>>", desenho.len()), Some(desenho.as_bytes()));
        let pagina = format!(
            "<</Type/Page/Parent 2 0 R/MediaBox[0 0 {} {}]/Resources<</XObject<</F {n} 0 R>>>>/Contents {conteudo} 0 R>>",
            numero(folha.largura),
            numero(folha.altura),
        );
        let pagina = self.objeto(&pagina, None);
        self.paginas.push(pagina);
        Ok(())
    }

    pub(crate) fn fechar(mut self) -> Vec<u8> {
        let filhas: Vec<String> = self.paginas.iter().map(|n| format!("{n} 0 R")).collect();
        let mut lugares = Vec::with_capacity(self.lugares.len() + 2);
        for (n, corpo) in [
            (1, "<</Type/Catalog/Pages 2 0 R>>".to_string()),
            (2, format!("<</Type/Pages/Count {}/Kids[{}]>>", filhas.len(), filhas.join(" "))),
        ] {
            lugares.push(self.pdf.len());
            let _ = write!(self.pdf, "{n} 0 obj\n{corpo}\nendobj\n");
        }
        lugares.append(&mut self.lugares);
        let indice = self.pdf.len();
        let _ = write!(self.pdf, "xref\n0 {}\n0000000000 65535 f \n", lugares.len() + 1);
        for lugar in &lugares {
            let _ = write!(self.pdf, "{lugar:010} 00000 n \n");
        }
        let _ = write!(self.pdf, "trailer\n<</Size {}/Root 1 0 R>>\nstartxref\n{indice}\n%%EOF\n", lugares.len() + 1);
        self.pdf
    }
}

#[cfg(test)]
mod testes;
