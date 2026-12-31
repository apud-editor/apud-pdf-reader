//! Converter em PDF/A pela oficina, em outro processo, como a tela faz (src/ponte/pdf-a.ts). O que a cópia tem de ter está
//! em src/pdf_a/testes.rs; aqui, a conversa: o original que não muda, cancelar e a senha.

use leitor_oficina::pdf_a::conferir::conferir;
use leitor_oficina::{Motivo, Oficina};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

fn oficina() -> Oficina {
    Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into())
}

fn prova(nome: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs").join(nome)
}

#[test]
fn sai_uma_copia_e_o_original_nao_muda_nem_um_byte() {
    let segue = AtomicBool::new(false);
    for (nome, senha) in [("horta.pdf", ""), ("anotado-em-outro.pdf", ""), ("ficha-com-senha.pdf", "vaso"), ("pdf-a/som-video-e-anexos.pdf", "")] {
        let original = Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome.replace('/', "-"));
        std::fs::copy(prova(nome), &original).unwrap();
        let antes = (std::fs::read(&original).unwrap(), std::fs::metadata(&original).unwrap().modified().unwrap());
        let mut andou = Vec::new();
        let (dito, copia) = oficina().em_pdf_a(&original, senha, &segue, |foi| andou.push(foi)).unwrap();
        assert!(!dito.ja_era);
        assert_eq!(conferir(&copia), [], "{nome}");
        assert_eq!((std::fs::read(&original).unwrap(), std::fs::metadata(&original).unwrap().modified().unwrap()), antes, "{nome}");
        assert!(andou.is_sorted() && andou.last() == Some(&1.0), "{andou:?}");
    }
}

#[test]
fn o_que_ja_e_pdf_a_nao_ganha_copia() {
    let (dito, copia) = oficina().em_pdf_a(&prova("pdf-a/do-libreoffice-a2.pdf"), "", &AtomicBool::new(false), |_| {}).unwrap();
    assert!(dito.ja_era && copia.is_empty(), "{dito:?}");
}

#[test]
fn cada_erro_diz_o_que_e() {
    let (oficina, segue) = (oficina(), AtomicBool::new(false));
    for (nome, senha, motivo) in [
        ("senha.pdf", "", Motivo::PedeSenha),
        ("senha.pdf", "errada", Motivo::SenhaErrada),
        ("estragado.pdf", "", Motivo::Estragado),
        ("pdf-a/folha-enorme.pdf", "", Motivo::NaoViraPdfA),
    ] {
        assert_eq!(oficina.em_pdf_a(&prova(nome), senha, &segue, |_| {}).unwrap_err().motivo, motivo, "{nome}");
    }
    // Depois de um erro, a mesma oficina continua a servir.
    assert!(oficina.em_pdf_a(&prova("horta.pdf"), "", &segue, |_| {}).is_ok());
}

#[test]
fn cancelar_responde_logo() {
    let parar = AtomicBool::new(false);
    let mut quando = Instant::now();
    let falha = oficina().em_pdf_a(&prova("horta.pdf"), "", &parar, |_| {
        parar.store(true, Ordering::Relaxed);
        quando = Instant::now();
    });
    assert_eq!(falha.unwrap_err().motivo, Motivo::Cancelou);
    assert!(quando.elapsed() < Duration::from_millis(500), "{:?}", quando.elapsed());
}
