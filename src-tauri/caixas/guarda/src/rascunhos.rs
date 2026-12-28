//! Os rascunhos: o que a pessoa fez num PDF e ainda não mandou salvar, guardado na pasta do programa para uma queda não
//! levar. O PDF não se abre nem se muda aqui, e nada se escreve na pasta dele.
//!
//! Cada rascunho é um arquivo só, e o novo só tira o antigo depois de estar inteiro no disco: em qualquer instante há um
//! que se lê. O nome não diz de que PDF é. No Windows, o que está dentro vai cifrado para o usuário (DPAPI): outra pessoa
//! deste computador, ou quem levar o disco, não lê.

use crate::sistema;
use crate::{criar, Marca, NaoGravou};
use std::fs;
use std::path::{Path, PathBuf};

const FINAL: &str = ".rascunho";
const ABERTO: u8 = b'A';
const CIFRADO: u8 = b'C';

/// Guarda o rascunho deste PDF no lugar do que havia. `so_cifrado`: o PDF tem senha, e o que saiu dele não pode ficar
/// aberto no disco. Devolve `false` se o sistema não cifra: aí não se guarda nada.
pub fn guardar_rascunho(pasta: &Path, caminho: &str, marca: &str, conteudo: &[u8], so_cifrado: bool) -> Result<bool, NaoGravou> {
    let dentro = [&(caminho.len() as u32).to_le_bytes(), caminho.as_bytes(), conteudo].concat();
    let arquivo = match sistema::cifrar(&dentro) {
        Some(cifrado) => [&[CIFRADO], &cifrado[..]].concat(),
        None if so_cifrado => return Ok(false),
        None => [&[ABERTO], &dentro[..]].concat(),
    };
    fs::create_dir_all(pasta).map_err(|e| NaoGravou::Outro(e.to_string()))?;
    let antigos = deste(pasta, caminho);
    let vez = antigos.last().map_or(0, |a| a.vez + 1);
    criar(&pasta.join(format!("{}-{}-{vez:016x}{FINAL}", resumo(&igual(caminho)), resumo(marca))), &arquivo)?;
    apagar(&antigos)?;
    Ok(true)
}

/// O rascunho deste PDF, se há. O PDF que mudou de pasta ou de nome se acha pela `marca`, quando não há mais, no lugar
/// antigo, um arquivo do mesmo tamanho; aí o rascunho passa a ser deste caminho.
pub fn achar_rascunho(pasta: &Path, caminho: &str, marca: &str) -> Option<Vec<u8>> {
    // O mais novo que se lê.
    if let Some(r) = deste(pasta, caminho).iter().rev().find_map(ler) {
        return Some(r.conteudo);
    }
    // Um PDF estragado, que só se leu na memória, não tem marca: vale só o caminho.
    let tamanho: u64 = marca.split_once('-')?.0.parse().ok()?;
    let marca_curta = resumo(marca);
    let mut candidatos: Vec<Arquivo> = todos(pasta).into_iter().filter(|a| a.marca == marca_curta).collect();
    candidatos.sort_by_key(|a| a.vez);
    let ficou_sem_pdf = |r: &Lido| fs::metadata(&r.caminho).map_or(true, |m| m.len() != tamanho);
    let (arquivo, lido) = candidatos.into_iter().rev().find_map(|a| ler(&a).filter(ficou_sem_pdf).map(|r| (a, r)))?;
    if guardar_rascunho(pasta, caminho, marca, &lido.conteudo, lido.cifrado) == Ok(true) {
        let _ = apagar(&deste_resumo(pasta, &arquivo.caminho));
    }
    Some(lido.conteudo)
}

/// O que faltava já está no PDF, ou a pessoa não quis salvar.
pub fn apagar_rascunho(pasta: &Path, caminho: &str) -> Result<(), NaoGravou> {
    apagar(&deste(pasta, caminho))
}

/// Tira o que uma queda deixou pela metade. Só ao abrir o programa, quando ninguém está gravando.
pub fn varrer_rascunhos(pasta: &Path) {
    for entrada in fs::read_dir(pasta).into_iter().flatten().flatten() {
        if entrada.file_name().to_string_lossy().ends_with(".tmp") {
            let _ = fs::remove_file(entrada.path());
        }
    }
}

struct Arquivo {
    onde: PathBuf,
    /// O resumo do caminho do PDF.
    caminho: String,
    marca: String,
    vez: u64,
}

struct Lido {
    caminho: String,
    conteudo: Vec<u8>,
    cifrado: bool,
}

/// No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. Como em src/ponte/loja-no-pdf.ts.
fn igual(caminho: &str) -> String {
    caminho.replace('/', "\\").to_lowercase()
}

fn resumo(texto: &str) -> String {
    Marca::de(texto.as_bytes()).em_letras()[..32].into()
}

fn todos(pasta: &Path) -> Vec<Arquivo> {
    let entradas = fs::read_dir(pasta).into_iter().flatten().flatten();
    entradas
        .filter_map(|e| {
            let nome = e.file_name().into_string().ok()?;
            let mut partes = nome.strip_suffix(FINAL)?.split('-').map(String::from);
            let (caminho, marca, vez) = (partes.next()?, partes.next()?, partes.next()?);
            Some(Arquivo { onde: e.path(), caminho, marca, vez: u64::from_str_radix(&vez, 16).ok()? })
        })
        .collect()
}

/// Do mais antigo ao mais novo. Quase sempre um só.
fn deste_resumo(pasta: &Path, resumo: &str) -> Vec<Arquivo> {
    let mut v: Vec<_> = todos(pasta).into_iter().filter(|a| a.caminho == resumo).collect();
    v.sort_by_key(|a| a.vez);
    v
}

fn deste(pasta: &Path, caminho: &str) -> Vec<Arquivo> {
    deste_resumo(pasta, &resumo(&igual(caminho)))
}

fn ler(arquivo: &Arquivo) -> Option<Lido> {
    let bytes = crate::ler(&arquivo.onde).ok()?;
    let (&jeito, resto) = bytes.split_first()?;
    let dentro = match jeito {
        ABERTO => resto.to_vec(),
        CIFRADO => sistema::decifrar(resto)?,
        _ => return None,
    };
    let tamanho = u32::from_le_bytes(dentro.get(..4)?.try_into().ok()?) as usize;
    let caminho = String::from_utf8(dentro.get(4..4 + tamanho)?.to_vec()).ok()?;
    Some(Lido { caminho, conteudo: dentro[4 + tamanho..].to_vec(), cifrado: jeito == CIFRADO })
}

fn apagar(arquivos: &[Arquivo]) -> Result<(), NaoGravou> {
    // Um que não saiu não segura os outros.
    arquivos.iter().map(|a| crate::apagar_o_nosso(&a.onde)).fold(Ok(()), Result::and)
}
