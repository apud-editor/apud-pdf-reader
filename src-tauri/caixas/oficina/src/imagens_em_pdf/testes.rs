use super::*;
use crate::pdfium::{Jeito, Lugar, Pdf};
use image::metadata::Orientation;
use image::{ImageEncoder, Rgb, RgbImage, Rgba, RgbaImage};

const COM_TUDO: Jeito = Jeito { grifos: true, cor: true };
const CORES: [[u8; 3]; 4] = [[220, 30, 30], [30, 180, 30], [30, 30, 220], [240, 200, 40]];

/// Quatro blocos de cor, para se ver para que lado a imagem virou. Mais larga que alta.
fn blocos() -> RgbImage {
    RgbImage::from_fn(64, 32, |x, y| Rgb(CORES[usize::from(x >= 32) + 2 * usize::from(y >= 16)]))
}

fn jpg(imagem: &RgbImage) -> Vec<u8> {
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, 100).write_image(imagem, imagem.width(), imagem.height(), image::ExtendedColorType::Rgb8).unwrap();
    bytes
}

fn em(formato: ImageFormat, imagem: impl Into<DynamicImage>) -> Vec<u8> {
    let mut bytes = Cursor::new(Vec::new());
    imagem.into().write_to(&mut bytes, formato).unwrap();
    bytes.into_inner()
}

/// Um bloco do JPG, logo depois do começo.
fn com_bloco(jpg: &[u8], marca: u8, miolo: &[u8]) -> Vec<u8> {
    let tamanho = u16::try_from(miolo.len() + 2).unwrap().to_be_bytes();
    [&jpg[..2], &[0xff, marca], &tamanho, miolo, &jpg[2..]].concat()
}

/// Um EXIF como o de celular: a orientação e, para os testes de privacidade, um texto que não pode sair.
fn exif(orientacao: u16) -> Vec<u8> {
    let mut tiff = b"II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
    tiff.extend_from_slice(&orientacao.to_le_bytes());
    tiff.extend_from_slice(b"\0\0\0\0\0\0LUGAR-SECRETO -23.55 -46.63");
    [b"Exif\0\0".as_slice(), &tiff].concat()
}

/// A folha do tamanho da foto, já em pé.
fn folha(largura: f64, altura: f64) -> FolhaDeImagem {
    FolhaDeImagem { caminho: PathBuf::new(), largura, altura, imagem: Retangulo { x: 0.0, y: 0.0, largura, altura } }
}

fn pdf_de(folhas: &[(FolhaDeImagem, &[u8])]) -> Vec<u8> {
    let mut escritor = Escritor::novo();
    for (folha, bytes) in folhas {
        escritor.por(folha, bytes).unwrap();
    }
    escritor.fechar()
}

/// A primeira página desenhada pelo PDFium, um ponto por ponto da folha.
fn desenhar(pdf: &[u8], indice: usize, largura: u32, altura: u32) -> RgbImage {
    let motor = motor().unwrap();
    let tela = motor.imagem(largura as i32, altura as i32).unwrap();
    let lugar = Lugar { x: 0, y: 0, largura: largura as i32, altura: altura as i32, giro: 0 };
    assert!(Pdf::estampar(|| motor.abrir(pdf, None), indice, &tela, lugar, COM_TUDO).unwrap());
    let p = tela.em_rgba();
    RgbImage::from_fn(largura, altura, |x, y| {
        let i = ((y * largura + x) * 4) as usize;
        Rgb([p[i], p[i + 1], p[i + 2]])
    })
}

/// O meio de cada quarto da imagem.
fn cantos(imagem: &RgbImage) -> [[u8; 3]; 4] {
    let (l, a) = imagem.dimensions();
    [(l / 4, a / 4), (3 * l / 4, a / 4), (l / 4, 3 * a / 4), (3 * l / 4, 3 * a / 4)].map(|(x, y)| imagem.get_pixel(x, y).0)
}

fn parecidas(a: [[u8; 3]; 4], b: [[u8; 3]; 4]) -> bool {
    a.iter().flatten().zip(b.iter().flatten()).all(|(x, y)| x.abs_diff(*y) <= 24)
}

fn contem(bytes: &[u8], procurado: &[u8]) -> bool {
    bytes.windows(procurado.len()).any(|j| j == procurado)
}

#[test]
fn as_oito_posicoes_do_exif_saem_em_pe() {
    let original = jpg(&blocos());
    for orientacao in 1..=8u8 {
        // O que a foto tem de parecer depois de virada, pela conta da própria biblioteca de imagens.
        let mut esperada = DynamicImage::from(blocos());
        esperada.apply_orientation(Orientation::from_exif(orientacao).unwrap());
        let (l, a) = (esperada.width(), esperada.height());
        let foto = com_bloco(&original, 0xe1, &exif(orientacao.into()));
        let pdf = pdf_de(&[(folha(l.into(), a.into()), &foto)]);
        let saiu = desenhar(&pdf, 0, l, a);
        assert!(parecidas(cantos(&saiu), cantos(&esperada.to_rgb8())), "orientação {orientacao}: {:?}", cantos(&saiu));
    }
}

#[test]
fn a_png_que_pede_para_virar_tambem_vira_e_a_webp_nao_como_no_navegador() {
    let mut png = Vec::new();
    let mut codificador = image::codecs::png::PngEncoder::new(&mut png);
    codificador.set_exif_metadata(exif(6)[6..].to_vec()).unwrap();
    let b = blocos();
    codificador.write_image(&b, 64, 32, image::ExtendedColorType::Rgb8).unwrap();
    assert_eq!(abrir_imagem(&png).unwrap().orientacao, 6);
    assert!(!contem(&pdf_de(&[(folha(32.0, 64.0), &png)]), b"LUGAR-SECRETO"));

    let webp = em(ImageFormat::WebP, blocos());
    assert_eq!(abrir_imagem(&webp).unwrap().orientacao, 1);
}

#[test]
fn o_jpg_entra_como_esta_e_sem_o_que_vai_escondido() {
    let original = jpg(&blocos());
    let mut cheia = com_bloco(&original, 0xe1, &exif(1));
    cheia = com_bloco(&cheia, 0xe1, b"http://ns.adobe.com/xap/1.0/\0<x>XMP-SECRETO</x>");
    cheia = com_bloco(&cheia, 0xed, b"Photoshop 3.0\0IPTC-SECRETO");
    cheia = com_bloco(&cheia, 0xfe, b"COMENTARIO-SECRETO");
    cheia = com_bloco(&cheia, 0xe2, b"MPF\0MPF-SECRETO");
    // O celular põe um vídeo, ou outra foto com o EXIF dela, depois do fim.
    cheia.extend_from_slice(b"\xff\xd8\xff\xe1VIDEO-SECRETO\xff\xd9");

    let pdf = pdf_de(&[(folha(64.0, 32.0), &cheia)]);
    for segredo in ["SECRETO", "Exif", "xmp", "Photoshop", "MPF"] {
        assert!(!contem(&pdf, segredo.as_bytes()), "sobrou {segredo}");
    }
    // Os pontos são os mesmos, byte a byte: tudo o que vem depois da primeira tabela.
    let pontos = &original[original.windows(2).position(|j| j == [0xff, 0xdb]).unwrap()..];
    assert!(contem(&pdf, pontos));
    assert!(contem(&pdf, b"/DCTDecode") && contem(&pdf, b"JFIF\0"));
}

#[test]
fn transparente_vai_sobre_branco() {
    let transparente = RgbaImage::from_fn(40, 40, |x, _| if x < 20 { Rgba([0, 0, 0, 0]) } else { Rgba([0, 0, 0, 128]) });
    for bytes in [em(ImageFormat::Png, transparente.clone()), em(ImageFormat::WebP, transparente)] {
        let saiu = desenhar(&pdf_de(&[(folha(40.0, 40.0), &bytes)]), 0, 40, 40);
        assert_eq!(saiu.get_pixel(5, 20).0, [255, 255, 255]);
        assert!(saiu.get_pixel(30, 20).0[0].abs_diff(127) <= 1);
    }
}

#[test]
fn png_bmp_e_cinza_saem_sem_perder_nada() {
    let colorida = RgbImage::from_fn(31, 17, |x, y| Rgb([(x * 8) as u8, (y * 15) as u8, ((x * y) % 256) as u8]));
    for formato in [ImageFormat::Png, ImageFormat::Bmp, ImageFormat::WebP] {
        let saiu = desenhar(&pdf_de(&[(folha(31.0, 17.0), &em(formato, colorida.clone()))]), 0, 31, 17);
        assert_eq!(saiu, colorida, "{formato:?}");
    }
    let cinza = image::GrayImage::from_fn(20, 20, |x, y| image::Luma([(x * 7 + y) as u8]));
    let pdf = pdf_de(&[(folha(20.0, 20.0), &em(ImageFormat::Png, cinza.clone()))]);
    assert!(contem(&pdf, b"/DeviceGray"));
    let saiu = desenhar(&pdf, 0, 20, 20);
    assert!(saiu.pixels().zip(cinza.pixels()).all(|(a, b)| a.0[0].abs_diff(b.0[0]) <= 1));
}

#[test]
fn o_cmyk_do_photoshop_sai_com_as_cores_certas() {
    // Metade ciano, metade vermelho.
    let pdf = pdf_de(&[(folha(16.0, 16.0), include_bytes!("cmyk-de-prova.jpg").as_slice())]);
    assert!(contem(&pdf, b"/DeviceCMYK") && contem(&pdf, b"/Decode[1 0"));
    let saiu = desenhar(&pdf, 0, 16, 16);
    let (ciano, vermelho) = (saiu.get_pixel(3, 8).0, saiu.get_pixel(12, 8).0);
    assert!(ciano[0] < 80 && ciano[2] > 150, "{ciano:?}");
    assert!(vermelho[0] > 180 && vermelho[2] < 100, "{vermelho:?}");
}

#[test]
fn a_margem_e_o_lugar_sao_os_que_a_tela_mandou() {
    let preta = em(ImageFormat::Png, RgbImage::new(10, 10));
    let pedido = FolhaDeImagem { caminho: PathBuf::new(), largura: 100.0, altura: 200.0, imagem: Retangulo { x: 10.0, y: 20.0, largura: 50.0, altura: 60.0 } };
    let saiu = desenhar(&pdf_de(&[(pedido, &preta)]), 0, 100, 200);
    let preto = |x, y| saiu.get_pixel(x, y).0 == [0, 0, 0];
    assert!(preto(11, 21) && preto(58, 78));
    assert!(!preto(8, 21) && !preto(11, 18) && !preto(62, 78) && !preto(11, 82));
}

#[test]
fn varias_paginas_e_o_indice_certo() {
    let foto = jpg(&blocos());
    let pdf = pdf_de(&[(folha(595.28, 841.89), &foto), (folha(841.89, 595.28), &foto), (folha(64.0, 32.0), &foto)]);
    let motor = motor().unwrap();
    let aberto = motor.abrir(&pdf, None).unwrap();
    assert_eq!(aberto.paginas(), 3);
    assert_eq!(aberto.tamanho(1).0.round(), 842.0);
    // A outra biblioteca, que lê pelo índice, também concorda.
    assert_eq!(lopdf::Document::load_mem(&pdf).unwrap().get_pages().len(), 3);
}

#[test]
fn a_estragada_e_a_que_nao_e_imagem_sao_recusadas() {
    let foto = jpg(&blocos());
    let png = em(ImageFormat::Png, blocos());
    let ruins: [&[u8]; 8] = [
        b"",
        b"isto nao e uma imagem",
        b"%PDF-1.7 chamado foto.jpg",
        b"\0\0\0\x18ftypheic\0\0\0\0mif1heic",
        &foto[..foto.len() / 2],
        &[0xff, 0xd8, 0xff, 0xd9],
        &png[..png.len() / 2],
        b"GIF89a\x01\0\x01\0",
    ];
    for bytes in ruins {
        let erro = Escritor::novo().por(&folha(10.0, 10.0), bytes).unwrap_err();
        assert_eq!(erro.motivo, Motivo::Estragado, "{:?}: {}", &bytes[..bytes.len().min(12)], erro.detalhe);
    }
}

#[test]
fn a_png_grande_demais_e_recusada_sem_abrir() {
    // Só o cabeçalho de uma PNG de 20.000 × 20.000.
    let mut png = em(ImageFormat::Png, RgbImage::new(1, 1));
    png[16..20].copy_from_slice(&20_000u32.to_be_bytes());
    png[20..24].copy_from_slice(&20_000u32.to_be_bytes());
    let mut soma = flate2::Crc::new();
    soma.update(&png[12..29]);
    let soma = soma.sum().to_be_bytes();
    png[29..33].copy_from_slice(&soma);
    assert_eq!(Escritor::novo().por(&folha(10.0, 10.0), &png).unwrap_err().motivo, Motivo::GrandeDemais);
}

#[test]
fn folha_fora_de_medida_e_defeito_de_quem_pediu() {
    let foto = jpg(&blocos());
    for ruim in [folha(1.0, 10.0), folha(20_000.0, 10.0), folha(f64::NAN, 10.0)] {
        assert_eq!(Escritor::novo().por(&ruim, &foto).unwrap_err().motivo, Motivo::PedidoErrado);
    }
}

#[test]
fn a_imagem_de_uma_pagina_volta_igual_depois_de_virar_pdf_e_imagem_outra_vez() {
    let horta = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs/horta.pdf")).unwrap();
    // A página com letras, a 150 pontos por polegada: o que a ferramenta PDF em imagens entrega.
    let pagina = desenhar(&horta, 1, 1239, 1754);
    assert!(pagina.pixels().any(|p| p.0[0] < 80), "a página tem de ter letras");

    // Sem perda (PNG): ponto por ponto.
    let pdf = pdf_de(&[(folha(1239.0, 1754.0), &em(ImageFormat::Png, pagina.clone()))]);
    assert!(desenhar(&pdf, 0, 1239, 1754) == pagina, "o PNG tinha de voltar ponto por ponto");

    // O JPG entra como está: o que se vê é o JPG, com a diferença entre dois leitores de JPG e nada mais.
    let foto = jpg(&pagina);
    let pdf = pdf_de(&[(folha(1239.0, 1754.0), &foto)]);
    let saiu = desenhar(&pdf, 0, 1239, 1754);
    let aberto = image::load_from_memory(&foto).unwrap().into_rgb8();
    let soma: u64 = saiu.as_raw().iter().zip(aberto.as_raw()).map(|(a, b)| u64::from(a.abs_diff(*b))).sum();
    assert!(soma / (saiu.as_raw().len() as u64) < 1, "diferença média grande demais");
}
