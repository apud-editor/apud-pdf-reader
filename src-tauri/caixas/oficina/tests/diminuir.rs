//! Diminuir: o que muda, o que não pode mudar e o que se diz disso. Os PDFs vêm de tests/fazer.py e de testes/pdfs.

use leitor_oficina::diminuir::{diminuir, Diminuindo};
use leitor_oficina::pedidos::ler;
use leitor_oficina::senha::colocar;
use leitor_oficina::Motivo;
use lopdf::{Document, Object};
use std::collections::BTreeMap;
use std::path::Path;

fn pdf(nome: &str) -> Vec<u8> {
    let aqui = Path::new(env!("CARGO_MANIFEST_DIR"));
    let dos_dois = [aqui.join("tests/pdfs"), aqui.join("../../../testes/pdfs")];
    dos_dois.iter().find_map(|p| std::fs::read(p.join(nome)).ok()).unwrap_or_else(|| panic!("falta {nome}"))
}

fn guardar(nome: &str, bytes: &[u8]) {
    std::fs::write(Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome), bytes).unwrap();
}

/// As figuras de cada página, pelo nome: o jeito de guardar, a largura e o conteúdo.
fn figuras(bytes: &[u8]) -> BTreeMap<String, (String, i64, Vec<u8>)> {
    let doc = Document::load_mem(bytes).unwrap();
    let mut achadas = BTreeMap::new();
    for pagina in doc.page_iter() {
        let recursos = doc.get_dictionary(pagina).unwrap().get_deref(b"Resources", &doc).unwrap().as_dict().unwrap();
        let Ok(figuras) = recursos.get_deref(b"XObject", &doc).and_then(Object::as_dict) else { continue };
        for (nome, _) in figuras {
            let mut s = figuras.get_deref(nome, &doc).unwrap().as_stream().unwrap();
            if let Ok(dentro) = s.dict.get_deref(b"Resources", &doc) {
                s = dentro.as_dict().unwrap().get_deref(b"XObject", &doc).unwrap().as_dict().unwrap().get_deref(b"Dentro", &doc).unwrap().as_stream().unwrap();
            }
            let filtro = String::from_utf8(s.filters().unwrap()[0].to_vec()).unwrap();
            achadas.insert(String::from_utf8(nome.clone()).unwrap(), (filtro, s.dict.get(b"Width").unwrap().as_i64().unwrap(), s.content.clone()));
        }
    }
    achadas
}

fn textos(bytes: &[u8]) -> Vec<Vec<u8>> {
    let doc = Document::load_mem(bytes).unwrap();
    doc.page_iter().map(|p| doc.get_page_content(p)).collect()
}

#[test]
fn as_fotos_que_se_sabe_refazer_encolhem_e_as_outras_ficam_iguais() {
    let antes = pdf("fotos.pdf");
    let (dito, depois) = diminuir(&antes, "", 300_000).unwrap();
    assert!(dito.cabe && depois.len() <= 300_000 && dito.depois == depois.len(), "{dito:?}");
    assert_eq!(dito.antes, antes.len());
    guardar("fotos-menor.pdf", &depois);
    let (a, d) = (figuras(&antes), figuras(&depois));
    // Jpeg, cinza, crua, a transparente, a de dentro de um desenho, a de cores ao contrário e a repetida.
    for nome in ["F0", "F1", "F2", "F3", "F4", "F10", "F11"] {
        assert_eq!(d[nome].0, "DCTDecode", "{nome}");
        assert!(d[nome].2.len() < a[nome].2.len(), "{nome} não encolheu");
        assert!(d[nome].1 <= a[nome].1);
    }
    // A mesma foto, guardada duas vezes, vira uma.
    assert_eq!(d["F0"].2, d["F11"].2);
    // CMYK, JPEG 2000, a de cores contadas, a preto e branco e a que tem uma cor transparente.
    for nome in ["F5", "F6", "F7", "F8", "F9"] {
        assert_eq!((&d[nome].0, d[nome].1), (&a[nome].0, a[nome].1), "{nome}");
        assert!(d[nome].2.len() <= a[nome].2.len());
    }
    assert_eq!(d["F5"].2, a["F5"].2);
    assert_eq!(d["F6"].2, a["F6"].2);
}

#[test]
fn quando_cabe_sem_perder_nada_as_fotos_nao_se_tocam() {
    let antes = pdf("fotos.pdf");
    let (dito, depois) = diminuir(&antes, "", 600_000).unwrap();
    assert!(depois.len() < antes.len());
    assert_eq!((dito.fotos, dito.por_polegada), (0, None));
    // Mesmo assim, há uma foto para mostrar.
    assert!(dito.onde.is_some());
    assert_eq!(figuras(&antes)["F2"].2, figuras(&depois)["F2"].2);
}

#[test]
fn so_perde_o_necessario() {
    let mut d = Diminuindo::nova(pdf("fotos.pdf"), "").unwrap();
    while d.andar().unwrap() < 1.0 {}
    let mut ultimo = f64::INFINITY;
    for limite in [600_000, 520_000, 420_000, 330_000, 300_000] {
        let (dito, pdf) = d.para(limite).unwrap();
        assert!(dito.cabe && pdf.len() <= limite, "{limite}: {dito:?}");
        let nitidez = dito.por_polegada.unwrap_or(f64::MAX);
        assert!(nitidez <= ultimo, "um limite menor não pode sair melhor");
        ultimo = nitidez;
    }
    // Voltar a um limite maior dá o mesmo de antes.
    assert_eq!(d.para(600_000).unwrap().0.fotos, 0);
}

#[test]
fn quando_nao_cabe_diz_ate_onde_chega() {
    let (dito, depois) = diminuir(&pdf("fotos.pdf"), "", 50_000).unwrap();
    assert!(!dito.cabe);
    assert_eq!(dito.depois, depois.len());
    assert!(ler(&depois, "").is_ok());
}

#[test]
fn o_texto_os_links_o_sumario_e_os_campos_ficam() {
    for nome in ["fotos.pdf", "horta.pdf", "cores.pdf", "formulario.pdf", "anotado-em-outro.pdf", "colunas.pdf", "giradas.pdf", "listas.pdf", "para-a-web.pdf"] {
        println!("{nome}");
        let antes = pdf(nome);
        let (dito, depois) = diminuir(&antes, "", 1).unwrap();
        if depois.is_empty() {
            assert_eq!(dito.depois, antes.len());
            continue;
        }
        assert!(depois.len() < antes.len());
        guardar(&format!("menor-{nome}"), &depois);
        assert_eq!(textos(&antes), textos(&depois));
        assert_eq!(ler(&antes, "").unwrap().anotacoes, ler(&depois, "").unwrap().anotacoes);
        let (a, d) = (Document::load_mem(&antes).unwrap(), Document::load_mem(&depois).unwrap());
        let quantos = |doc: &Document, chave: &[u8], valor: &[u8]| {
            doc.objects.values().filter(|o| o.as_dict().is_ok_and(|x| x.get(chave).and_then(Object::as_name).is_ok_and(|n| n == valor))).count()
        };
        for (chave, valor) in [("Subtype", "Link"), ("Subtype", "Widget"), ("Type", "StructElem"), ("Type", "Annot")] {
            assert_eq!(quantos(&a, chave.as_bytes(), valor.as_bytes()), quantos(&d, chave.as_bytes(), valor.as_bytes()), "{chave} {valor}");
        }
        let campos = |doc: &Document| -> Vec<Vec<u8>> {
            let mut c: Vec<_> = doc.catalog().unwrap().iter().map(|(c, _)| c.clone()).collect();
            c.sort();
            c
        };
        assert_eq!(campos(&a), campos(&d));
    }
}

#[test]
fn continua_com_a_senha_que_tinha() {
    let com = colocar(&pdf("fotos.pdf"), "", "vaso").unwrap();
    let (dito, depois) = diminuir(&com, "vaso", 350_000).unwrap();
    assert!(dito.cabe && dito.fotos > 0);
    assert_eq!(ler(&depois, "").unwrap_err().motivo, Motivo::PedeSenha);
    assert_eq!(ler(&depois, "outra").unwrap_err().motivo, Motivo::SenhaErrada);
    assert!(ler(&depois, "vaso").is_ok());
    // E com as mesmas proibições.
    let travado = pdf("so-o-dono-anota.pdf");
    let (_, depois) = diminuir(&travado, "vaso", 1).unwrap();
    if !depois.is_empty() {
        assert_eq!(ler(&depois, "vaso").unwrap().recusa, ler(&travado, "vaso").unwrap().recusa);
    }
}

#[test]
fn nunca_devolve_um_pior_que_o_original() {
    let mut agora = pdf("horta.pdf");
    // Diminuir de novo o que já saiu daqui não pode aumentar nem estragar.
    for _ in 0..3 {
        let (dito, depois) = diminuir(&agora, "", 10_000_000).unwrap();
        assert!(dito.depois <= agora.len() && dito.cabe);
        if depois.is_empty() {
            assert_eq!((dito.depois, dito.fotos), (agora.len(), 0));
        } else {
            agora = depois;
        }
    }
}

#[test]
fn o_que_nao_se_diminui() {
    assert_eq!(diminuir(&pdf("assinado.pdf"), "", 1).unwrap_err().motivo, Motivo::Assinado);
    assert_eq!(diminuir(&pdf("estragado.pdf"), "", 1).unwrap_err().motivo, Motivo::Estragado);
    assert_eq!(diminuir(&pdf("senha.pdf"), "", 1).unwrap_err().motivo, Motivo::PedeSenha);
}
