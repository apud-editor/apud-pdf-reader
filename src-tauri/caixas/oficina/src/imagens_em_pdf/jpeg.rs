//! O JPG entra no PDF sem ser aberto: os pontos dele são os mesmos. Aqui se lê o que é preciso saber (tamanho, cores,
//! como virar) e se tira o que vai escondido: o EXIF (com o lugar em que a foto foi tirada), o XMP, o IPTC, os
//! comentários, as miniaturas e tudo o que vem depois do fim da imagem (há celulares que põem um vídeo ali).

use super::{serve_o_perfil, Filtro, Imagem};

/// Os blocos de programas que este arquivo olha. Os outros saem.
const APP0: u8 = 0xe0;
const APP1: u8 = 0xe1;
const APP2: u8 = 0xe2;
const APP14: u8 = 0xee;

struct Quadro {
    largura: u32,
    altura: u32,
    canais: u8,
}

pub(crate) fn preparar(bytes: &[u8]) -> Result<Imagem, String> {
    let mut limpo = vec![0xff, 0xd8];
    let mut quadro = None;
    let mut orientacao = 1;
    let mut adobe = false;
    // O perfil de cores pode vir em pedaços numerados.
    let mut perfil: Vec<(u8, &[u8])> = Vec::new();
    let mut i = 2;
    loop {
        // Antes de cada marca pode haver bytes FF sobrando.
        if bytes.get(i) != Some(&0xff) {
            return Err("o JPG está cortado ou tem lixo no meio".into());
        }
        while bytes.get(i + 1) == Some(&0xff) {
            i += 1;
        }
        let marca = *bytes.get(i + 1).ok_or("o JPG acaba no meio")?;
        match marca {
            0xd9 => break,
            // Marcas sem tamanho.
            0x01 | 0xd0..=0xd7 => {
                limpo.extend_from_slice(&bytes[i..i + 2]);
                i += 2;
                continue;
            }
            0x00 | 0xd8 => return Err("marca fora de lugar".into()),
            _ => {}
        }
        let tamanho = bytes.get(i + 2..i + 4).map(|t| usize::from(u16::from_be_bytes([t[0], t[1]]))).ok_or("o JPG acaba no meio")?;
        let bloco = bytes.get(i..i + 2 + tamanho).filter(|_| tamanho >= 2).ok_or("um bloco do JPG passa do fim")?;
        let miolo = &bloco[4..];
        i += bloco.len();
        match marca {
            // Só os jeitos que o PDF abre: comum, estendido e progressivo, com 8 bits.
            0xc0..=0xc2 => {
                let [bits, a1, a0, l1, l0, canais, ..] = *miolo else { return Err("quadro curto".into()) };
                let (altura, largura) = (u32::from(u16::from_be_bytes([a1, a0])), u32::from(u16::from_be_bytes([l1, l0])));
                if bits != 8 || largura == 0 || altura == 0 || !matches!(canais, 1 | 3 | 4) || quadro.is_some() {
                    return Err(format!("JPG de {bits} bits, {canais} canais, {largura} × {altura}"));
                }
                quadro = Some(Quadro { largura, altura, canais });
                limpo.extend_from_slice(bloco);
            }
            0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => return Err("um tipo de JPG que o PDF não abre".into()),
            APP0 => {
                // O JFIF diz que as cores são as comuns. Fica só ele, sem a miniatura que possa trazer.
                if let Some([versao @ .., x1, x0, y1, y0]) = miolo.strip_prefix(b"JFIF\0").and_then(|r| r.get(..7)).map(<[u8; 7]>::try_from).and_then(Result::ok) {
                    limpo.extend_from_slice(&[0xff, APP0, 0, 16]);
                    limpo.extend_from_slice(b"JFIF\0");
                    limpo.extend_from_slice(&versao);
                    limpo.extend_from_slice(&[x1, x0, y1, y0, 0, 0]);
                }
            }
            APP1 => {
                if let Some(tiff) = miolo.strip_prefix(b"Exif\0\0") {
                    orientacao = orientacao_do_exif(tiff).unwrap_or(orientacao);
                }
            }
            APP2 => {
                if let Some([parte, _total, resto @ ..]) = miolo.strip_prefix(b"ICC_PROFILE\0") {
                    perfil.push((*parte, resto));
                }
            }
            APP14 if miolo.starts_with(b"Adobe") && miolo.len() >= 12 => {
                adobe = true;
                // Só o que diz as cores. O que vier a mais não é da imagem.
                limpo.extend_from_slice(&[0xff, APP14, 0, 14]);
                limpo.extend_from_slice(&miolo[..12]);
            }
            // Os outros blocos de programas e os comentários.
            0xe0..=0xef | 0xfe => {}
            0xda => {
                // Depois do cabeçalho da passada vêm os pontos, até a próxima marca que não seja parte deles.
                let mut j = i;
                loop {
                    match (bytes.get(j), bytes.get(j + 1)) {
                        (Some(0xff), Some(0x00 | 0xd0..=0xd7)) => j += 2,
                        (Some(0xff), Some(0xff)) => j += 1,
                        (Some(0xff), Some(_)) => break,
                        (Some(_), _) => j += 1,
                        (None, _) => return Err("o JPG acaba no meio".into()),
                    }
                }
                limpo.extend_from_slice(bloco);
                limpo.extend_from_slice(&bytes[i..j]);
                i = j;
            }
            _ => limpo.extend_from_slice(bloco),
        }
    }
    limpo.extend_from_slice(&[0xff, 0xd9]);
    let Quadro { largura, altura, canais } = quadro.ok_or("o JPG não diz o tamanho")?;
    perfil.sort_by_key(|(parte, _)| *parte);
    let perfil: Vec<u8> = perfil.into_iter().flat_map(|(_, p)| p.iter().copied()).collect();
    let perfil = Some(perfil).filter(|p| serve_o_perfil(p, canais));
    Ok(Imagem { largura, altura, canais, orientacao, dados: limpo, filtro: Filtro::Jpeg { invertido: canais == 4 && adobe }, perfil })
}

/// A etiqueta 0x112 do primeiro diretório do TIFF que mora dentro do EXIF.
fn orientacao_do_exif(tiff: &[u8]) -> Option<u8> {
    let pequeno_primeiro = match tiff.get(..2)? {
        b"II" => true,
        b"MM" => false,
        _ => return None,
    };
    let curto = |em: usize| {
        let b: [u8; 2] = tiff.get(em..em + 2)?.try_into().ok()?;
        Some(if pequeno_primeiro { u16::from_le_bytes(b) } else { u16::from_be_bytes(b) })
    };
    let longo = |em: usize| {
        let b: [u8; 4] = tiff.get(em..em + 4)?.try_into().ok()?;
        Some(if pequeno_primeiro { u32::from_le_bytes(b) } else { u32::from_be_bytes(b) })
    };
    let inicio = usize::try_from(longo(4)?).ok()?;
    (0..usize::from(curto(inicio)?)).map(|i| inicio + 2 + 12 * i).find(|&campo| curto(campo) == Some(0x112)).and_then(|campo| {
        let valor = curto(campo + 8)?;
        (1..=8).contains(&valor).then_some(valor as u8)
    })
}
