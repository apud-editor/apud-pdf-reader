//! O arquivo de uma foto também tem os seus esconderijos: o nome do dono da câmera, uma miniatura de antes do corte, um
//! comentário, bytes depois do fim. Os pontos continuam os mesmos.

use super::figuras::{apertada, bits, cores_por_ponto, medidas};
use super::limpo::aberto;
use crate::diminuir::SEM_PERDA;
use crate::inteiro::Inteiro;
use flate2::{Decompress, FlushDecompress};
use lopdf::{Dictionary, Object, Stream};

/// `velha`: como está no PDF. `nova`: a que vai para a cópia, ainda com os mesmos bytes.
pub fn figura(pdf: &Inteiro, velha: &Stream, nova: &mut Stream) {
    let filtros: Vec<Vec<u8>> = nova.filters().map(|f| f.into_iter().map(<[u8]>::to_vec).collect()).unwrap_or_default();
    let Some((ultimo, antes)) = filtros.split_last() else {
        sem_perda(pdf, velha, nova, false);
        return;
    };
    if SEM_PERDA.contains(&&ultimo[..]) {
        sem_perda(pdf, velha, nova, antes.is_empty() && matches!(&ultimo[..], b"FlateDecode" | b"Fl"));
        return;
    }
    // Uma foto fechada duas vezes sai fechada uma só.
    if !antes.is_empty() {
        let parametros = match pdf.campo(&velha.dict, "DecodeParms") {
            Some(Object::Array(v)) => v.clone(),
            _ => return,
        };
        let mut de_fora = Dictionary::new();
        de_fora.set("Filter", Object::Array(antes.iter().map(|f| Object::Name(f.clone())).collect()));
        de_fora.set("DecodeParms", Object::Array(parametros.iter().take(antes.len()).cloned().collect()));
        let Some(dentro) = aberto(pdf, &Stream::new(de_fora, velha.content.clone())) else { return };
        nova.set_content(dentro);
        nova.dict.set("Filter", Object::Name(ultimo.clone()));
        let ultimos = match nova.dict.get(b"DecodeParms") {
            Ok(Object::Array(v)) => v.get(antes.len()).cloned(),
            _ => None,
        };
        match ultimos {
            Some(p @ Object::Dictionary(_)) => nova.dict.set("DecodeParms", p),
            _ => drop(nova.dict.remove(b"DecodeParms")),
        }
    }
    let limpa = match &ultimo[..] {
        b"DCTDecode" | b"DCT" => crate::imagens_em_pdf::sem_o_escondido(&nova.content),
        b"JPXDecode" => jpeg2000(&nova.content),
        _ => None,
    };
    if let Some(limpa) = limpa {
        nova.set_content(limpa);
    }
}

/// Guardada ponto por ponto. `so_flate`: o jeito mais comum, em que quase nunca há o que refazer.
fn sem_perda(pdf: &Inteiro, velha: &Stream, nova: &mut Stream, so_flate: bool) {
    let (Some((largura, altura)), Some(cores), Some(bits)) = (medidas(pdf, &velha.dict), cores_por_ponto(pdf, &velha.dict), bits(pdf, &velha.dict)) else { return };
    let por_linha = (largura * cores * bits).div_ceil(8);
    let Some(mut pontos) = aberto(pdf, velha) else { return };
    if so_flate && pontos.len() == por_linha * altura {
        if let Some(fim) = fim_do_flate(&nova.content) {
            nova.content.truncate(fim);
            nova.dict.set("Length", fim as i64);
            return;
        }
    }
    // Uma figura que acaba antes da hora continua como está: cada leitor completa de um jeito.
    if pontos.len() < por_linha * altura {
        return;
    }
    pontos.truncate(por_linha * altura);
    let (conteudo, parametros) = apertada(&pontos, por_linha, cores, bits);
    nova.set_content(conteudo);
    nova.dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
    match parametros {
        Some(p) => nova.dict.set("DecodeParms", p),
        None => drop(nova.dict.remove(b"DecodeParms")),
    }
}

/// Onde acaba o que está apertado. O que vier depois ninguém lê.
fn fim_do_flate(b: &[u8]) -> Option<usize> {
    let mut z = Decompress::new(true);
    let mut saida = vec![0; 1 << 16];
    loop {
        let (antes, feito) = (z.total_in(), z.total_out());
        let como = z.decompress(&b[antes as usize..], &mut saida, FlushDecompress::None).ok()?;
        match como {
            flate2::Status::StreamEnd => return usize::try_from(z.total_in()).ok(),
            _ if z.total_in() == antes && z.total_out() == feito => return None,
            _ => {}
        }
    }
}

/// O JPEG 2000 é uma fila de caixas, e só estas são da imagem.
fn jpeg2000(b: &[u8]) -> Option<Vec<u8>> {
    if b.starts_with(&[0xff, 0x4f]) {
        return Some(sem_comentario(b));
    }
    let mut saida = Vec::with_capacity(b.len());
    let mut i = 0;
    while i + 8 <= b.len() {
        let tam = u32::from_be_bytes(b[i..i + 4].try_into().ok()?) as usize;
        let tipo = &b[i + 4..i + 8];
        let (cabeca, tam) = match tam {
            0 => (8, b.len() - i),
            1 => (16, usize::try_from(u64::from_be_bytes(b.get(i + 8..i + 16)?.try_into().ok()?)).ok()?),
            n => (8, n),
        };
        let caixa = b.get(i..i.checked_add(tam)?)?;
        let miolo = caixa.get(cabeca..)?;
        if matches!(tipo, b"jP  " | b"ftyp" | b"jp2h") {
            saida.extend_from_slice(caixa);
        } else if tipo == b"jp2c" {
            let miolo = sem_comentario(miolo);
            saida.extend_from_slice(&u32::try_from(miolo.len() + 8).ok()?.to_be_bytes());
            saida.extend_from_slice(tipo);
            saida.extend_from_slice(&miolo);
        }
        i += tam;
    }
    (!saida.is_empty()).then_some(saida)
}

/// Os comentários ficam no começo, antes da primeira parte da imagem.
fn sem_comentario(b: &[u8]) -> Vec<u8> {
    const COMENTARIO: u8 = 0x64;
    const PARTE: u8 = 0x90;
    let mut saida = b.get(..2).unwrap_or(b).to_vec();
    let mut i = 2;
    while let Some(&[0xff, marca, a, c]) = b.get(i..i + 4) {
        if marca == PARTE {
            break;
        }
        let ate = (i + 2 + usize::from(u16::from_be_bytes([a, c]))).min(b.len());
        if marca != COMENTARIO {
            saida.extend_from_slice(&b[i..ate]);
        }
        i = ate;
    }
    // Depois do sinal de fim não há mais imagem.
    let resto = &b[i.min(b.len())..];
    let fim = resto.windows(2).rposition(|p| p == [0xff, 0xd9]).map_or(resto.len(), |f| f + 2);
    saida.extend_from_slice(&resto[..fim]);
    saida
}
