//! Um PDF/A pode ser assinado, desde que a assinatura cubra o arquivo inteiro e traga o certificado de uma pessoa só.

use super::Olhar;
use crate::inteiro::Inteiro;
use crate::verificar::asn1::Envelope;
use lopdf::{Dictionary, Object};

pub fn conferir(o: &mut Olhar, bytes: &[u8], pdf: &Inteiro) {
    for objeto in pdf.objetos().values() {
        dentro(o, bytes, pdf, objeto);
    }
}

fn dentro(o: &mut Olhar, bytes: &[u8], pdf: &Inteiro, objeto: &Object) {
    match objeto {
        Object::Dictionary(d) => {
            if d.has(b"ByteRange") && d.has(b"Contents") {
                match envelope(bytes, pdf, d) {
                    Some(e) => o.se(Envelope::ler(&e).is_none(), "6.4.3-2"),
                    None => o.falta("6.4.3-1"),
                }
            }
            d.iter().for_each(|(_, x)| dentro(o, bytes, pdf, x));
        }
        Object::Array(v) => v.iter().for_each(|x| dentro(o, bytes, pdf, x)),
        _ => {}
    }
}

/// O que está no buraco da assinatura. `None`: ela não cobre do começo até o fim de uma versão do arquivo.
fn envelope(bytes: &[u8], pdf: &Inteiro, d: &Dictionary) -> Option<Vec<u8>> {
    let Some(Object::Array(v)) = pdf.campo(d, "ByteRange") else { return None };
    let v = v.iter().map(|n| usize::try_from(pdf.seguir(n)?.as_i64().ok()?).ok()).collect::<Option<Vec<_>>>()?;
    let [0, a, b, quanto] = v[..] else { return None };
    if !bytes.get(..b.checked_add(quanto)?)?.trim_ascii_end().ends_with(b"%%EOF") {
        return None;
    }
    let escrito = bytes.get(a..b)?.strip_prefix(b"<")?.strip_suffix(b">")?;
    let numeros = escrito.iter().filter(|c| !c.is_ascii_whitespace()).map(|c| (*c as char).to_digit(16).map(|n| n as u8)).collect::<Option<Vec<_>>>()?;
    Some(numeros.chunks_exact(2).map(|p| p[0] << 4 | p[1]).collect())
}
