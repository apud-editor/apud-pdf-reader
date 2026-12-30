use super::*;

#[test]
fn enderecos_se_estragam_no_mesmo_tamanho_e_os_de_clicar_ficam() {
    let largo = |t: &str| t.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>();
    let quebrado = |antes: &[u8], links, fotos| {
        let mut b = antes.to_vec();
        quebrar(&mut b, links, fotos);
        assert_eq!(b.len(), antes.len());
        b
    };
    assert_eq!(quebrado(b"x HTTP://espia/a", true, true), b"x _______espia/a");
    assert_eq!(quebrado(&largo("https://espia"), true, false), largo("________espia"));
    assert_eq!(quebrado(&largo("\\\\espia\\p"), true, true), largo("C:espia\\p"));
    assert_eq!(quebrado(b"\\\\espia\\p", true, false), b"C:espia\\p");
    // No meio de uma foto, duas barras são acaso; com o tamanho antes, é um nome.
    assert_eq!(quebrado(b"\x90\\\\esp\x01", true, true), b"\x90\\\\esp\x01");
    assert_eq!(quebrado(b"\x09\\\\espia\\p", true, true), b"\x09C:espia\\p");

    let alvo = largo("https://www.exemplo.org");
    let link = [&LINK[..], &(alvo.len() as u32).to_le_bytes(), &alvo].concat();
    assert_eq!(quebrado(&link, true, false), link);
    assert_ne!(quebrado(&link, false, false), link, "num objeto, é de lá que ele se atualiza");
}

#[test]
fn da_lista_de_arquivos_saem_o_modelo_e_a_mala_direta() {
    let letras = |t: &str| [&(t.encode_utf16().count() as u16).to_le_bytes()[..], &t.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>()].concat();
    let lista = |quais: [&str; 10]| [&[0xff, 0xff, 10, 0, 0, 0][..], &quais.map(letras).concat()].concat();
    let antes = lista(["", "http://espia/m.dot", "Título", "", "", "", "Ana", "Ana", "http://espia/d", "x"]);
    let mut tabela = [&b"antes"[..], &antes, b"depois"].concat();
    sem_modelo(&mut tabela, 5, antes.len()).unwrap();
    let mut certo = lista(["", "", "Título", "", "", "", "Ana", "Ana", "", ""]);
    certo.resize(antes.len(), 0);
    assert_eq!(tabela, [&b"antes"[..], &certo, b"depois"].concat());
}
