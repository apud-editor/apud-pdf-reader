//! Como os dois processos conversam: cada mensagem é o tamanho da carta (4 bytes), o tamanho do anexo (8 bytes), a
//! carta em JSON e o anexo como ele é (um PDF não passa por JSON).

use crate::pedidos::MAIOR_PDF;
use serde::{de::DeserializeOwned, Serialize};
use std::io::{self, Read, Write};

/// Com folga para dezenas de milhares de anotações.
const MAIOR_CARTA: usize = 64 << 20;
/// Um PDF remontado pode sair um pouco maior do que entrou.
const MAIOR_ANEXO: usize = 2 * MAIOR_PDF;

pub fn escrever(saida: &mut impl Write, carta: &impl Serialize, anexo: &[u8]) -> io::Result<()> {
    let carta = serde_json::to_vec(carta)?;
    if carta.len() > MAIOR_CARTA || anexo.len() > MAIOR_ANEXO {
        return Err(grande_demais());
    }
    saida.write_all(&(carta.len() as u32).to_le_bytes())?;
    saida.write_all(&(anexo.len() as u64).to_le_bytes())?;
    saida.write_all(&carta)?;
    saida.write_all(anexo)?;
    saida.flush()
}

pub fn receber<T: DeserializeOwned>(entrada: &mut impl Read) -> io::Result<(T, Vec<u8>)> {
    let (mut carta, mut anexo) = ([0; 4], [0; 8]);
    entrada.read_exact(&mut carta)?;
    entrada.read_exact(&mut anexo)?;
    let (carta, anexo) = (u32::from_le_bytes(carta) as u64, u64::from_le_bytes(anexo));
    if carta > MAIOR_CARTA as u64 || anexo > MAIOR_ANEXO as u64 {
        return Err(grande_demais());
    }
    Ok((serde_json::from_slice(&exatos(entrada, carta)?)?, exatos(entrada, anexo)?))
}

/// Só ocupa memória à medida que os bytes chegam: o tamanho anunciado pode ser mentira.
fn exatos(entrada: &mut impl Read, quantos: u64) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    entrada.take(quantos).read_to_end(&mut bytes)?;
    if (bytes.len() as u64) < quantos {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(bytes)
}

fn grande_demais() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "mensagem grande demais")
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn vai_e_volta() {
        let mut fio = Vec::new();
        escrever(&mut fio, &"olá", b"%PDF").unwrap();
        escrever(&mut fio, &"de novo", b"").unwrap();
        let mut fio = &fio[..];
        assert_eq!(receber::<String>(&mut fio).unwrap(), ("olá".into(), b"%PDF".to_vec()));
        assert_eq!(receber::<String>(&mut fio).unwrap(), ("de novo".into(), vec![]));
        assert!(receber::<String>(&mut fio).is_err());
    }

    #[test]
    fn recusa_o_que_nao_e_mensagem() {
        assert!(receber::<String>(&mut &b"%PDF-1.7 isto nao e uma mensagem"[..]).is_err());
        let cortada = [&9u32.to_le_bytes()[..], &0u64.to_le_bytes(), b"\"cor"].concat();
        assert!(receber::<String>(&mut &cortada[..]).is_err());
    }
}
