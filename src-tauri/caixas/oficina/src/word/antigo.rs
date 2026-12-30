//! O mesmo que limpar.rs, no arquivo .doc antigo, que não é XML: nada muda de tamanho nem de lugar, só se apaga o
//! endereço. A forma dele é a do [MS-DOC], da Microsoft.

use super::limpar::campo_pode;
use std::io::{Cursor, Read, Seek, Write};

/// Diz que o que vem depois é o endereço de um link em que se clica.
const LINK: [u8; 16] = [0xe0, 0xc9, 0xea, 0x79, 0xf9, 0xba, 0xce, 0x11, 0x8c, 0x82, 0x00, 0xaa, 0x00, 0x4b, 0xa9, 0x0b];
const PROTOCOLOS: [&str; 8] = ["http://", "https://", "ftp://", "file://", "mhtml:", "res://", "smb://", "dav://"];

pub enum Antigo {
    Limpo(Vec<u8>),
    ComSenha,
    /// Mais velho que o Word 97, ou estragado.
    NaoSeEntende,
}

pub fn doc(bytes: &[u8]) -> Antigo {
    limpar(bytes).unwrap_or(Antigo::NaoSeEntende)
}

type Pasta = cfb::CompoundFile<Cursor<Vec<u8>>>;

fn ler(pasta: &mut Pasta, nome: &std::path::Path) -> Option<Vec<u8>> {
    let mut v = Vec::new();
    pasta.open_stream(nome).ok()?.read_to_end(&mut v).ok()?;
    Some(v)
}

fn gravar(pasta: &mut Pasta, nome: &std::path::Path, antes: &[u8], depois: &[u8]) -> Option<()> {
    if antes == depois {
        return Some(());
    }
    let mut fluxo = pasta.open_stream(nome).ok()?;
    fluxo.rewind().ok()?;
    fluxo.write_all(depois).ok()?;
    fluxo.flush().ok()
}

fn curto(b: &[u8], em: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(em..em + 2)?.try_into().ok()?))
}

fn longo(b: &[u8], em: usize) -> Option<usize> {
    Some(u32::from_le_bytes(b.get(em..em + 4)?.try_into().ok()?) as usize)
}

fn limpar(bytes: &[u8]) -> Option<Antigo> {
    let mut pasta = cfb::CompoundFile::open(Cursor::new(bytes.to_vec())).ok()?;
    let raiz = std::path::Path::new("/");
    if pasta.exists(raiz.join("EncryptedPackage")) {
        return Some(Antigo::ComSenha);
    }
    let texto = raiz.join("WordDocument");
    let inteiro = ler(&mut pasta, &texto)?;
    if curto(&inteiro, 0)? != 0xa5ec || curto(&inteiro, 2)? < 0xc1 {
        return None;
    }
    let jeito = curto(&inteiro, 10)?;
    if jeito & 0x100 != 0 {
        return Some(Antigo::ComSenha);
    }
    let tabela = raiz.join(if jeito & 0x200 != 0 { "1Table" } else { "0Table" });
    let antes = ler(&mut pasta, &tabela)?;

    let mut sem_campos = inteiro.clone();
    apagar_campos(&mut sem_campos, &antes)?;
    gravar(&mut pasta, &texto, &inteiro, &sem_campos)?;

    let mut depois = antes.clone();
    sem_modelo(&mut depois, longo(&inteiro, 0x19a)?, longo(&inteiro, 0x19e)?);
    quebrar(&mut depois, true, false);
    gravar(&mut pasta, &tabela, &antes, &depois)?;

    let outros: Vec<_> = pasta
        .walk()
        .filter(|e| e.is_stream())
        .map(|e| (e.path().to_path_buf(), e.name().to_string(), e.len()))
        .collect();
    for (caminho, nome, tamanho) in outros {
        // As figuras da página ficam em "Data"; de um objeto, só o que diz de onde ele veio.
        let dados = caminho == raiz.join("Data");
        if dados || caminho.starts_with("/ObjectPool") && nome.starts_with(['\u{1}', '\u{3}']) && tamanho < 1 << 20 {
            let antes = ler(&mut pasta, &caminho)?;
            let mut depois = antes.clone();
            quebrar(&mut depois, dados, true);
            gravar(&mut pasta, &caminho, &antes, &depois)?;
        }
    }
    pasta.flush().ok()?;
    Some(Antigo::Limpo(pasta.into_inner().into_inner()))
}

/// A lista dos arquivos a que este se liga: o modelo e os da mala direta ficam sem nome. Os outros andam para a frente, e
/// o que sobra no fim é zero.
fn sem_modelo(tabela: &mut [u8], de: usize, tamanho: usize) -> Option<()> {
    const MODELO_E_MALA_DIRETA: [usize; 3] = [1, 8, 9];
    let lista = tabela.get_mut(de..de.checked_add(tamanho)?)?;
    if curto(lista, 0)? != 0xffff {
        return None;
    }
    let (quantos, extra) = (curto(lista, 2)? as usize, curto(lista, 4)? as usize);
    let mut nova = lista[..6].to_vec();
    let mut i = 6;
    for k in 0..quantos {
        let letras = curto(lista, i)? as usize * 2;
        let resto = lista.get(i + 2 + letras..i + 2 + letras + extra)?;
        if MODELO_E_MALA_DIRETA.contains(&k) {
            nova.extend([0, 0]);
        } else {
            nova.extend(&lista[i..i + 2 + letras]);
        }
        nova.extend(resto);
        i += 2 + letras + extra;
    }
    nova.resize(lista.len(), 0);
    lista.copy_from_slice(&nova);
    Some(())
}

/// O código dos campos que buscam fora vira espaço. O que eles mostram fica.
fn apagar_campos(texto: &mut [u8], tabela: &[u8]) -> Option<()> {
    let de = longo(texto, 0x1a2)?;
    let clx = tabela.get(de..de.checked_add(longo(texto, 0x1a6)?)?)?;
    let mut i = 0;
    while *clx.get(i)? == 1 {
        i += 3 + curto(clx, i + 1)? as usize;
    }
    if *clx.get(i)? != 2 {
        return None;
    }
    let plc = clx.get(i + 5..i + 5 + longo(clx, i + 1)?)?;
    let pedacos = plc.len().checked_sub(4)? / 12;

    #[derive(Default)]
    struct Campo {
        codigo: String,
        onde: Vec<(usize, usize)>,
        no_resultado: bool,
        comeca_com_outro: bool,
    }
    let mut campos: Vec<Campo> = Vec::new();
    let mut apagar = Vec::new();
    for p in 0..pedacos {
        let letras = longo(plc, 4 * (p + 1))?.checked_sub(longo(plc, 4 * p)?)?;
        let fc = longo(plc, 4 * (pedacos + 1) + 8 * p + 2)?;
        let (inicio, largura) = if fc & 0x4000_0000 != 0 { ((fc & 0x3fff_ffff) / 2, 1) } else { (fc & 0x3fff_ffff, 2) };
        texto.get(inicio..inicio.checked_add(letras.checked_mul(largura)?)?)?;
        for k in 0..letras {
            let em = inicio + k * largura;
            let c = if largura == 1 { texto[em] as u16 } else { curto(texto, em)? };
            match c {
                0x13 => {
                    if let Some(fora) = campos.last_mut().filter(|c| !c.no_resultado && c.codigo.trim().is_empty()) {
                        fora.comeca_com_outro = true;
                    }
                    campos.push(Campo::default());
                }
                0x14 => {
                    if let Some(c) = campos.last_mut() {
                        c.no_resultado = true;
                    }
                }
                0x15 => {
                    if let Some(c) = campos.pop() {
                        if !campo_pode(&c.codigo, c.comeca_com_outro) {
                            apagar.extend(c.onde);
                        }
                    }
                    if let Some(fora) = campos.last_mut().filter(|c| !c.no_resultado) {
                        fora.codigo.push(' ');
                    }
                }
                _ => {
                    if let Some(campo) = campos.last_mut().filter(|c| !c.no_resultado) {
                        campo.codigo.push(char::from_u32(c as u32).unwrap_or('?'));
                        campo.onde.push((em, largura));
                    }
                }
            }
        }
    }
    for (em, largura) in apagar {
        texto[em..em + largura].copy_from_slice(&[b' ', 0][..largura]);
    }
    Some(())
}

/// Estraga os endereços, no mesmo tamanho. `com_links`: os de clicar ficam. `com_fotos`: no meio podem vir fotos, em que
/// quase tudo acontece por acaso, e aí só vale o que não pode ser acaso.
fn quebrar(b: &mut [u8], com_links: bool, com_fotos: bool) {
    let mut i = 0;
    while i < b.len() {
        // O número entre a marca e o endereço é o tamanho dele, em bytes.
        if com_links && b[i..].starts_with(&LINK) {
            i += 20 + longo(b, i + 16).unwrap_or(0).min(64 << 10);
            continue;
        }
        for largura in [1, 2] {
            for p in PROTOCOLOS {
                if diz(&b[i..], p, largura) {
                    b[i..i + p.len() * largura].iter_mut().step_by(largura).for_each(|c| *c = b'_');
                }
            }
            if diz(&b[i..], "\\\\", largura) && da_rede(b, i, largura, com_fotos) {
                (b[i], b[i + largura]) = (b'C', b':');
            }
        }
        i += 1;
    }
}

fn diz(b: &[u8], o_que: &str, largura: usize) -> bool {
    b.len() >= o_que.len() * largura && o_que.bytes().enumerate().all(|(k, c)| b[k * largura].eq_ignore_ascii_case(&c) && (largura == 1 || b[k * largura + 1] == 0))
}

/// `\\servidor\pasta`. Numa letra por byte, no meio de fotos, só com o tamanho dele escrito antes, como o Word escreve.
fn da_rede(b: &[u8], i: usize, largura: usize, com_fotos: bool) -> bool {
    let nome = b[i + 2 * largura..].chunks_exact(largura).take(260).take_while(|c| (c[0].is_ascii_alphanumeric() || b"._-@%$\\/ ".contains(&c[0])) && (largura == 1 || c[1] == 0)).count();
    nome >= 3 && (largura == 2 || !com_fotos || i > 0 && b[i - 1] as usize >= 5 && nome + 2 >= b[i - 1] as usize)
}

#[cfg(test)]
#[path = "antigo_testes.rs"]
mod testes;
