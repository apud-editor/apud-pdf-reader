//! Remontar: o que estava estragado passa a abrir inteiro, só na memória.

use leitor_oficina::pedidos::{ler, remontar};
use leitor_oficina::Motivo;
use std::path::Path;

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs").join(nome)).unwrap()
}

#[test]
fn abre_o_que_da_e_diz_o_que_se_perdeu() {
    for (nome, senha, perdidas) in [
        ("pagina-estragada.pdf", "", &[4][..]),
        ("sem-indice.pdf", "", &[]),
        ("conteudo-estragado.pdf", "", &[4]),
        ("horta.pdf", "", &[]),
        ("senha.pdf", "vaso", &[]),
        ("cortado.pdf", "", &[]),
    ] {
        let r = remontar(&prova(nome), senha).unwrap_or_else(|e| panic!("{nome}: {e}"));
        std::fs::write(Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("remontado-{nome}")), &r.pdf).unwrap();
        assert_eq!(r.perdidas, perdidas, "{nome}");
        assert_eq!(ler(&r.pdf, senha).unwrap().paginas, 6, "{nome}");
    }
    assert_eq!(remontar(&prova("estragado.pdf"), "").err().unwrap().motivo, Motivo::Estragado);
    assert_eq!(remontar(&prova("senha.pdf"), "").err().unwrap().motivo, Motivo::PedeSenha);
}
