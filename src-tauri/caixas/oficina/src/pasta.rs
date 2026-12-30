//! Uma pasta temporária só de um trabalho, que some com ele. Serve ao navegador que imprime (folhas.rs) e ao Word
//! (word.rs), que não trabalham da memória.

use std::fs;
use std::hash::{BuildHasher, Hasher};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Todas começam assim, na pasta temporária do Windows.
const NOME: &str = "apud-pdf-reader-trabalho-";
/// O que sobrou de um computador que desligou no meio se apaga depois disto.
const VELHA: Duration = Duration::from_secs(24 * 3600);
/// Quem usava a pasta pode levar um instante para largá-la.
const INSISTE: u32 = 60;

#[derive(Debug)]
pub struct Pasta(PathBuf);

impl Pasta {
    pub fn nova() -> io::Result<Self> {
        let em = std::env::temp_dir();
        varrer(&em);
        for _ in 0..8 {
            let acaso = std::collections::hash_map::RandomState::new().build_hasher().finish();
            let p = em.join(format!("{NOME}{acaso:016x}"));
            match fs::create_dir(&p) {
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                feito => return feito.map(|()| Self(p)),
            }
        }
        Err(io::ErrorKind::AlreadyExists.into())
    }

    pub fn caminho(&self) -> &Path {
        &self.0
    }
}

impl Drop for Pasta {
    fn drop(&mut self) {
        let p = std::mem::take(&mut self.0);
        if apagada(&p) {
            return;
        }
        std::thread::spawn(move || {
            for _ in 0..INSISTE {
                std::thread::sleep(Duration::from_millis(500));
                if apagada(&p) {
                    break;
                }
            }
        });
    }
}

fn apagada(p: &Path) -> bool {
    fs::remove_dir_all(p).is_ok() || !p.exists()
}

fn varrer(em: &Path) {
    for e in fs::read_dir(em).into_iter().flatten().flatten() {
        let nossa = e.file_name().to_str().is_some_and(|n| n.starts_with(NOME));
        let velha = || e.metadata().and_then(|m| m.modified()).is_ok_and(|m| SystemTime::now().duration_since(m).is_ok_and(|t| t > VELHA));
        if nossa && e.file_type().is_ok_and(|t| t.is_dir()) && velha() {
            let _ = fs::remove_dir_all(e.path());
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn some_com_o_que_tem_dentro_e_leva_a_que_sobrou_de_ontem() {
        let em = std::env::temp_dir();
        let (velha, nova_de_outro) = (em.join(format!("{NOME}velha")), em.join(format!("{NOME}de-outro")));
        for p in [&velha, &nova_de_outro] {
            fs::create_dir_all(p).unwrap();
            fs::write(p.join("contrato.docx"), "x").unwrap();
        }
        // No Windows, só se abre uma pasta para mudar a data pedindo as permissões dela.
        let ontem = SystemTime::now() - VELHA - Duration::from_secs(60);
        let mudou = fs::File::open(&velha).and_then(|f| f.set_modified(ontem)).is_ok();
        let pasta = Pasta::nova().unwrap();
        fs::write(pasta.caminho().join("a.pdf"), "x").unwrap();
        let onde = pasta.caminho().to_path_buf();
        assert!(!mudou || !velha.exists());
        assert!(nova_de_outro.exists(), "a de um trabalho que está andando fica");
        drop(pasta);
        assert!(!onde.exists());
        for p in [velha, nova_de_outro] {
            let _ = fs::remove_dir_all(p);
        }
    }
}
