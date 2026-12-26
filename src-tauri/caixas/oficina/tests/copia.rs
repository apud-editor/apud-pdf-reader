//! "Salvar uma cópia…", com cada PDF de prova: o que vai, o que não vai e o que não pode sobrar escondido.

use leitor_oficina::pedidos::{anotar, copiar, ler, remontar};
use leitor_oficina::{Anotacao, Levar, Motivo, Mudanca};
use lopdf::{decode_text_string, Document, LoadOptions, Object};
use serde_json::json;
use std::path::{Path, PathBuf};

const SEGREDO: &str = "o adubo está atrás da geladeira";

fn pasta(qual: &str) -> PathBuf {
    let aqui = Path::new(env!("CARGO_MANIFEST_DIR"));
    if qual == "oficina" { aqui.join("tests/pdfs") } else { aqui.join("../../../testes/pdfs") }
}

fn prova(qual: &str, nome: &str) -> Vec<u8> {
    std::fs::read(pasta(qual).join(nome)).unwrap()
}

/// Todos os PDFs de prova que abrem, com a senha de cada um. O cortado só abre remontado (mais abaixo).
fn todos() -> Vec<(&'static str, String, &'static str)> {
    let mut v = Vec::new();
    for qual in ["oficina", "testes"] {
        for arquivo in std::fs::read_dir(pasta(qual)).unwrap() {
            let nome = arquivo.unwrap().file_name().into_string().unwrap();
            let senha = if nome.starts_with("cifra") || ["senha.pdf", "so-o-dono-anota.pdf", "ficha-com-senha.pdf"].contains(&&nome[..]) { "vaso" } else { "" };
            if nome.ends_with(".pdf") && !["estragado.pdf", "cortado.pdf"].contains(&&nome[..]) {
                v.push((qual, nome, senha));
            }
        }
    }
    assert!(v.len() > 30);
    v
}

fn nota(id: &str, pagina: u32, texto: &str) -> Anotacao {
    serde_json::from_value(json!({
        "tipo": "nota", "id": id, "autor": "Jo", "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:05:00Z", "deFora": false,
        "pagina": pagina, "texto": texto
    }))
    .unwrap()
}

fn grifo(id: &str, comentario: &str) -> Anotacao {
    serde_json::from_value(json!({
        "tipo": "grifo", "id": id, "autor": "Jo", "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:05:00Z", "deFora": false,
        "pagina": 1, "cor": "azul", "quadros": [{ "x1": 40, "y1": 196, "x2": 250, "y2": 212 }], "trecho": "um trecho", "comentario": comentario
    }))
    .unwrap()
}

fn por(a: &Anotacao) -> Mudanca {
    Mudanca::Por { anotacao: a.clone() }
}

fn id(a: &Anotacao) -> String {
    serde_json::to_value(a).unwrap()["id"].as_str().unwrap().into()
}

/// O texto de uma anotação: o que a pessoa escreveu nela.
fn escrito(a: &Anotacao) -> String {
    let a = serde_json::to_value(a).unwrap();
    a.get("comentario").or(a.get("texto")).unwrap().as_str().unwrap().into()
}

/// Tudo o que há escrito no arquivo, aberto e descomprimido, também o que nenhuma página usa.
fn por_dentro(pdf: &[u8], senha: &str) -> String {
    fn juntar(o: &Object, saida: &mut Vec<u8>) {
        match o {
            Object::String(b, _) => {
                saida.extend(b);
                saida.extend(decode_text_string(o).unwrap_or_default().bytes());
                saida.push(b'\n');
            }
            Object::Array(v) => v.iter().for_each(|o| juntar(o, saida)),
            Object::Dictionary(d) => d.iter().for_each(|(_, o)| juntar(o, saida)),
            Object::Stream(s) => {
                s.dict.iter().for_each(|(_, o)| juntar(o, saida));
                saida.extend(s.decompressed_content().unwrap_or_else(|_| s.content.clone()));
            }
            _ => {}
        }
    }
    let mut saida = pdf.to_vec();
    // Pelo índice e também catando objeto por objeto: a segunda acha o que o índice esqueceu.
    for force_reconstruct in [false, true] {
        let opcoes = LoadOptions { password: Some(senha.into()), force_reconstruct, ..LoadOptions::default() };
        let doc = Document::load_mem_with_options(pdf, opcoes).unwrap();
        doc.objects.values().for_each(|o| juntar(o, &mut saida));
    }
    String::from_utf8_lossy(&saida).into_owned()
}

fn guardar(nome: &str, copia: &[u8]) {
    let pasta = Path::new(env!("CARGO_TARGET_TMPDIR")).join("copias");
    std::fs::create_dir_all(&pasta).unwrap();
    std::fs::write(pasta.join(nome), copia).unwrap();
}

/// Com algo já gravado no PDF, quando ele deixa.
fn com_algo_gravado(antes: &[u8], senha: &str) -> Vec<u8> {
    match anotar(antes, senha, &[por(&nota("gravada", 1, "gravada: as mudas chegam na quinta"))]) {
        Ok(fim) => [antes, &fim].concat(),
        Err(_) => antes.to_vec(),
    }
}

#[test]
fn sem_nada_por_gravar_a_copia_e_igual() {
    for (qual, nome, senha) in todos() {
        let antes = prova(qual, &nome);
        assert!(copiar(&antes, senha, &Levar::Todas, &[]).unwrap().pdf == antes, "{nome}");
    }
}

#[test]
fn com_todas_vai_tambem_o_que_nao_foi_gravado() {
    for (qual, nome, senha) in todos() {
        println!("{nome}");
        let antes = com_algo_gravado(&prova(qual, &nome), senha);
        let lido = ler(&antes, senha).unwrap();
        let copia = copiar(&antes, senha, &Levar::Todas, &[por(&grifo("nova", SEGREDO))]).unwrap();
        assert!(copia.ficaram.is_empty());
        guardar(&format!("todas-{nome}"), &copia.pdf);
        let depois = ler(&copia.pdf, senha).unwrap();
        assert_eq!((depois.paginas, depois.recusa), (lido.paginas, None), "{nome}");
        let mut esperados: Vec<String> = lido.anotacoes.iter().map(escrito).collect();
        esperados.push(SEGREDO.into());
        let mut achados: Vec<String> = depois.anotacoes.iter().map(escrito).collect();
        esperados.sort();
        achados.sort();
        // Num PDF que não se entendia por dentro, a cópia mostra também o que ele já tinha.
        if lido.recusa != Some(Motivo::Estrutura) {
            assert_eq!(achados, esperados, "{nome}");
        }
        // Dá para continuar anotando na cópia.
        assert!(!anotar(&copia.pdf, senha, &[por(&nota("depois", 1, "mais uma"))]).unwrap().is_empty(), "{nome}");
    }
}

#[test]
fn sem_elas_nada_sobra_escondido() {
    for (qual, nome, senha) in todos() {
        println!("{nome}");
        let antes = com_algo_gravado(&prova(qual, &nome), senha);
        let lido = ler(&antes, senha).unwrap();
        // A que falta gravar também não vai, nem o texto de uma versão anterior.
        let copia = copiar(&antes, senha, &Levar::Nenhuma, &[por(&grifo("nova", SEGREDO)), por(&nota("gravada", 1, "mudei de ideia"))]).unwrap();
        guardar(&format!("nenhuma-{nome}"), &copia.pdf);
        let depois = ler(&copia.pdf, senha).unwrap();
        assert_eq!((depois.paginas, depois.recusa, depois.assinado), (lido.paginas, None, false), "{nome}");
        assert!(depois.anotacoes.is_empty(), "{nome}");
        let dentro = por_dentro(&copia.pdf, senha);
        for texto in lido.anotacoes.iter().map(escrito).chain([SEGREDO.into(), "mudei de ideia".into()]).filter(|t| t.len() > 8) {
            assert!(!dentro.contains(&texto), "{nome}: sobrou {texto:?}");
        }
        for nosso in ["APUDLeitor", "gravada"] {
            assert!(!dentro.contains(nosso), "{nome}: sobrou {nosso:?}");
        }
    }
}

#[test]
fn o_texto_procurado_estaria_la() {
    // A prova da prova: com as anotações, `por_dentro` acha o texto delas em qualquer cifra.
    for (qual, nome, senha) in [("testes", "horta.pdf", ""), ("testes", "senha.pdf", "vaso"), ("oficina", "cifra-aes-256-moderno.pdf", "vaso")] {
        let pdf = com_algo_gravado(&prova(qual, nome), senha);
        assert!(por_dentro(&pdf, senha).contains("as mudas chegam"), "{nome}");
        // E só acrescentar no fim deixa a apagada lá dentro.
        let apagada = [&pdf[..], &anotar(&pdf, senha, &[Mudanca::Apagar { id: "gravada".into() }]).unwrap()].concat();
        assert!(por_dentro(&apagada, senha).contains("as mudas chegam"), "{nome}");
        let copia = copiar(&apagada, senha, &Levar::Nenhuma, &[]).unwrap().pdf;
        assert!(!por_dentro(&copia, senha).contains("as mudas chegam"), "{nome}");
    }
}

#[test]
fn so_as_escolhidas() {
    let antes = prova("oficina", "listas.pdf");
    let todas = ler(&antes, "").unwrap().anotacoes;
    // Fica a "mesmo código", e sai a de janelinha, com a janelinha e o "Aceita".
    let fica: Vec<String> = todas.iter().filter(|a| escrito(a) == "mesmo código").map(id).collect();
    let copia = copiar(&antes, "", &Levar::Estas([fica, vec!["nova".into()]].concat()), &[por(&nota("nova", 2, "a nova vai")), por(&nota("outra", 2, SEGREDO))]).unwrap().pdf;
    let mut textos: Vec<String> = ler(&copia, "").unwrap().anotacoes.iter().map(escrito).collect();
    textos.sort();
    assert_eq!(textos, ["a nova vai", "mesmo código"]);
    let dentro = por_dentro(&copia, "");
    for saiu in ["com janelinha", "sem número, na lista de duas páginas", "uma resposta", SEGREDO, "Popup"] {
        assert!(!dentro.contains(saiu), "{saiu}");
    }
}

#[test]
fn as_respostas_vao_com_o_comentario_ou_ficam_com_ele() {
    let antes = prova("testes", "respostas.pdf");
    let todas = ler(&antes, "").unwrap().anotacoes;
    let que_diz = |texto: &str| todas.iter().find(|a| escrito(a).starts_with(texto)).unwrap();
    let responde_a = |a: &Anotacao| serde_json::to_value(a).unwrap()["respondeA"].as_str().map(String::from);
    let comentario = id(que_diz("Qual das duas"));
    let da_conversa = |a: &&Anotacao| id(a) == comentario || responde_a(a).as_ref() == Some(&comentario);

    // Pede-se só o comentário; as respostas dele vão, também a que faltava gravar.
    let mudada = {
        let mut v = serde_json::to_value(que_diz("Regar de manhã.")).unwrap();
        (v["id"], v["respondeA"], v["texto"]) = ("nova".into(), comentario.clone().into(), "uma que faltava gravar".into());
        serde_json::from_value::<Anotacao>(v).unwrap()
    };
    let copia = copiar(&antes, "", &Levar::Estas(vec![comentario.clone()]), &[por(&mudada)]).unwrap().pdf;
    guardar("respostas-escolhidas.pdf", &copia);
    let foram = ler(&copia, "").unwrap().anotacoes;
    let mut certas: Vec<Anotacao> = todas.iter().filter(da_conversa).cloned().chain([mudada.clone()]).collect();
    // A página dela é a do comentário só na tela: aqui, a que o pedido disse.
    certas.sort_by_key(id);
    let mut achadas = foram.clone();
    achadas.sort_by_key(id);
    assert_eq!(achadas, certas);
    let dentro = por_dentro(&copia, "");
    for ficou in todas.iter().filter(|a| !da_conversa(a)).map(escrito).filter(|t| !t.is_empty()) {
        assert!(!dentro.contains(&ficou), "sobrou {ficou:?}");
    }

    // Todas menos ela: nem o comentário, nem as respostas, nem a que faltava.
    let outras: Vec<String> = todas.iter().filter(|a| !da_conversa(a) && responde_a(a).is_none()).map(id).collect();
    let copia = copiar(&antes, "", &Levar::Estas(outras), &[por(&mudada)]).unwrap().pdf;
    let mut achadas = ler(&copia, "").unwrap().anotacoes;
    let mut certas: Vec<Anotacao> = todas.iter().filter(|a| !da_conversa(a)).cloned().collect();
    achadas.sort_by_key(id);
    certas.sort_by_key(id);
    assert_eq!(achadas, certas);
    let dentro = por_dentro(&copia, "");
    for ficou in todas.iter().filter(da_conversa).map(escrito).chain(["uma que faltava gravar".into()]) {
        assert!(!dentro.contains(&ficou), "sobrou {ficou:?}");
    }
}

#[test]
fn a_senha_e_as_outras_proibicoes_continuam() {
    for (nome, senha) in [("so-o-dono-anota.pdf", "vaso"), ("cifra-40.pdf", "vaso"), ("cifra-sem-numero.pdf", "vaso")] {
        for levar in [Levar::Todas, Levar::Nenhuma] {
            let copia = copiar(&prova("oficina", nome), senha, &levar, &[por(&grifo("nova", SEGREDO))]).unwrap().pdf;
            assert_eq!(ler(&copia, "").unwrap_err().motivo, Motivo::PedeSenha, "{nome}");
            assert_eq!(ler(&copia, "outra").unwrap_err().motivo, Motivo::SenhaErrada, "{nome}");
            assert!(!copia.windows(9).any(|j| j == b"geladeira"), "{nome}");
        }
    }
    // Quem fez proibiu mudar e deixou o resto: na cópia, só anotar passa a poder.
    let original = prova("testes", "nao-aceita-mudancas.pdf");
    let copia = copiar(&original, "", &Levar::Todas, &[por(&grifo("nova", SEGREDO))]).unwrap().pdf;
    let bits = |pdf: &[u8]| {
        let doc = Document::load_mem(pdf).unwrap();
        doc.encryption_state.as_ref().unwrap().permissions().bits() as u32
    };
    assert_eq!(bits(&copia), bits(&original) | 1 << 5);
    assert_eq!(bits(&original) & 1 << 5, 0);
}

#[test]
fn a_copia_de_um_assinado_perde_a_assinatura_e_guarda_o_desenho() {
    for nome in ["assinado.pdf", "certificado-1.pdf", "certificado-2.pdf", "certificado-3.pdf", "trancado-ao-assinar.pdf"] {
        let antes = prova("oficina", nome);
        assert!(ler(&antes, "").unwrap().assinado, "{nome}");
        let copia = copiar(&antes, "", &Levar::Nenhuma, &[]).unwrap().pdf;
        let dentro = por_dentro(&copia, "");
        assert!(!dentro.contains("ByteRange") && !dentro.contains("SigFlags"), "{nome}");
        assert!(!ler(&copia, "").unwrap().assinado, "{nome}");
    }
    // Quem certificou deixou anotar: com todas, o arquivo só cresce, e a assinatura continua lá.
    let antes = prova("oficina", "certificado-3.pdf");
    let copia = copiar(&antes, "", &Levar::Todas, &[por(&grifo("nova", SEGREDO))]).unwrap().pdf;
    assert!(copia.starts_with(&antes) && ler(&copia, "").unwrap().assinado);
}

#[test]
fn a_de_uma_pagina_que_nao_existe_fica_e_se_diz() {
    for (qual, nome) in [("testes", "horta.pdf"), ("testes", "nao-aceita-mudancas.pdf")] {
        let faltam = [por(&nota("a", 1, "cabe")), por(&nota("b", 99, "não cabe")), por(&nota("c", 2, "também cabe"))];
        let copia = copiar(&prova(qual, nome), "", &Levar::Todas, &faltam).unwrap();
        assert_eq!(copia.ficaram, ["b"]);
        assert_eq!(ler(&copia.pdf, "").unwrap().anotacoes.len(), 2);
    }
}

#[test]
fn um_pdf_remontado_tambem_se_copia() {
    for nome in ["cortado.pdf", "pagina-estragada.pdf", "sem-indice.pdf"] {
        let remontado = remontar(&prova("testes", nome), "").unwrap().pdf;
        for (como, levar) in [("todas", Levar::Todas), ("nenhuma", Levar::Nenhuma)] {
            let copia = copiar(&remontado, "", &levar, &[por(&grifo("nova", SEGREDO))]).unwrap().pdf;
            guardar(&format!("remontado-{como}-{nome}"), &copia);
            assert_eq!(ler(&copia, "").unwrap().anotacoes.len(), usize::from(levar == Levar::Todas), "{nome}");
        }
    }
}

#[test]
fn o_texto_escrito_na_pagina_vai_com_a_letra_dele_e_some_com_ela() {
    let texto = |id: &str, texto: &str| -> Mudanca {
        por(&serde_json::from_value(json!({
            "tipo": "texto", "id": id, "autor": "Jo", "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:05:00Z", "deFora": false,
            "pagina": 1, "quadro": { "x1": 60, "y1": 600, "x2": 300, "y2": 640 }, "texto": texto
        }))
        .unwrap())
    };
    let letras = |pdf: &[u8], senha: &str| por_dentro(pdf, senha).matches("Archivo").count();
    for (nome, senha) in [("horta.pdf", ""), ("senha.pdf", "vaso"), ("nao-aceita-mudancas.pdf", ""), ("escaneado.pdf", "")] {
        let original = prova("testes", nome);
        assert_eq!(letras(&original, senha), 0, "{nome}");
        // Um já no arquivo, quando ele deixa, e outro por gravar.
        let antes = anotar(&original, senha, &[texto("gravado", SEGREDO)]).map_or(original.clone(), |fim| [original, fim].concat());
        let com = copiar(&antes, senha, &Levar::Todas, &[texto("novo", "comprar terra")]).unwrap().pdf;
        guardar(&format!("texto-{nome}"), &com);
        assert_eq!(ler(&com, senha).unwrap().anotacoes.len(), ler(&antes, senha).unwrap().anotacoes.len() + 1, "{nome}");
        assert!(letras(&com, senha) > 0, "{nome}");
        // Sem eles, nem o desenho das palavras nem a letra ficam no arquivo.
        let sem = copiar(&com, senha, &Levar::Nenhuma, &[]).unwrap().pdf;
        assert_eq!((letras(&sem, senha), por_dentro(&sem, senha).contains("geladeira")), (0, false), "{nome}");
        assert!(ler(&sem, senha).unwrap().anotacoes.is_empty(), "{nome}");
    }
}
