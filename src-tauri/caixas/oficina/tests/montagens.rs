//! Os jeitos diferentes de um PDF ser montado, cifrado e assinado (tests/fazer.py).

use leitor_oficina::pedidos::{anotar, ler};
use leitor_oficina::{Anotacao, Motivo, Mudanca};
use serde_json::{json, Value};
use std::path::Path;

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/pdfs").join(nome)).unwrap()
}

fn grifo(id: &str, pagina: u32) -> Anotacao {
    serde_json::from_value(json!({
        "tipo": "grifo", "id": id, "autor": "João", "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:05:00Z", "deFora": false,
        "pagina": pagina, "cor": "azul", "quadros": [{ "x1": 40, "y1": 196, "x2": 250, "y2": 212 }],
        "trecho": "Lista de compras", "comentario": "Não esquecer do adubo."
    }))
    .unwrap()
}

fn por(a: &Anotacao) -> Mudanca {
    Mudanca::Por { anotacao: a.clone() }
}

fn apagar(id: &str) -> Mudanca {
    Mudanca::Apagar { id: id.into() }
}

#[track_caller]
fn com(antes: &[u8], senha: &str, mudancas: &[Mudanca]) -> Vec<u8> {
    let final_novo = anotar(antes, senha, mudancas).unwrap();
    assert!(!final_novo.is_empty());
    [antes, &final_novo[..]].concat()
}

fn textos(pdf: &[u8], senha: &str) -> Vec<(u64, String)> {
    let lido = serde_json::to_value(ler(pdf, senha).unwrap().anotacoes).unwrap();
    let texto = |a: &Value| a.get("comentario").or(a.get("texto")).and_then(Value::as_str).unwrap().to_string();
    lido.as_array().unwrap().iter().map(|a| (a["pagina"].as_u64().unwrap(), texto(a))).collect()
}

#[test]
fn cada_montagem_ganha_perde_e_ganha_de_novo() {
    let pasta = Path::new(env!("CARGO_TARGET_TMPDIR"));
    for (nome, senha) in [
        ("moderno.pdf", ""),
        ("para-a-web.pdf", ""),
        ("lixo-antes.pdf", ""),
        ("como-o-word.pdf", ""),
        ("pagina-repetida.pdf", ""),
        ("cifra-40.pdf", "vaso"),
        ("cifra-128.pdf", "vaso"),
        ("cifra-aes-128.pdf", "vaso"),
        ("cifra-aes-128-moderno.pdf", "vaso"),
        ("cifra-aes-256-moderno.pdf", "vaso"),
        ("cifra-aes-256-moderno.pdf", "dono"),
        ("so-o-dono-anota.pdf", "dono"),
        ("certificado-3.pdf", ""),
    ] {
        println!("{nome}");
        let mut pdf = prova(nome);
        let ja_tinha = ler(&pdf, senha).unwrap();
        assert_eq!(ja_tinha.recusa, None, "{nome}");
        if nome.starts_with("cifra") {
            assert_eq!(textos(&pdf, senha), [(1, "já estava aqui".to_string())], "{nome}");
        }
        if nome == "como-o-word.pdf" {
            assert_eq!(textos(&pdf, senha), [(1, "escondida no pacote".to_string())]);
        }
        let (a, b) = (grifo("a", 1), grifo("b", 1));
        // Várias gravações seguidas, como quem estuda uma tarde inteira.
        for _ in 0..3 {
            pdf = com(&pdf, senha, &[por(&a)]);
            pdf = com(&pdf, senha, &[por(&b), apagar("a")]);
            let agora = ler(&pdf, senha).unwrap();
            assert_eq!(agora.paginas, ja_tinha.paginas);
            assert_eq!(agora.anotacoes.len(), ja_tinha.anotacoes.len() + 1);
            assert!(agora.anotacoes.contains(&b), "{nome}");
            pdf = com(&pdf, senha, &[apagar("b")]);
            assert_eq!(ler(&pdf, senha).unwrap().anotacoes, ja_tinha.anotacoes, "{nome}");
        }
        std::fs::write(pasta.join(nome), com(&pdf, senha, &[por(&a)])).unwrap();
    }
}

#[test]
fn a_senha_continua() {
    for nome in ["cifra-40.pdf", "cifra-aes-128.pdf", "cifra-aes-256-moderno.pdf"] {
        let pdf = com(&prova(nome), "vaso", &[por(&grifo("a", 1))]);
        assert_eq!(ler(&pdf, "").unwrap_err().motivo, Motivo::PedeSenha);
        assert_eq!(ler(&pdf, "outra").unwrap_err().motivo, Motivo::SenhaErrada);
        assert_eq!(ler(&pdf, "dono").unwrap().anotacoes.len(), 2);
        // O que se escreveu também está cifrado.
        for segredo in [&b"esquecer"[..], b"Lista de compras"] {
            assert!(!pdf.windows(segredo.len()).any(|j| j == segredo), "{nome}");
        }
    }
}

#[test]
fn so_quem_pode_anota() {
    let pdf = prova("so-o-dono-anota.pdf");
    assert_eq!(ler(&pdf, "vaso").unwrap().recusa, Some(Motivo::Protegido));
    assert_eq!(anotar(&pdf, "vaso", &[por(&grifo("a", 1))]).unwrap_err().motivo, Motivo::Protegido);
}

/// Um jeito raro de cifrar, que a lopdf não lê: melhor recusar já na abertura do que arriscar.
#[test]
fn a_cifra_sem_numero_se_recusa() {
    let pdf = prova("cifra-sem-numero.pdf");
    assert_eq!(ler(&pdf, "vaso").unwrap().recusa, Some(Motivo::Estrutura));
    assert_eq!(anotar(&pdf, "vaso", &[por(&grifo("a", 1))]).unwrap_err().motivo, Motivo::Estrutura);
}

#[test]
fn a_assinatura_que_proibe_e_respeitada() {
    for nome in ["assinado.pdf", "certificado-1.pdf", "certificado-2.pdf", "trancado-ao-assinar.pdf"] {
        let pdf = prova(nome);
        assert_eq!(ler(&pdf, "").unwrap().recusa, Some(Motivo::Assinado), "{nome}");
        assert_eq!(anotar(&pdf, "", &[por(&grifo("a", 1))]).unwrap_err().motivo, Motivo::Assinado, "{nome}");
    }
}

#[test]
fn a_lista_de_duas_paginas_se_separa_ao_mudar_uma() {
    let original = prova("listas.pdf");
    let sem_numero = "sem número, na lista de duas páginas";
    assert_eq!(textos(&original, "").iter().filter(|(_, t)| t == sem_numero).map(|(p, _)| *p).collect::<Vec<_>>(), [1, 2]);
    let pdf = com(&original, "", &[por(&grifo("a", 2))]);
    let antes = textos(&original, "");
    let depois: Vec<_> = textos(&pdf, "").into_iter().filter(|(_, t)| t != "Não esquecer do adubo.").collect();
    assert_eq!(depois, antes);
    assert_eq!(textos(&pdf, "").iter().filter(|(_, t)| t == "Não esquecer do adubo.").map(|(p, _)| *p).collect::<Vec<_>>(), [2]);
}

#[test]
fn a_que_nao_tem_numero_se_apaga_e_volta() {
    let original = prova("listas.pdf");
    let primeira = ler(&original, "").unwrap().anotacoes.remove(0);
    let id = serde_json::to_value(&primeira).unwrap()["id"].as_str().unwrap().to_string();
    assert!(id.starts_with("fora-p1-"), "{id}");
    let sem = com(&original, "", &[apagar(&id)]);
    assert_eq!(ler(&sem, "").unwrap().anotacoes, ler(&original, "").unwrap().anotacoes[1..]);
    let de_volta = com(&sem, "", &[por(&primeira)]);
    assert!(ler(&de_volta, "").unwrap().anotacoes.contains(&primeira));
}

#[test]
fn codigos_repetidos_janelinha_e_resposta() {
    let original = prova("listas.pdf");
    let na_3: Vec<_> = textos(&original, "").into_iter().filter(|(p, _)| *p == 3).map(|(_, t)| t).collect();
    // A janelinha e o "Aceita" não são anotações da pessoa.
    assert_eq!(na_3, ["com janelinha", "mesmo código", "uma resposta"]);
    let ids: Vec<_> = serde_json::to_value(ler(&original, "").unwrap().anotacoes).unwrap().as_array().unwrap().iter().map(|a| a["id"].clone()).collect();
    // Ela responde à de janelinha. Entre duas do mesmo código, quem diz a qual é o número no arquivo.
    let respondem = |pdf: &[u8]| -> Vec<Value> { serde_json::to_value(ler(pdf, "").unwrap().anotacoes).unwrap().as_array().unwrap().iter().map(|a| a["respondeA"].clone()).filter(|r| !r.is_null()).collect() };
    assert_eq!(respondem(&original), ["igual"]);
    assert_eq!(ids.len(), ids.iter().map(Value::to_string).collect::<std::collections::HashSet<_>>().len(), "{ids:?}");

    // Apagar a primeira das duas de mesmo código leva a janelinha dela e deixa a outra.
    let sem = com(&original, "", &[apagar("igual")]);
    let na_3: Vec<_> = textos(&sem, "").into_iter().filter(|(p, _)| *p == 3).map(|(_, t)| t).collect();
    assert_eq!(na_3, ["mesmo código", "uma resposta"]);
    // Agora é da "mesmo código" que o código se diz "igual", e a resposta não é a ela: fica solta.
    assert!(respondem(&sem).is_empty());
    let lista = String::from_utf8_lossy(&sem[original.len()..]).into_owned();
    assert_eq!(lista.lines().find(|l| l.starts_with('[')).unwrap().matches(" R").count(), 3, "{lista}");
}
