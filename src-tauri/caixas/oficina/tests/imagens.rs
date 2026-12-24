//! Imagens em PDF pela oficina de verdade: um pedido por imagem, o andamento, o cancelar e o que falta no disco.

use leitor_oficina::{FolhaDeImagem, Motivo, Oficina, Retangulo};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

fn oficina() -> Oficina {
    Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into())
}

/// Uma BMP de 2 × 2 pontos, escrita à mão: os testes daqui não precisam de mais que isso.
fn foto(nome: &str) -> PathBuf {
    let caminho = Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome);
    let mut bmp = b"BM".to_vec();
    for campo in [70u32, 0, 54, 40, 2, 2] {
        bmp.extend_from_slice(&campo.to_le_bytes());
    }
    bmp.extend_from_slice(&[1, 0, 24, 0]);
    for campo in [0u32, 16, 2835, 2835, 0, 0] {
        bmp.extend_from_slice(&campo.to_le_bytes());
    }
    bmp.extend_from_slice(&[255, 0, 0, 0, 255, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0]);
    std::fs::write(&caminho, bmp).unwrap();
    caminho
}

fn folha(caminho: PathBuf) -> FolhaDeImagem {
    FolhaDeImagem { caminho, largura: 100.0, altura: 100.0, imagem: Retangulo { x: 0.0, y: 0.0, largura: 100.0, altura: 100.0 } }
}

#[test]
fn monta_um_pdf_conta_as_folhas_e_o_pdfium_abre() {
    let mut andou = Vec::new();
    let folhas = vec![folha(foto("um.bmp")), folha(foto("dois.bmp")), folha(foto("tres.bmp"))];
    let pdf = oficina().imagens_em_pdf(folhas, &AtomicBool::new(false), |n| andou.push(n)).unwrap();
    assert_eq!(andou, [1, 2, 3]);
    let saida = Path::new(env!("CARGO_TARGET_TMPDIR")).join("tres fotos.pdf");
    std::fs::write(&saida, pdf).unwrap();
    assert_eq!(oficina().ler(&saida, "").unwrap().lido.paginas, 3);
}

#[test]
fn a_que_sumiu_e_a_seguinte_a_ultima_contada() {
    let mut andou = 0;
    let folhas = vec![folha(foto("esta.bmp")), folha("/nao/existe.jpg".into())];
    let erro = oficina().imagens_em_pdf(folhas, &AtomicBool::new(false), |n| andou = n).unwrap_err();
    assert_eq!((erro.motivo, andou), (Motivo::Sumiu, 1));
}

#[test]
fn quem_cancela_no_meio_nao_recebe_pdf() {
    let parar = AtomicBool::new(false);
    let folhas = vec![folha(foto("a.bmp")), folha(foto("b.bmp"))];
    let erro = oficina().imagens_em_pdf(folhas, &parar, |_| parar.store(true, Ordering::Relaxed)).unwrap_err();
    assert_eq!(erro.motivo, Motivo::Cancelou);
}
