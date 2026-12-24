//! As fotos e as figuras: apagar delas os pontos que ficam embaixo de uma tarja. Os outros continuam como estavam. Num
//! JPEG, que não se muda sem escrever de novo, usam-se as mesmas medidas de qualidade, e a diferença não se vê.

use super::geometria::{Matriz, Ponto, Tarja};
use super::limpo::{aberto, nome, numeros};
use crate::diminuir::SEM_PERDA;
use crate::inteiro::Inteiro;
use crate::pdfium::Motor;
use flate2::{write::ZlibEncoder, Compression};
use jpeg_encoder::{ColorType, Encoder, QuantizationTableType, SamplingFactor};
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use std::collections::BTreeSet;
use std::io::Write;
use zune_jpeg::zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
use zune_jpeg::JpegDecoder;

/// Uma figura maior que isto só aparece em arquivo forjado.
const PONTOS_DEMAIS: usize = 400_000_000;
/// O cinza da tarja, para o ponto apagado que ficar à beira dela não aparecer.
pub const CINZA_DA_TARJA: u8 = 0x26;

pub enum Apagada {
    /// Nenhum ponto dela está embaixo de uma tarja.
    Igual,
    /// Estão todos: ela não precisa mais existir.
    Toda,
    /// A figura nova, e a transparência dela, se tiver.
    Parte { figura: Box<Stream>, mascaras: Vec<(&'static str, Stream)> },
}

/// Os pontos a apagar, linha por linha: do primeiro (inclusive) ao último (exclusive).
type Linhas = Vec<Vec<(usize, usize)>>;

/// `m`: do quadrado de lado 1, em que a figura mora, à página. `None` quando ela não se abre sem dúvida.
pub fn apagar(motor: &Motor, pdf: &Inteiro, s: &Stream, m: Matriz, tarjas: &[Tarja]) -> Option<Apagada> {
    let (largura, altura) = medidas(pdf, &s.dict)?;
    let linhas = linhas(largura, altura, m, tarjas)?;
    let quantos: usize = linhas.iter().flatten().map(|(a, b)| b - a).sum();
    if quantos == 0 {
        return Some(Apagada::Igual);
    }
    if quantos == largura * altura {
        return Some(Apagada::Toda);
    }
    // A transparência presa dentro da própria foto não se apaga por aqui.
    if matches!(pdf.campo(&s.dict, "SMaskInData"), Some(Object::Integer(1 | 2))) {
        return None;
    }
    let mut mascaras = Vec::new();
    for chave in ["SMask", "Mask"] {
        let Some(Object::Stream(mascara)) = pdf.campo(&s.dict, chave) else { continue };
        let (l, a) = medidas(pdf, &mascara.dict)?;
        // Pela silhueta de uma letra também se lê.
        mascaras.push((chave, uma(motor, pdf, mascara, l, a, &self::linhas(l, a, m, tarjas)?)?));
    }
    Some(Apagada::Parte { figura: Box::new(uma(motor, pdf, s, largura, altura, &linhas)?), mascaras })
}

pub fn medidas(pdf: &Inteiro, d: &Dictionary) -> Option<(usize, usize)> {
    let lado = |chave| usize::try_from(pdf.campo(d, chave)?.as_i64().ok()?).ok().filter(|n| (1..=65_535).contains(n));
    let (l, a) = (lado("Width")?, lado("Height")?);
    (l * a <= PONTOS_DEMAIS).then_some((l, a))
}

/// Todos os pontos que uma tarja toca, e mais um de cada lado.
fn linhas(largura: usize, altura: usize, m: Matriz, tarjas: &[Tarja]) -> Option<Linhas> {
    let volta = m.inversa()?;
    let mut linhas: Linhas = vec![Vec::new(); altura];
    for t in tarjas {
        let cantos: Vec<Ponto> = t.cantos().map(|p| volta.ponto(p)).map(|[x, y]| [x * largura as f64, (1.0 - y) * altura as f64]).into();
        let (cima, baixo) = cantos.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), p| (a.min(p[1]), b.max(p[1])));
        // Encostar na figura por um fio de conta não é cobrir um ponto dela.
        if baixo <= 1e-6 || cima >= altura as f64 - 1e-6 {
            continue;
        }
        let (de, ate) = (((cima - 1.0).floor().max(0.0)) as usize, ((baixo + 1.0).ceil().min(altura as f64)) as usize);
        for (j, linha) in linhas.iter_mut().enumerate().take(ate).skip(de) {
            let (y1, y2) = (j as f64 - 1.0, j as f64 + 2.0);
            let (mut x1, mut x2) = (f64::INFINITY, f64::NEG_INFINITY);
            for i in 0..4 {
                let (a, b) = (cantos[i], cantos[(i + 1) % 4]);
                for p in cortada(a, b, y1, y2).into_iter().flatten() {
                    (x1, x2) = (x1.min(p), x2.max(p));
                }
            }
            if x2 <= 1e-6 || x1 >= largura as f64 - 1e-6 || x1 > x2 {
                continue;
            }
            linha.push(((x1 - 1.0).floor().max(0.0) as usize, (x2 + 1.0).ceil().min(largura as f64) as usize));
        }
    }
    for linha in &mut linhas {
        linha.sort_unstable();
        let mut juntas: Vec<(usize, usize)> = Vec::with_capacity(linha.len());
        for &(a, b) in linha.iter() {
            match juntas.last_mut() {
                Some(ultima) if ultima.1 >= a => ultima.1 = ultima.1.max(b),
                _ => juntas.push((a, b)),
            }
        }
        *linha = juntas;
    }
    Some(linhas)
}

/// Os lugares, na horizontal, das pontas do pedaço da reta que passa entre duas alturas.
fn cortada(a: Ponto, b: Ponto, y1: f64, y2: f64) -> Option<[f64; 2]> {
    let (a, b) = if a[1] <= b[1] { (a, b) } else { (b, a) };
    if b[1] < y1 || a[1] > y2 {
        return None;
    }
    let em = |y: f64| if b[1] == a[1] { a[0] } else { a[0] + (b[0] - a[0]) * ((y - a[1]) / (b[1] - a[1])).clamp(0.0, 1.0) };
    Some(if a[1] == b[1] { [a[0], b[0]] } else { [em(y1.max(a[1])), em(y2.min(b[1]))] })
}

fn uma(motor: &Motor, pdf: &Inteiro, s: &Stream, largura: usize, altura: usize, linhas: &Linhas) -> Option<Stream> {
    let filtros = if s.dict.has(b"Filter") { s.filters().ok()? } else { Vec::new() };
    if filtros.iter().all(|f| SEM_PERDA.contains(f)) {
        return crua(pdf, s, largura, altura, linhas);
    }
    let jpeg = matches!(filtros[..], [b"DCTDecode" | b"DCT"]);
    jpeg.then(|| de_jpeg(pdf, s, largura, altura, linhas)).flatten().or_else(|| pelo_pdfium(motor, pdf, s, largura, altura, linhas))
}

fn trocada(s: &Stream, conteudo: Vec<u8>, filtro: &str, parametros: Option<Dictionary>) -> Stream {
    let mut d = s.dict.clone();
    d.remove(b"DecodeParms");
    d.set("Filter", Object::Name(filtro.as_bytes().to_vec()));
    if let Some(p) = parametros {
        d.set("DecodeParms", p);
    }
    Stream::new(d, conteudo)
}

/// Quantos números por ponto.
pub fn cores_por_ponto(pdf: &Inteiro, d: &Dictionary) -> Option<usize> {
    if matches!(pdf.campo(d, "ImageMask"), Some(Object::Boolean(true))) {
        return Some(1);
    }
    let de_nome = |n: &[u8]| match n {
        b"DeviceGray" | b"G" | b"CalGray" | b"Indexed" | b"I" | b"Separation" => Some(1),
        b"DeviceRGB" | b"RGB" | b"CalRGB" | b"Lab" => Some(3),
        b"DeviceCMYK" | b"CMYK" => Some(4),
        _ => None,
    };
    match pdf.campo(d, "ColorSpace")? {
        Object::Name(n) => de_nome(n),
        Object::Array(v) => match pdf.seguir(v.first()?)?.as_name().ok()? {
            b"ICCBased" => usize::try_from(pdf.campo(&pdf.seguir(v.get(1)?)?.as_stream().ok()?.dict, "N")?.as_i64().ok()?).ok(),
            b"DeviceN" => Some(pdf.seguir(v.get(1)?)?.as_array().ok()?.len()),
            n => de_nome(n),
        },
        _ => None,
    }
    .filter(|n| (1..=32).contains(n))
}

pub fn bits(pdf: &Inteiro, d: &Dictionary) -> Option<usize> {
    if matches!(pdf.campo(d, "ImageMask"), Some(Object::Boolean(true))) {
        return Some(1);
    }
    usize::try_from(pdf.campo(d, "BitsPerComponent")?.as_i64().ok()?).ok().filter(|b| [1, 2, 4, 8, 16].contains(b))
}

/// Guardada ponto por ponto, sem perda: muda-se só o que é para mudar.
fn crua(pdf: &Inteiro, s: &Stream, largura: usize, altura: usize, linhas: &Linhas) -> Option<Stream> {
    let (cores, bits) = (cores_por_ponto(pdf, &s.dict)?, bits(pdf, &s.dict)?);
    let mut pontos = aberto(pdf, s)?;
    let por_linha = (largura * cores * bits).div_ceil(8);
    if pontos.len() < por_linha * altura {
        return None;
    }
    // Sobras depois do último ponto não aparecem em lugar nenhum.
    pontos.truncate(por_linha * altura);
    // Num recorte de tinta, o ponto apagado é o que não se pinta.
    let mascara = matches!(pdf.campo(&s.dict, "ImageMask"), Some(Object::Boolean(true)));
    let vazio = mascara && numeros(pdf, s.dict.get(b"Decode").ok()).first() != Some(&1.0);
    let de_luz = bits == 8 && matches!(pdf.campo(&s.dict, "ColorSpace"), Some(Object::Name(n)) if matches!(&n[..], b"DeviceGray" | b"DeviceRGB"));
    for (linha, trechos) in pontos.chunks_exact_mut(por_linha).zip(linhas) {
        for &(de, ate) in trechos {
            if de_luz {
                linha[de * cores..ate * cores].fill(CINZA_DA_TARJA);
            } else {
                pintar(linha, de * cores * bits, ate * cores * bits, vazio);
            }
        }
    }
    let (conteudo, parametros) = apertada(&pontos, por_linha, cores, bits);
    Some(trocada(s, conteudo, "FlateDecode", parametros))
}

/// Põe zeros (ou uns) do bit `de` ao bit `ate`.
fn pintar(linha: &mut [u8], de: usize, ate: usize, um: bool) {
    let (primeiro, ultimo) = (de / 8, ate / 8);
    let (antes, depois) = (0xffu16 << (8 - de % 8), 0xffu16 >> (ate % 8));
    let mudar = |b: &mut u8, fica: u8| *b = *b & fica | if um { !fica } else { 0 };
    if primeiro == ultimo {
        if let Some(b) = linha.get_mut(primeiro) {
            mudar(b, antes as u8 | depois as u8);
        }
        return;
    }
    mudar(&mut linha[primeiro], antes as u8);
    linha[primeiro + 1..ultimo].iter_mut().for_each(|b| mudar(b, 0));
    if ate % 8 != 0 {
        mudar(&mut linha[ultimo], depois as u8);
    }
}

/// Uma foto apertada direto fica enorme. Cada linha vira a diferença para as vizinhas, do jeito que der menos, como no PNG.
pub fn apertada(pontos: &[u8], por_linha: usize, cores: usize, bits: usize) -> (Vec<u8>, Option<Dictionary>) {
    let apertar = |b: &[u8]| {
        let mut z = ZlibEncoder::new(Vec::with_capacity(b.len() / 3), Compression::new(6));
        z.write_all(b).and_then(|()| z.finish()).expect("na memória não falha")
    };
    if bits < 8 {
        return (apertar(pontos), None);
    }
    let passo = cores * bits / 8;
    let mut saida = Vec::with_capacity(pontos.len() + pontos.len() / por_linha);
    let zeros = vec![0u8; por_linha];
    let mut de_cima = &zeros[..];
    let mut tentativa = vec![0u8; por_linha];
    for linha in pontos.chunks_exact(por_linha) {
        let mut melhor: Option<(u64, usize)> = None;
        let em = saida.len();
        saida.resize(em + 1 + por_linha, 0);
        for jeito in 0..5u8 {
            for i in 0..por_linha {
                let a = if i >= passo { linha[i - passo] } else { 0 };
                let b = de_cima[i];
                let c = if i >= passo { de_cima[i - passo] } else { 0 };
                let previsto = match jeito {
                    0 => 0,
                    1 => a,
                    2 => b,
                    3 => ((u16::from(a) + u16::from(b)) / 2) as u8,
                    _ => {
                        let (a16, b16, c16) = (i16::from(a), i16::from(b), i16::from(c));
                        let p = a16 + b16 - c16;
                        let (pa, pb, pc) = ((p - a16).abs(), (p - b16).abs(), (p - c16).abs());
                        if pa <= pb && pa <= pc { a } else if pb <= pc { b } else { c }
                    }
                };
                tentativa[i] = linha[i].wrapping_sub(previsto);
            }
            let custo: u64 = tentativa.iter().map(|b| u64::from((*b as i8).unsigned_abs())).sum();
            if melhor.is_none_or(|(m, _)| custo < m) {
                melhor = Some((custo, jeito.into()));
                saida[em] = jeito;
                saida[em + 1..].copy_from_slice(&tentativa);
            }
        }
        de_cima = linha;
    }
    let mut p = Dictionary::new();
    p.set("Predictor", 15);
    p.set("Colors", cores as i64);
    p.set("BitsPerComponent", bits as i64);
    p.set("Columns", (por_linha * 8 / cores / bits) as i64);
    (apertar(&saida), Some(p))
}

/// O que um JPEG diz de si: as tabelas de qualidade e quanto a cor é mais grossa que a luz.
struct Qualidade {
    luz: [u16; 64],
    cor: [u16; 64],
    grossa: SamplingFactor,
}

fn qualidade(jpeg: &[u8]) -> Option<Qualidade> {
    const ZIGUE_ZAGUE: [usize; 64] = [
        0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29,
        22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
    ];
    let mut tabelas: [Option<[u16; 64]>; 4] = [None; 4];
    let mut i = 2;
    loop {
        while *jpeg.get(i)? == 0xff && *jpeg.get(i + 1)? == 0xff {
            i += 1;
        }
        if jpeg[i] != 0xff {
            return None;
        }
        let marca = jpeg[i + 1];
        let tamanho = usize::from(u16::from_be_bytes([*jpeg.get(i + 2)?, *jpeg.get(i + 3)?]));
        let bloco = jpeg.get(i + 4..i + 2 + tamanho)?;
        match marca {
            0xdb => {
                let mut b = bloco;
                while let Some((&cabeca, resto)) = b.split_first() {
                    let largo = 1 + usize::from(cabeca >> 4 != 0);
                    let dados = resto.get(..64 * largo)?;
                    let mut t = [1u16; 64];
                    for (k, n) in dados.chunks_exact(largo).enumerate() {
                        t[ZIGUE_ZAGUE[k]] = n.iter().fold(0, |n, b| n << 8 | u16::from(*b));
                    }
                    *tabelas.get_mut(usize::from(cabeca & 15))? = Some(t);
                    b = &resto[64 * largo..];
                }
            }
            0xc0..=0xc2 => {
                // Doze bits por cor não cabem no que se escreve aqui.
                if *bloco.first()? != 8 {
                    return None;
                }
                let canais = usize::from(*bloco.get(5)?);
                let canal = |c: usize| Some((*bloco.get(7 + 3 * c)?, tabelas.get(usize::from(*bloco.get(8 + 3 * c)?)).copied().flatten()?));
                let (luz, cor) = (canal(0)?, if canais == 3 { canal(1)? } else { canal(0)? });
                let grossa = if canais == 1 {
                    SamplingFactor::F_1_1
                } else {
                    if cor.0 != 0x11 || canal(2)?.0 != 0x11 {
                        return None;
                    }
                    SamplingFactor::from_factors(luz.0 >> 4, luz.0 & 15)?
                };
                // As tabelas podem vir depois, entre uma passada e outra; aí não se sabe tudo ainda.
                return Some(Qualidade { luz: luz.1, cor: cor.1, grossa });
            }
            0xc3..=0xc7 | 0xc9..=0xcf | 0xda => {
                if marca != 0xc4 && marca != 0xcc {
                    return None;
                }
            }
            _ => {}
        }
        i += 2 + tamanho;
    }
}

fn de_jpeg(pdf: &Inteiro, s: &Stream, largura: usize, altura: usize, linhas: &Linhas) -> Option<Stream> {
    // `ColorTransform` manda ler as cores de outro jeito.
    if pdf.dicionario(&s.dict, "DecodeParms").is_some_and(|p| p.has(b"ColorTransform")) {
        return None;
    }
    let q = qualidade(&s.content)?;
    let cores = cores_por_ponto(pdf, &s.dict)?;
    // Sem passar pelas cores da tela: assim nada se arredonda à toa.
    let quer = match cores {
        1 => ColorSpace::Luma,
        3 => ColorSpace::YCbCr,
        _ => return None,
    };
    let opcoes = DecoderOptions::default().set_max_width(65_535).set_max_height(65_535).set_strict_mode(true).jpeg_set_out_colorspace(quer);
    let mut leitor = JpegDecoder::new_with_options(ZCursor::new(&s.content[..]), opcoes);
    leitor.decode_headers().ok()?;
    let info = leitor.info()?;
    let bate = (usize::from(info.width), usize::from(info.height), usize::from(info.components)) == (largura, altura, cores);
    if !bate || leitor.input_colorspace()? != quer {
        return None;
    }
    let mut pontos = leitor.decode().ok()?;
    if pontos.len() != largura * altura * cores {
        return None;
    }
    let escuro = [CINZA_DA_TARJA, 128, 128];
    for (linha, trechos) in pontos.chunks_exact_mut(largura * cores).zip(linhas) {
        for &(de, ate) in trechos {
            linha[de * cores..ate * cores].chunks_exact_mut(cores).for_each(|p| p.copy_from_slice(&escuro[..cores]));
        }
    }
    let mut jpeg = Vec::with_capacity(s.content.len());
    let mut escritor = Encoder::new(&mut jpeg, 90);
    escritor.set_quantization_tables(QuantizationTableType::Custom(Box::new(q.luz)), QuantizationTableType::Custom(Box::new(q.cor)));
    escritor.set_sampling_factor(q.grossa);
    escritor.set_optimized_huffman_tables(true);
    let tipo = if cores == 1 { ColorType::Luma } else { ColorType::Ycbcr };
    escritor.encode(&pontos, largura as u16, altura as u16, tipo).ok()?;
    Some(trocada(s, jpeg, "DCTDecode", None))
}

/// Os outros jeitos de guardar uma figura (fax, JBIG2, JPEG 2000, as cores da gráfica) quem abre é o PDFium.
fn pelo_pdfium(motor: &Motor, pdf: &Inteiro, s: &Stream, largura: usize, altura: usize, linhas: &Linhas) -> Option<Stream> {
    let mascara = matches!(pdf.campo(&s.dict, "ImageMask"), Some(Object::Boolean(true)));
    let so_ela = sozinha(pdf, s)?;
    let (l, a, cores, mut pontos) = motor.abrir(&so_ela, None).ok()?.pagina(0)?.primeira_figura()?;
    if (l, a) != (largura, altura) {
        return None;
    }
    let um_bit = bits(pdf, &s.dict) == Some(1) && cores == 1;
    for (linha, trechos) in pontos.chunks_exact_mut(largura * cores).zip(linhas) {
        for &(de, ate) in trechos {
            linha[de * cores..ate * cores].fill(CINZA_DA_TARJA);
        }
    }
    let mut d = s.dict.clone();
    d.remove(b"Decode");
    d.remove(b"SMaskInData");
    if um_bit {
        let por_linha = largura.div_ceil(8);
        let mut apertados = vec![0u8; por_linha * altura];
        for (linha, juntos) in pontos.chunks_exact(largura).zip(apertados.chunks_exact_mut(por_linha)) {
            for (i, p) in linha.iter().enumerate().filter(|(_, p)| **p >= 128) {
                let _ = p;
                juntos[i / 8] |= 0x80 >> (i % 8);
            }
        }
        if mascara {
            // O PDFium devolve claro o que se pinta; aqui o um é o que se pinta, e o apagado não se pinta.
            d.set("Decode", vec![Object::Integer(1), Object::Integer(0)]);
        } else {
            d.set("ColorSpace", Object::Name(b"DeviceGray".to_vec()));
        }
        d.set("BitsPerComponent", 1);
        let (conteudo, _) = apertada(&apertados, por_linha, 1, 1);
        return Some(trocada(&Stream::new(d, Vec::new()), conteudo, "FlateDecode", None));
    }
    if mascara {
        return None;
    }
    d.set("ColorSpace", Object::Name(if cores == 1 { b"DeviceGray".to_vec() } else { b"DeviceRGB".to_vec() }));
    d.set("BitsPerComponent", 8);
    let base = Stream::new(d, Vec::new());
    if poucas_cores(&pontos, cores) {
        let (conteudo, parametros) = apertada(&pontos, largura * cores, cores, 8);
        return Some(trocada(&base, conteudo, "FlateDecode", parametros));
    }
    let mut jpeg = Vec::new();
    let mut escritor = Encoder::new(&mut jpeg, 95);
    escritor.set_sampling_factor(SamplingFactor::F_1_1);
    escritor.set_optimized_huffman_tables(true);
    escritor.encode(&pontos, largura as u16, altura as u16, if cores == 1 { ColorType::Luma } else { ColorType::Rgb }).ok()?;
    Some(trocada(&base, jpeg, "DCTDecode", None))
}

/// Um desenho de poucas cores sai sujo de um JPEG.
fn poucas_cores(pontos: &[u8], cores: usize) -> bool {
    let mut vistas = BTreeSet::new();
    pontos.chunks_exact(cores).step_by(7).all(|p| {
        vistas.insert(p);
        vistas.len() <= 256
    }) && cores > 1
}

/// Um PDF de uma página só com a figura, sem a transparência dela.
fn sozinha(pdf: &Inteiro, s: &Stream) -> Option<Vec<u8>> {
    let mut novo = Document::with_version("1.7");
    let mut figura = s.clone();
    for so_dela in ["SMask", "Mask", "SMaskInData"] {
        figura.dict.remove(so_dela.as_bytes());
    }
    let mut por_ver: Vec<ObjectId> = Vec::new();
    referencias(&Object::Dictionary(figura.dict.clone()), &mut por_ver);
    while let Some(id) = por_ver.pop() {
        if novo.objects.contains_key(&id) {
            continue;
        }
        let o = pdf.objetos().get(&id)?.clone();
        referencias(&o, &mut por_ver);
        novo.objects.insert(id, o);
    }
    novo.max_id = novo.objects.keys().map(|id| id.0).max().unwrap_or(0);
    let figura = novo.add_object(figura);
    let mae = novo.new_object_id();
    let mut pecas = Dictionary::new();
    pecas.set("X", figura);
    let mut recursos = Dictionary::new();
    recursos.set("XObject", pecas);
    let desenho = novo.add_object(Stream::new(Dictionary::new(), b"/X Do".to_vec()));
    let mut pagina = Dictionary::new();
    pagina.set("Type", Object::Name(b"Page".to_vec()));
    pagina.set("Parent", mae);
    pagina.set("MediaBox", vec![0.into(), 0.into(), 1.into(), 1.into()]);
    pagina.set("Resources", recursos);
    pagina.set("Contents", desenho);
    let pagina = novo.add_object(pagina);
    let mut arvore = Dictionary::new();
    arvore.set("Type", Object::Name(b"Pages".to_vec()));
    arvore.set("Kids", vec![Object::Reference(pagina)]);
    arvore.set("Count", 1);
    novo.objects.insert(mae, arvore.into());
    let mut catalogo = Dictionary::new();
    catalogo.set("Type", Object::Name(b"Catalog".to_vec()));
    catalogo.set("Pages", mae);
    let catalogo = novo.add_object(catalogo);
    novo.trailer.set("Root", catalogo);
    let mut saida = Vec::new();
    novo.save_to(&mut saida).ok()?;
    Some(saida)
}

pub fn referencias(o: &Object, achadas: &mut Vec<ObjectId>) {
    match o {
        Object::Reference(id) => achadas.push(*id),
        Object::Array(v) => v.iter().for_each(|o| referencias(o, achadas)),
        Object::Dictionary(d) => d.iter().for_each(|(_, o)| referencias(o, achadas)),
        Object::Stream(s) => s.dict.iter().for_each(|(_, o)| referencias(o, achadas)),
        _ => {}
    }
}

/// Se este objeto é uma figura.
pub fn e_figura(pdf: &Inteiro, d: &Dictionary) -> bool {
    nome(pdf, d, "Subtype") == b"Image"
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn pinta_so_os_bits_pedidos() {
        let mut linha = [0xffu8; 4];
        pintar(&mut linha, 3, 6, false);
        pintar(&mut linha, 14, 25, false);
        assert_eq!(linha, [0b1110_0011, 0b1111_1100, 0, 0b0111_1111]);
        let mut linha = [0u8; 2];
        pintar(&mut linha, 4, 16, true);
        assert_eq!(linha, [0x0f, 0xff]);
        pintar(&mut linha, 16, 16, true);
    }

    #[test]
    fn acha_os_pontos_embaixo_da_tarja() {
        use super::super::geometria::Caixa;
        // Uma figura de 10 × 10 pontos numa página de 100 × 100: cada ponto mede 10.
        let m = Matriz([100.0, 0.0, 0.0, 100.0, 0.0, 0.0]);
        let tarja = Tarja::reta(Caixa { x1: 31.0, y1: 31.0, x2: 49.0, y2: 49.0 });
        let achadas = linhas(10, 10, m, &[tarja]).unwrap();
        assert!(achadas[5].iter().all(|(a, b)| *a <= 3 && *b >= 5) && achadas[6] == achadas[5]);
        assert!(achadas[1].is_empty() && achadas[9].is_empty());
        let fora = Tarja::reta(Caixa { x1: 100.0, y1: 0.0, x2: 150.0, y2: 100.0 });
        assert!(linhas(10, 10, m, &[fora]).unwrap().iter().all(Vec::is_empty));
    }
}
