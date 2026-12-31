use super::trabalho::Porque;
use super::*;
use crate::falha::Motivo;
use crate::pedidos::ler;
use lopdf::{dictionary, Document, Object};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

fn pasta() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs")
}

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(pasta().join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

struct Feito {
    dito: Convertido,
    copia: Option<Vec<u8>>,
    porques: BTreeMap<usize, (bool, Porque)>,
}

fn ate_o_fim(mut c: Convertendo) -> Result<Feito, Falha> {
    let mut antes = 0.0;
    loop {
        let foi = c.andar()?;
        assert!(foi >= antes, "a espera andou para trás: {antes} e {foi}");
        antes = foi;
        if foi == 1.0 {
            break;
        }
    }
    let porques = c.porques().clone();
    let (dito, copia) = c.acabar()?;
    Ok(Feito { dito, copia, porques })
}

/// Só com as letras que vão no programa, para dar o mesmo em qualquer computador.
fn converter(bytes: Vec<u8>, senha: &str) -> Result<Feito, Falha> {
    ate_o_fim(Convertendo::nova(bytes, senha).sem_as_do_computador())
}

/// O que cada um dos PDFs difíceis tem de diferente na cópia. Os outros viram PDF/A sem perder nada.
fn esperado(nome: &str) -> Convertido {
    let nada = Convertido::default();
    match nome {
        "do-ghostscript.pdf" | "do-libreoffice-a2.pdf" => Convertido { ja_era: true, ..nada },
        // Quadros dentro de quadros, mais fundo do que a norma deixa.
        "folhas-estranhas.pdf" => Convertido { imagens: vec![2], ..nada },
        // A letra japonesa não veio no PDF, e não há de onde a tirar.
        "letra-do-japao.pdf" => Convertido { imagens: vec![1], ..nada },
        // A Garamond não veio, e no lugar dela entra uma parecida.
        "letras-que-faltam.pdf" => Convertido { parecidas: vec![1], ..nada },
        "cifrado.pdf" => Convertido { ficou: Ficou { senha: true, ..Ficou::default() }, ..nada },
        // Um link que abria um programa. No de baixo, um que mandava imprimir; o que apitava antes de ir a um site só vai ao site.
        "anotacoes-de-fora.pdf" => Convertido { ficou: Ficou { links: vec![1], ..Ficou::default() }, ..nada },
        // Uma camada que só se imprimia.
        "camadas.pdf" => Convertido { ficou: Ficou { papel: true, ..Ficou::default() }, ..nada },
        "som-video-e-anexos.pdf" => Convertido { ficou: Ficou { midia: [1].into(), links: vec![1], anexos: vec!["regas.csv".into(), "regas.txt".into()], ..Ficou::default() }, ..nada },
        _ => nada,
    }
}

/// O quadro de quem ganhou desenho passa a contar também a grossura do traço.
fn iguais(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => (a.as_f64().unwrap() - b.as_f64().unwrap()).abs() <= 1.0,
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| iguais(a, b)),
        (Value::Object(a), Value::Object(b)) => a.len() == b.len() && a.iter().all(|(k, a)| b.get(k).is_some_and(|b| iguais(a, b))),
        _ => a == b,
    }
}

#[test]
fn os_pdfs_dificeis_viram_pdf_a() {
    let mut nomes: Vec<String> = std::fs::read_dir(pasta().join("pdf-a")).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).filter(|n| n.ends_with(".pdf")).collect();
    nomes.sort();
    assert!(nomes.len() > 25);
    for nome in nomes {
        let antes = prova(&format!("pdf-a/{nome}"));
        let feito = converter(antes.clone(), "");
        if nome == "folha-enorme.pdf" {
            assert_eq!(feito.err().unwrap().motivo, Motivo::NaoViraPdfA, "{nome}");
            continue;
        }
        let Feito { dito, copia, porques } = feito.unwrap_or_else(|e| panic!("{nome}: {e:?}"));
        assert_eq!(dito, esperado(&nome), "{nome}: {porques:?}");
        assert_eq!(copia.is_none(), dito.ja_era, "{nome}");
        let Some(copia) = copia else { continue };
        assert_eq!(conferir::conferir(&copia), [], "{nome}");
        let (a, mut b) = (ler(&antes, "").unwrap(), ler(&copia, "").unwrap());
        if nome == "som-video-e-anexos.pdf" {
            // Sem o som, o comentário dele fica numa nota.
            let do_som = b.anotacoes.remove(0);
            assert!(json!(do_som).to_string().contains("Canto do sabiá"), "{do_som:?}");
        }
        assert_eq!(a.paginas, b.paginas, "{nome}");
        assert!(iguais(&json!(a.anotacoes), &json!(b.anotacoes)), "{nome}: os comentários mudaram\n{:?}\n{:?}", a.anotacoes, b.anotacoes);
        // Quem já era pequeno ganha as letras e o perfil de cores; ninguém ganha mais que isto.
        assert!(copia.len() < antes.len() + 60_000, "{nome}: {} e {}", antes.len(), copia.len());
    }
}

/// O texto da página, como quem o copia.
fn texto(bytes: &[u8], pagina: usize) -> String {
    let motor = crate::pdfium::motor().unwrap();
    let pdf = motor.abrir(bytes, None).unwrap();
    let p = pdf.pagina(pagina).unwrap();
    p.letras_lidas().unwrap().iter().map(|l| l.sinal).collect()
}

/// O PDF não dizia que letra é cada código, e a própria letra diz: "á", e não "Æ".
#[test]
fn o_que_se_copia_e_o_que_se_le() {
    let antes = prova("pdf-a/letras-com-erro.pdf");
    let Feito { copia, porques, .. } = converter(antes.clone(), "").unwrap();
    let depois = texto(&copia.unwrap(), 0);
    assert!(texto(&antes, 0).contains("Ægua") && !depois.contains(['Æ', 'ª', 'Œ']), "{depois}");
    assert_eq!((depois.matches("água").count(), depois.matches("três").count()), (6, 6), "{depois}");
    assert!(porques.is_empty(), "{porques:?}");
}

/// Sem desenho próprio, a seta perdia a ponta e o carimbo sumia da folha.
#[test]
fn a_seta_tem_ponta_e_o_carimbo_diz_o_que_e() {
    let copia = converter(prova("pdf-a/anotacoes-de-fora.pdf"), "").unwrap().copia.unwrap();
    let doc = Document::load_mem(&copia).unwrap();
    let desenho = |tipo: &[u8]| {
        let a = doc.objects.values().filter_map(|o| o.as_dict().ok()).find(|d| d.get(b"Subtype").and_then(Object::as_name).is_ok_and(|n| n == tipo)).unwrap();
        let n = a.get(b"AP").unwrap().as_dict().unwrap().get(b"N").unwrap().as_reference().unwrap();
        String::from_utf8(doc.get_object(n).unwrap().as_stream().unwrap().get_plain_content().unwrap()).unwrap()
    };
    assert_eq!(desenho(b"Line").matches(" m").count(), 2, "{}", desenho(b"Line"));
    assert!(desenho(b"Stamp").contains("Tj"), "{}", desenho(b"Stamp"));
}

/// Há quem escreva uma vez só duas páginas iguais. Na cópia, cada uma tem o seu lugar.
#[test]
fn a_pagina_repetida_vira_duas() {
    let antes = prova("../../src-tauri/caixas/oficina/tests/pdfs/pagina-repetida.pdf");
    let copia = converter(antes.clone(), "").unwrap().copia.unwrap();
    let (a, b) = (ler(&antes, "").unwrap(), ler(&copia, "").unwrap());
    assert_eq!(a.paginas, b.paginas);
    assert!(a.paginas > 1 && (0..a.paginas as usize).all(|i| texto(&antes, i) == texto(&copia, i)));
}

/// O link que apitava antes de ir ao site continua a ir ao site, e o que só mandava imprimir fica dito.
#[test]
fn o_link_que_ainda_serve_continua() {
    let Feito { dito, copia, .. } = converter(prova("pdf-a/som-video-e-anexos.pdf"), "").unwrap();
    assert_eq!(dito.ficou.links, [1]);
    let doc = Document::load_mem(&copia.unwrap()).unwrap();
    let links: Vec<_> = doc.objects.values().filter_map(|o| o.as_dict().ok()?.get(b"A").ok()?.as_dict().ok()?.get(b"URI").ok()?.as_str().ok()).collect();
    assert_eq!(links, [b"https://exemplo.com.br"]);
}

/// O título do sumário que abria um programa, e deixa de abrir, fica dito; o que só leva a uma página, não.
#[test]
fn o_titulo_do_sumario_que_para_fica_dito() {
    let mut doc = Document::load_mem(&prova("horta.pdf")).unwrap();
    let sumario = doc.catalog().unwrap().get(b"Outlines").and_then(Object::as_reference).unwrap();
    let primeiro = doc.get_dictionary(sumario).unwrap().get(b"First").and_then(Object::as_reference).unwrap();
    let titulo = doc.get_dictionary_mut(primeiro).unwrap();
    titulo.remove(b"Dest");
    titulo.set("A", dictionary! { "S" => "Launch", "F" => Object::string_literal("regas.exe") });
    let mut b = Vec::new();
    doc.save_to(&mut b).unwrap();
    assert_eq!(converter(b, "").unwrap().dito.ficou.links, [0]);
    assert!(converter(prova("horta.pdf"), "").unwrap().dito.ficou.links.is_empty());
}

/// Um PDF/A não tem nada que só apareça no papel: o que era assim sai, e a tela fica sabendo.
#[test]
fn o_que_so_se_imprimia_fica_dito() {
    let mut doc = Document::load_mem(&prova("horta.pdf")).unwrap();
    let id = doc.page_iter().next().unwrap();
    let desenho = doc.add_object(lopdf::Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 9.into(), 9.into()] }, b"0 0 9 9 re f".to_vec()));
    let mut com_marcas = |f: i64| {
        let nota = dictionary! { "Type" => "Annot", "Subtype" => "Square", "Rect" => vec![9.into(), 9.into(), 18.into(), 18.into()], "F" => f, "AP" => dictionary! { "N" => desenho } };
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Annots", vec![Object::Dictionary(nota)]);
        let mut b = Vec::new();
        doc.save_to(&mut b).unwrap();
        converter(b, "").unwrap().dito
    };
    assert_eq!(com_marcas(4), Convertido::default());
    assert_eq!(com_marcas(4 | 32), Convertido { ficou: Ficou { papel: true, ..Ficou::default() }, ..Convertido::default() });
}

#[test]
fn a_pagina_que_vira_imagem_continua_com_o_texto() {
    let antes = prova("pdf-a/folhas-estranhas.pdf");
    let Feito { copia, porques, .. } = converter(antes.clone(), "").unwrap();
    let copia = copia.unwrap();
    assert_eq!(porques[&1], (false, Porque::Regra("6.1.13-8")));
    let so_letras = |t: String| t.split_whitespace().collect::<Vec<_>>().join(" ");
    let (a, b) = (so_letras(texto(&antes, 1)), so_letras(texto(&copia, 1)));
    assert!(!a.is_empty());
    assert_eq!(a, b);
    // A primeira página não tinha culpa, e continua a ser desenho.
    let doc = Document::load_mem(&copia).unwrap();
    let paginas: Vec<_> = doc.page_iter().map(|p| String::from_utf8_lossy(&doc.get_page_content(p)).contains("/Lido")).collect();
    assert_eq!(paginas[..2], [false, true]);
}

/// A conferência pelas regras não basta: uma cópia bem-feita, mas sem uma linha do original, é outra coisa.
#[test]
fn se_algo_da_pagina_sumisse_ela_virava_imagem() {
    let antes = prova("pdf-a/do-libreoffice.pdf");
    let sem = |de_quem: &dyn Fn(&str) -> bool| {
        let mut c = Convertendo::nova(antes.clone(), "").sem_as_do_computador();
        while !c.vai_comparar() {
            c.andar().unwrap();
        }
        let mut doc = Document::load_mem(c.copia_mut()).unwrap();
        let id = doc.page_iter().next().unwrap();
        let conteudo = String::from_utf8_lossy(&doc.get_page_content(id)).into_owned();
        let mut achou = false;
        let resto: Vec<&str> = conteudo.lines().filter(|l| {
            let e_este = !achou && de_quem(l);
            achou |= e_este;
            !e_este
        }).collect();
        let novo = doc.add_object(lopdf::Stream::new(Default::default(), resto.join("\n").into_bytes()));
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Contents", Object::Reference(novo));
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        *c.copia_mut() = bytes;
        c.andar().unwrap();
        c.porques().clone()
    };
    assert_eq!(sem(&|_| false).get(&0), None);
    assert_eq!(sem(&|l| l.contains("Tj") || l.contains("TJ"))[&0], (false, Porque::Texto));
}

#[test]
fn depois_de_falhar_nao_ha_copia() {
    let mut c = Convertendo::nova(prova("pdf-a/folha-enorme.pdf"), "").sem_as_do_computador();
    let falha = loop {
        match c.andar() {
            Ok(foi) => assert!(foi < 1.0),
            Err(f) => break f,
        }
    };
    assert_eq!(falha.motivo, Motivo::NaoViraPdfA);
    assert!(c.andar().is_err());
    assert!(c.acabar().is_err());
    let mut c = Convertendo::nova(prova("horta.pdf"), "");
    c.andar().unwrap();
    assert!(c.acabar().is_err(), "entregou antes do fim");
}

#[test]
fn a_senha_a_assinatura_e_as_contas_ficam_para_tras() {
    let com_senha = prova("ficha-com-senha.pdf");
    assert_eq!(converter(com_senha.clone(), "").err().unwrap().motivo, Motivo::PedeSenha);
    assert_eq!(converter(com_senha.clone(), "errada").err().unwrap().motivo, Motivo::SenhaErrada);
    let Feito { dito, copia, .. } = converter(com_senha.clone(), "vaso").unwrap();
    assert!(dito.ficou.senha && dito.ficou.contas && !dito.ficou.assinatura, "{dito:?}");
    // O que estava escrito nos campos continua neles.
    let valores = |b: &[u8], senha: &str| -> Vec<String> { ler(b, senha).unwrap().formulario.campos.iter().map(|c| format!("{:?} {:?}", c.nome, c.valor)).collect() };
    let copia = copia.unwrap();
    assert_eq!(valores(&copia, ""), valores(&com_senha, "vaso"));

    let assinado = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/pdfs/assinado.pdf")).unwrap();
    let Feito { dito, copia, .. } = converter(assinado, "").unwrap();
    assert_eq!(dito.ficou, Ficou { assinatura: true, ..Ficou::default() });
    assert!(!ler(&copia.unwrap(), "").unwrap().assinado);
}

/// A segunda conversão não tem o que fazer: a primeira já é um PDF/A.
#[test]
fn a_copia_convertida_ja_e() {
    let Feito { copia, .. } = converter(prova("horta.pdf"), "").unwrap();
    let copia = copia.unwrap();
    assert!(converter(copia.clone(), "").unwrap().dito.ja_era);
    // E a que só diz que é não passa.
    let mut estragada = copia;
    estragada.extend_from_slice(b"\n% mais uma linha\n");
    assert!(!ja_e(&estragada));
}

#[test]
fn a_pagina_que_ja_nao_se_lia_vai_em_branco_e_a_tela_fica_sabendo() {
    let feito = converter(prova("pagina-estragada.pdf"), "").unwrap();
    assert_eq!(feito.dito, Convertido { em_branco: vec![4], ..Convertido::default() });
    let copia = feito.copia.unwrap();
    assert_eq!(conferir::conferir(&copia), []);
    let motor = crate::pdfium::motor().unwrap();
    let (antes, depois) = (prova("pagina-estragada.pdf"), motor.abrir(&copia, None).unwrap());
    let antes = motor.abrir(&antes, None).unwrap();
    assert_eq!(depois.paginas(), 6);
    assert!(antes.pagina(3).is_none() && depois.pagina(3).unwrap().letras_lidas().is_none_or(|l| l.is_empty()));
    assert_eq!(depois.tamanho(3), depois.tamanho(2));
}

#[test]
fn o_que_se_diz_dela_e_o_que_a_tela_espera() {
    let exemplo = include_str!("../../../../../testes/contratos/pdf-a.json");
    let exemplos: Vec<Convertido> = serde_json::from_str(exemplo).expect("o contrato mudou só de um lado?");
    let de_volta = serde_json::to_value(&exemplos).unwrap();
    assert_eq!(de_volta, serde_json::from_str::<Value>(exemplo).unwrap());
}

/// Converte os arquivos da variável CONVERTER, um por linha, para a pasta SAIDA: para levar ao veraPDF
/// (scripts/o-que-o-verapdf-diz.py) e medir. Com `--config profile.dev.opt-level=2` anda umas dez vezes mais depressa.
#[test]
#[ignore = "à mão"]
fn converter_estes() {
    let lista = std::fs::read_to_string(std::env::var("CONVERTER").unwrap()).unwrap();
    let saida = PathBuf::from(std::env::var("SAIDA").unwrap());
    let senha = std::env::var("SENHA").unwrap_or_default();
    for (n, caminho) in lista.lines().enumerate() {
        let bytes = std::fs::read(caminho).unwrap();
        let (antes, comeco) = (bytes.len(), std::time::Instant::now());
        let nome = Path::new(caminho).file_name().unwrap().to_string_lossy().into_owned();
        let dito = match std::panic::catch_unwind(|| converter(bytes, &senha)) {
            Ok(Ok(Feito { dito, copia: Some(b), porques })) => {
                std::fs::write(saida.join(format!("{n:03}-{nome}")), &b).unwrap();
                format!("ok\t{antes}\t{}\t{porques:?}\t{:?}\t{:?}", b.len(), dito.parecidas, dito.ficou)
            }
            Ok(Ok(_)) => "ja era".into(),
            Ok(Err(f)) => format!("FALHA\t{:?}\t{}", f.motivo, f.detalhe),
            Err(_) => "CAIU".into(),
        };
        println!("{n:03}-{nome}\t{}ms\t{dito}", comeco.elapsed().as_millis());
    }
}
