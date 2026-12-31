//! As letras instaladas no computador, pelo nome. Só se lê o começo de cada arquivo, e só quando um PDF usa uma letra que
//! não traz. Uma letra só entra no PDF se ela mesma diz que pode.

use super::reserva::simples;
use crate::cobrir::fontes::{embrulhar, tabelas};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// De cada nome, o arquivo e onde a letra começa nele: um arquivo pode ter várias.
type Lista = HashMap<String, (PathBuf, u64)>;

/// A de cada pedido de pastas, para não ler tudo a cada letra.
static LISTAS: Mutex<Vec<(Vec<PathBuf>, Arc<Lista>)>> = Mutex::new(Vec::new());

/// As pastas em que o Windows guarda as letras: as de todos e as desta pessoa.
pub fn pastas() -> Vec<PathBuf> {
    let em = |variavel: &str, resto: &[&str]| std::env::var_os(variavel).map(|v| resto.iter().fold(PathBuf::from(v), |p, r| p.join(r)));
    if cfg!(windows) { [em("WINDIR", &["Fonts"]), em("LOCALAPPDATA", &["Microsoft", "Windows", "Fonts"])].into_iter().flatten().collect() } else { Vec::new() }
}

/// `nome`: já simples. `None`: não há, ou ela não deixa ir dentro de um PDF.
pub fn procurar(nome: &str, pastas: &[PathBuf]) -> Option<Vec<u8>> {
    if pastas.is_empty() {
        return None;
    }
    let lista = {
        let mut listas = LISTAS.lock().ok()?;
        match listas.iter().find(|(p, _)| p == pastas) {
            Some((_, l)) => l.clone(),
            None => {
                let l = Arc::new(ler_pastas(pastas));
                listas.push((pastas.to_vec(), l.clone()));
                l
            }
        }
    };
    let (caminho, onde) = lista.get(nome)?;
    let b = std::fs::read(caminho).ok()?;
    let b = if *onde == 0 { b } else { sozinha(&b, *onde as usize)? };
    pode_ir(&b).then_some(b)
}

fn ler_pastas(pastas: &[PathBuf]) -> Lista {
    let mut lista = Lista::new();
    for caminho in pastas.iter().filter_map(|p| std::fs::read_dir(p).ok()).flatten().filter_map(|a| Some(a.ok()?.path())) {
        let final_do_nome = caminho.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
        if matches!(&final_do_nome[..], "ttf" | "otf" | "ttc") {
            for (nome, onde) in nomes_do(&caminho).unwrap_or_default() {
                lista.entry(nome).or_insert_with(|| (caminho.clone(), onde));
            }
        }
    }
    lista
}

fn nomes_do(caminho: &Path) -> Option<Vec<(String, u64)>> {
    let mut a = File::open(caminho).ok()?;
    let mut ler = |de: u64, quantos: usize| -> Option<Vec<u8>> {
        let mut b = vec![0; quantos];
        a.seek(SeekFrom::Start(de)).ok()?;
        a.read_exact(&mut b).ok()?;
        Some(b)
    };
    let n32 = |b: &[u8], i: usize| b.get(i..i + 4).map(|p| u32::from_be_bytes([p[0], p[1], p[2], p[3]]));
    let cabeca = ler(0, 12)?;
    let comecos: Vec<u64> = if cabeca.starts_with(b"ttcf") {
        let quantas = n32(&cabeca, 8)?.min(64) as usize;
        ler(12, 4 * quantas)?.chunks(4).filter_map(|p| Some(n32(p, 0)?.into())).collect()
    } else {
        vec![0]
    };
    let mut achados = Vec::new();
    for onde in comecos {
        let quantas = u16::from_be_bytes(ler(onde + 4, 2)?.try_into().ok()?);
        let indice = ler(onde + 12, 16 * usize::from(quantas))?;
        let Some(linha) = indice.chunks(16).find(|l| l.starts_with(b"name")) else { continue };
        let tabela = ler(n32(linha, 8)?.into(), n32(linha, 12)?.min(1 << 20) as usize)?;
        let nomes = ttf_parser::name::Table::parse(&tabela)?.names;
        achados.extend(nomes.into_iter().filter(|n| matches!(n.name_id, 4 | 6)).filter_map(|n| n.to_string()).map(|n| (simples(&n), onde)));
    }
    Some(achados)
}

/// Uma das letras de um arquivo que traz várias.
fn sozinha(b: &[u8], onde: usize) -> Option<Vec<u8>> {
    let n32 = |i: usize| b.get(i..i + 4).map(|p| u32::from_be_bytes([p[0], p[1], p[2], p[3]]) as usize);
    let quantas = usize::from(u16::from_be_bytes(b.get(onde + 4..onde + 6)?.try_into().ok()?));
    let partes: Vec<([u8; 4], &[u8])> = (0..quantas).map(|i| {
        let l = onde + 12 + 16 * i;
        Some((b.get(l..l + 4)?.try_into().ok()?, b.get(n32(l + 8)?..n32(l + 8)?.checked_add(n32(l + 12)?)?)?))
    }).collect::<Option<_>>()?;
    Some(embrulhar(b.get(onde..onde + 4)?.try_into().ok()?, &partes))
}

/// O que quem fez a letra permite: ir dentro de um documento, e só com os sinais usados.
fn pode_ir(b: &[u8]) -> bool {
    let Some(os2) = tabelas(b).and_then(|t| t.get(b"OS/2").copied()) else { return false };
    let Some(p) = os2.get(8..10).map(|p| u16::from_be_bytes([p[0], p[1]])) else { return false };
    matches!(p & 0xf, 0 | 4 | 8) && p & 0x0300 == 0
}

#[cfg(test)]
mod testes {
    use super::*;

    fn pasta() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../src/leitura/motor/letras")
    }

    #[test]
    fn acha_pelos_dois_nomes_e_so_da_a_que_deixa() {
        let p = [pasta()];
        for nome in ["liberationsansbold", "liberationsansbolditalic"] {
            assert!(procurar(nome, &p).is_some(), "{nome}");
        }
        assert!(procurar("horta", &p).is_none());
        assert!(procurar("liberationsansbold", &[]).is_none());

        let mut b = std::fs::read(pasta().join("LiberationSans-Bold.ttf")).unwrap();
        assert!(pode_ir(&b));
        let i = b.windows(4).position(|j| j == b"OS/2").unwrap();
        let onde = u32::from_be_bytes(b[i + 8..i + 12].try_into().unwrap()) as usize;
        for (tipo, pode) in [(0x0002u16, false), (0x0004, true), (0x0008, true), (0x0108, false), (0x0208, false)] {
            b[onde + 8..onde + 10].copy_from_slice(&tipo.to_be_bytes());
            assert_eq!(pode_ir(&b), pode, "{tipo:x}");
        }
    }
}
