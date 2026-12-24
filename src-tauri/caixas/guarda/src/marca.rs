//! A marca: como se sabe que um arquivo é o mesmo que o leitor abriu. A data não basta (o OneDrive mexe nela sem mexer
//! no conteúdo, e há programas que mudam o conteúdo e devolvem a data), por isso é o tamanho e o resumo SHA-256.

use sha2::{Digest, Sha256};
use std::fmt::{self, Write as _};
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use std::str::FromStr;

#[derive(Clone, PartialEq, Eq)]
pub struct Marca {
    pub(crate) tamanho: u64,
    resumo: [u8; 32],
}

impl Marca {
    pub fn de(conteudo: &[u8]) -> Self {
        Self { tamanho: conteudo.len() as u64, resumo: Sha256::digest(conteudo).into() }
    }

    pub(crate) fn do_arquivo(caminho: &Path) -> io::Result<Self> {
        ler_de_volta(caminho, 0).map(|(_, inteiro, _)| inteiro)
    }

    pub(crate) fn em_letras(&self) -> String {
        self.resumo.iter().fold(String::with_capacity(64), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        })
    }
}

/// Lê o arquivo uma vez e devolve a marca dos primeiros `corte` bytes, a do arquivo inteiro e o que vem depois do
/// corte. Com corte zero, o resto não é guardado.
pub(crate) fn ler_de_volta(caminho: &Path, corte: u64) -> io::Result<(Marca, Marca, Vec<u8>)> {
    let mut arquivo = File::open(caminho)?;
    let mut inteiro = Sha256::new();
    let mut lidos = 0u64;
    let mut pedaco = vec![0u8; 1 << 20];
    while lidos < corte {
        let cabe = pedaco.len().min((corte - lidos) as usize);
        let n = arquivo.read(&mut pedaco[..cabe])?;
        if n == 0 {
            break;
        }
        inteiro.update(&pedaco[..n]);
        lidos += n as u64;
    }
    let comeco = Marca { tamanho: lidos, resumo: inteiro.clone().finalize().into() };
    let mut resto = Vec::new();
    loop {
        let n = arquivo.read(&mut pedaco)?;
        if n == 0 {
            break;
        }
        inteiro.update(&pedaco[..n]);
        lidos += n as u64;
        if corte > 0 {
            resto.extend_from_slice(&pedaco[..n]);
        }
    }
    Ok((comeco, Marca { tamanho: lidos, resumo: inteiro.finalize().into() }, resto))
}

/// Vai e volta da interface como texto: o tamanho, um traço e o resumo.
impl fmt::Display for Marca {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}-{}", self.tamanho, self.em_letras())
    }
}

impl fmt::Debug for Marca {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Marca({self})")
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct MarcaInvalida;

impl FromStr for Marca {
    type Err = MarcaInvalida;

    fn from_str(texto: &str) -> Result<Self, MarcaInvalida> {
        let (tamanho, letras) = texto.split_once('-').ok_or(MarcaInvalida)?;
        if letras.len() != 64 || !letras.is_ascii() {
            return Err(MarcaInvalida);
        }
        let mut resumo = [0u8; 32];
        for (i, b) in resumo.iter_mut().enumerate() {
            *b = u8::from_str_radix(&letras[i * 2..i * 2 + 2], 16).map_err(|_| MarcaInvalida)?;
        }
        Ok(Self { tamanho: tamanho.parse().map_err(|_| MarcaInvalida)?, resumo })
    }
}
