//! O que não pode falhar: toda anotação volta como foi, e nenhum byte do que já existia muda.

use leitor_oficina::pedidos::{anotar, ler, Lido};
use leitor_oficina::{Anotacao, Motivo, Mudanca};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn raiz() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(raiz().join("testes/pdfs").join(nome)).unwrap()
}

/// O exemplo do contrato, com as páginas que o PDF não tem passadas para a última que ele tem.
fn exemplo(paginas: u32) -> Vec<Anotacao> {
    let mut v: Value = serde_json::from_slice(&std::fs::read(raiz().join("testes/contratos/anotacoes.json")).unwrap()).unwrap();
    for a in v.as_array_mut().unwrap() {
        if let Some(p) = a["pagina"].as_u64() {
            a["pagina"] = json!(p.min(paginas as u64));
        }
    }
    serde_json::from_value(v).unwrap()
}

fn por(lista: &[Anotacao]) -> Vec<Mudanca> {
    lista.iter().map(|a| Mudanca::Por { anotacao: a.clone() }).collect()
}

fn id(a: &Anotacao) -> String {
    serde_json::to_value(a).unwrap()["id"].as_str().unwrap().to_string()
}

fn apagar(lista: &[Anotacao]) -> Vec<Mudanca> {
    lista.iter().map(|a| Mudanca::Apagar { id: id(a) }).collect()
}

fn em_ordem(lista: &[Anotacao]) -> Vec<Anotacao> {
    let mut v = lista.to_vec();
    v.sort_by_key(id);
    v
}

/// Faz as mudanças e devolve o arquivo novo, conferindo o começo dele.
#[track_caller]
fn com(antes: &[u8], senha: &str, mudancas: &[Mudanca]) -> Vec<u8> {
    let final_novo = anotar(antes, senha, mudancas).unwrap();
    let depois = [antes, &final_novo[..]].concat();
    assert_eq!(&depois[..antes.len()], antes);
    depois
}

fn mudada(a: &Anotacao, campo: &str, valor: Value) -> Anotacao {
    let mut v = serde_json::to_value(a).unwrap();
    v[campo] = valor;
    serde_json::from_value(v).unwrap()
}

const QUE_ACEITAM: [(&str, &str); 9] = [
    ("horta.pdf", ""),
    ("colunas.pdf", ""),
    ("escaneado.pdf", ""),
    ("senha.pdf", "vaso"),
    ("anotado-em-outro.pdf", ""),
    ("formulario.pdf", ""),
    ("giradas.pdf", ""),
    ("conteudo-estragado.pdf", ""),
    ("sem-indice.pdf", ""),
];

#[test]
fn o_exemplo_inteiro_vai_e_volta_em_cada_pdf() {
    let pasta = Path::new(env!("CARGO_TARGET_TMPDIR"));
    for (nome, senha) in QUE_ACEITAM {
        let original = prova(nome);
        let Lido { anotacoes: ja_tinha, paginas, .. } = ler(&original, senha).unwrap();
        let exemplo = exemplo(paginas);

        let anotado = com(&original, senha, &por(&exemplo));
        // Fica para as fotos do PR e para os testes com outros leitores.
        std::fs::write(pasta.join(nome), &anotado).unwrap();
        let lido = ler(&anotado, senha).unwrap();
        assert_eq!(lido.recusa, None, "{nome}");
        assert_eq!(em_ordem(&lido.anotacoes), em_ordem(&[&ja_tinha[..], &exemplo].concat()), "{nome}");

        // Pedir de novo o que já está lá não escreve nada.
        assert_eq!(anotar(&anotado, senha, &por(&exemplo)).unwrap(), b"", "{nome}");

        let sem = com(&anotado, senha, &apagar(&exemplo));
        assert_eq!(ler(&sem, senha).unwrap().anotacoes, ja_tinha, "{nome}");
        // Desfazer o apagar.
        let de_volta = com(&sem, senha, &por(&exemplo));
        assert_eq!(em_ordem(&ler(&de_volta, senha).unwrap().anotacoes), em_ordem(&lido.anotacoes), "{nome}");
    }
}

#[test]
fn as_partes_de_um_trecho_que_atravessa_paginas_voltam_com_os_mesmos_codigos() {
    // É pelo código que o leitor sabe que são uma coisa só ("abc~1", "abc~2").
    let grifo = exemplo(6).remove(0);
    let partes = [("abc~1", 2), ("abc~2", 3)].map(|(id, pagina)| mudada(&mudada(&grifo, "id", json!(id)), "pagina", json!(pagina)));
    for (nome, senha) in [("horta.pdf", ""), ("giradas.pdf", ""), ("senha.pdf", "vaso")] {
        let pdf = com(&prova(nome), senha, &por(&partes));
        assert_eq!(em_ordem(&ler(&pdf, senha).unwrap().anotacoes), em_ordem(&partes), "{nome}");
        let sem = com(&pdf, senha, &apagar(&partes));
        assert_eq!(ler(&sem, senha).unwrap().anotacoes, [], "{nome}");
    }
}

#[test]
fn cada_gravacao_custa_pouco() {
    // O PDFium, sozinho, repetiria a imagem inteira da página a cada nota: uns 100 KB neste arquivo.
    for nome in ["escaneado.pdf", "horta.pdf"] {
        let original = prova(nome);
        let n = anotar(&original, "", &por(&exemplo(2)[..1])).unwrap().len();
        assert!(n < 3000, "{nome}: {n}");
    }
}

#[test]
fn sem_mudanca_nao_escreve() {
    let horta = prova("horta.pdf");
    assert_eq!(anotar(&horta, "", &[]).unwrap(), b"");
    assert_eq!(anotar(&horta, "", &[Mudanca::Apagar { id: "nunca-existiu".into() }]).unwrap(), b"");
    let a = exemplo(6).remove(0);
    assert_eq!(anotar(&horta, "", &[Mudanca::Por { anotacao: a.clone() }, Mudanca::Apagar { id: id(&a) }]).unwrap(), b"");
}

#[test]
fn muda_de_cor_de_comentario_e_de_lugar() {
    let mut pdf = prova("horta.pdf");
    let mut lista = exemplo(6);
    pdf = com(&pdf, "", &por(&lista));
    let passos: [(usize, &str, Value); 9] = [
        (0, "cor", json!("rosa")),
        (0, "cor", json!(null)),
        (0, "comentario", json!("Só um comentário, com ç, “aspas” e 🌱.\n\nDuas linhas depois.\t(fim)")),
        (0, "cor", json!("azul")),
        (1, "cor", json!("amarelo")),
        (3, "cor", json!(null)),
        (3, "pagina", json!(5)),
        (4, "texto", json!("comprar terra e um vaso bem maior do que o outro")),
        (5, "pagina", json!(4)),
    ];
    for (qual, campo, valor) in passos {
        lista[qual] = mudada(&lista[qual], campo, valor);
        pdf = com(&pdf, "", &por(&lista[qual..=qual]));
        assert_eq!(em_ordem(&ler(&pdf, "").unwrap().anotacoes), em_ordem(&lista), "{campo}");
    }
    std::fs::write(Path::new(env!("CARGO_TARGET_TMPDIR")).join("mudada.pdf"), &pdf).unwrap();
}

/// A tela não deixa sair da folha, mas a folha pode ter um tamanho qualquer.
#[test]
fn a_area_e_o_texto_na_beirada_e_maiores_que_a_folha() {
    let base = exemplo(6);
    let (area, texto) = (&base[3], &base[4]);
    for (nome, senha) in [("horta.pdf", ""), ("giradas.pdf", ""), ("escaneado.pdf", ""), ("senha.pdf", "vaso")] {
        let mut lista = Vec::new();
        for (i, q) in [[0.0, 0.0, 595.0, 842.0], [539.28, 0.0, 595.28, 23.6], [0.0, 818.3, 56.0, 841.9], [-200.0, -200.0, 2000.0, 2000.0]].iter().enumerate() {
            let quadro = json!({ "x1": q[0], "y1": q[1], "x2": q[2], "y2": q[3] });
            for (a, qual) in [(area, "area"), (texto, "texto")] {
                let a = mudada(&mudada(a, "quadro", quadro.clone()), "pagina", json!(1));
                lista.push(mudada(&a, "id", json!(format!("{qual}-{i}"))));
            }
        }
        let longo = mudada(&lista[1], "texto", json!("Uma linha de um texto muito comprido, que não acaba nunca. ".repeat(90).trim_end()));
        lista[1] = longo;
        let depois = com(&prova(nome), senha, &por(&lista));
        assert_eq!(em_ordem(&ler(&depois, senha).unwrap().anotacoes), em_ordem(&lista), "{nome}");
    }
}

#[test]
fn a_letra_do_texto_vai_uma_vez_so_em_cada_pdf() {
    let base = exemplo(2);
    let texto = |id: &str, texto: &str| mudada(&mudada(&base[4], "id", json!(id)), "texto", json!(texto));
    let letras = |pdf: &[u8]| pdf.windows(10).filter(|b| b == b"/FontFile2").count();
    for (nome, senha) in [("horta.pdf", ""), ("senha.pdf", "vaso"), ("escaneado.pdf", ""), ("sem-indice.pdf", "")] {
        let original = prova(nome);
        let ja_tinha = letras(&original);
        let sem_texto: Vec<_> = base.iter().filter(|a| !matches!(a, Anotacao::Texto { .. })).cloned().collect();
        let pdf = com(&original, senha, &por(&sem_texto));
        assert_eq!(letras(&pdf), ja_tinha, "{nome}: ninguém escreveu na página");

        let um = com(&pdf, senha, &por(&[texto("um", "comprar terra"), texto("dois", "e um vaso")]));
        assert_eq!(letras(&um), ja_tinha + 1, "{nome}");
        assert!(um.len() - pdf.len() < 45_000, "{nome}: {}", um.len() - pdf.len());

        let mais = com(&um, senha, &por(&[texto("um", "comprar terra e adubo"), texto("três", "não esquecer → sábado")]));
        assert_eq!(letras(&mais), ja_tinha + 1, "{nome}");
        assert!(mais.len() - um.len() < 5_000, "{nome}: {}", mais.len() - um.len());

        // A que ficou no arquivo serve de novo, mesmo sem nenhum texto na página.
        let sem = com(&mais, senha, &["um", "dois", "três"].map(|id| Mudanca::Apagar { id: id.into() }));
        assert_eq!(letras(&com(&sem, senha, &por(&[texto("quatro", "de novo")]))), ja_tinha + 1, "{nome}");
    }
}

#[test]
fn textos_dificeis() {
    let horta = prova("horta.pdf");
    let base = exemplo(6);
    for texto in ["", " ", "(a) \\ (b", "a\nb\n\nc", "\u{feff}bom", "Þórr ﬁ — ½", "中文 العربية 🇧🇷", "%PDF-1.7 endobj startxref", &"longo ".repeat(4000)] {
        let lista = [mudada(&base[0], "comentario", json!(texto)), mudada(&base[4], "texto", json!(texto)), mudada(&base[5], "autor", json!(texto))];
        let volta = ler(&com(&horta, "", &por(&lista)), "").unwrap().anotacoes;
        assert_eq!(em_ordem(&volta), em_ordem(&lista), "{texto:?}");
    }
    // O que o PDF não guarda sai, em vez de impedir a gravação.
    let sujo = mudada(&base[5], "texto", json!("a\u{0}b\u{1b}c\r\nd\u{85}"));
    let volta = ler(&com(&horta, "", &por(&[sujo])), "").unwrap().anotacoes;
    assert_eq!(volta[0], mudada(&base[5], "texto", json!("abc\nd")));
}

#[test]
fn o_que_outro_programa_fez_se_le_se_apaga_e_volta() {
    let original = prova("anotado-em-outro.pdf");
    let Lido { anotacoes, no_pdf_js, .. } = ler(&original, "").unwrap();
    let v = serde_json::to_value(&anotacoes).unwrap();
    assert!(v.as_array().unwrap().iter().all(|a| a["deFora"] == json!(true)));
    assert_eq!(v.as_array().unwrap().iter().map(|a| a["tipo"].as_str().unwrap()).collect::<Vec<_>>(), ["grifo", "sublinhado", "nota", "area"]);
    assert_eq!(no_pdf_js.len(), 4);
    // O trecho não está escrito na anotação do outro programa: vem da página.
    // Uma marca encosta na linha de cima, e o trecho não traz pedaços dela.
    assert_eq!(v[0]["trecho"], json!("que horas ele sai."));
    assert_eq!(v[1]["trecho"], json!("sol direto. As que dão fruto, como o tomat"));
    for a in &anotacoes {
        let sem = com(&original, "", &apagar(std::slice::from_ref(a)));
        let restam: Vec<_> = anotacoes.iter().filter(|b| *b != a).cloned().collect();
        assert_eq!(ler(&sem, "").unwrap().anotacoes, restam);
        // Ao desfazer, volta a mesma, com tudo o que o outro programa escreveu, e não uma imitação.
        let de_volta = com(&sem, "", &por(std::slice::from_ref(a)));
        assert_eq!(em_ordem(&ler(&de_volta, "").unwrap().anotacoes), em_ordem(&anotacoes));
        assert!(!de_volta[original.len()..].windows(10).any(|j| j == b"APUDLeitor"));
        // Mudar, não.
        let outra = mudada(a, "mudadaEm", json!("2026-12-24T10:00:00Z"));
        assert_eq!(anotar(&original, "", &por(&[outra])).unwrap_err().motivo, Motivo::PedidoErrado);
    }
}

#[test]
fn onde_nao_se_grava() {
    let uma = por(&exemplo(1)[..1]);
    for (nome, senha, motivo) in [
        ("nao-aceita-mudancas.pdf", "", Motivo::Protegido),
        ("senha.pdf", "", Motivo::PedeSenha),
        ("senha.pdf", "errada", Motivo::SenhaErrada),
        ("estragado.pdf", "", Motivo::Estragado),
        ("cortado.pdf", "", Motivo::Estragado),
    ] {
        assert_eq!(anotar(&prova(nome), senha, &uma).unwrap_err().motivo, motivo, "{nome}");
    }
    let lido = ler(&prova("nao-aceita-mudancas.pdf"), "").unwrap();
    assert_eq!(lido.recusa, Some(Motivo::Protegido));
}

#[test]
fn a_pagina_estragada_recusa_e_as_outras_aceitam() {
    let original = prova("pagina-estragada.pdf");
    let base = exemplo(6);
    let na_4 = mudada(&base[0], "pagina", json!(4));
    assert_eq!(anotar(&original, "", &por(&[na_4])).unwrap_err().motivo, Motivo::PedidoErrado);
    let volta = ler(&com(&original, "", &por(&base)), "").unwrap().anotacoes;
    assert_eq!(em_ordem(&volta), em_ordem(&base));
}

#[test]
fn pedidos_que_nao_fazem_sentido() {
    let horta = prova("horta.pdf");
    let a = exemplo(6).remove(0);
    for (campo, valor) in [
        ("id", json!("")),
        ("pagina", json!(0)),
        ("pagina", json!(7)),
        ("quadros", json!([])),
        ("quadros", json!([{ "x1": 10, "y1": 10, "x2": 10, "y2": 20 }])),
        ("quadros", json!([{ "x1": 10, "y1": 10, "x2": 1e300, "y2": 20 }])),
        ("criadaEm", json!("ontem")),
    ] {
        let falha = anotar(&horta, "", &por(&[mudada(&a, campo, valor)])).unwrap_err();
        assert_eq!(falha.motivo, Motivo::PedidoErrado, "{campo}");
    }
}

/// O sublinhado fica embaixo das letras, também quando a página gira no arquivo ou o texto está deitado nela.
#[test]
fn o_traco_segue_o_texto() {
    let base = mudada(&exemplo(6)[2], "deFora", json!(false));
    for (pdf, giro) in [(prova("horta.pdf"), 0), (prova("giradas.pdf"), 0), (deitado(), 90)] {
        let a = mudada(&mudada(&base, "pagina", json!(2)), "quadros", json!([{ "x1": 100, "y1": 100, "x2": 700, "y2": 700 }]));
        let final_novo = anotar(&pdf, "", &por(&[a])).unwrap();
        let texto = String::from_utf8_lossy(&final_novo);
        let traco = texto.lines().find(|l| l.contains(" m ")).unwrap().to_string();
        let certo = if giro == 0 { "36 w 100 160 m 700 160 l S" } else { "36 w 640 100 m 640 700 l S" };
        assert_eq!(traco, certo);
    }
}

/// A página 2 da horta com o texto escrito de baixo para cima, como numa folha deitada.
fn deitado() -> Vec<u8> {
    let mut doc = lopdf::Document::load_mem(&prova("horta.pdf")).unwrap();
    let pagina = doc.get_pages()[&2];
    let mut conteudo = b"q 0 1 -1 0 800 0 cm\n".to_vec();
    conteudo.extend(doc.get_page_content(pagina));
    doc.change_page_content(pagina, [&conteudo[..], b"\nQ"].concat()).unwrap();
    let mut saida = Vec::new();
    doc.save_to(&mut saida).unwrap();
    saida
}

/// O mesmo PDF com a página girada mais `quanto`, como a ferramenta Organizar a deixa: o que está em cima vai junto.
fn com_a_pagina_girada(pdf: &[u8], pagina: u32, quanto: i64) -> Vec<u8> {
    let mut doc = lopdf::Document::load_mem(pdf).unwrap();
    let id = doc.get_pages()[&pagina];
    let d = doc.get_dictionary_mut(id).unwrap();
    let giro = d.get(b"Rotate").and_then(|o| o.as_i64()).unwrap_or(0);
    d.set("Rotate", (giro + quanto) % 360);
    let mut saida = Vec::new();
    doc.save_to(&mut saida).unwrap();
    saida
}

/// O giro escrito, e a largura do desenho (a da linha do texto).
fn como_se_escreveu(pdf: &[u8], pagina: u32) -> (i64, f64) {
    let doc = lopdf::Document::load_mem(pdf).unwrap();
    let escrito = doc.get_page_annotations(doc.get_pages()[&pagina]).unwrap().into_iter().find(|d| d.get(b"Subtype").and_then(|o| o.as_name()).is_ok_and(|n| n == b"FreeText")).unwrap();
    let desenho = escrito.get(b"AP").unwrap().as_dict().unwrap().get(b"N").unwrap().as_reference().unwrap();
    let caixa = doc.get_object(desenho).unwrap().as_stream().unwrap().dict.get(b"BBox").unwrap().as_array().unwrap();
    (escrito.get(b"Rotate").and_then(|o| o.as_i64()).unwrap_or(0), f64::from(caixa[2].as_float().unwrap()))
}

#[test]
fn a_pagina_girou_depois_e_o_texto_continua_como_foi_escrito() {
    let na = |pagina: u32| mudada(&exemplo(6)[4], "pagina", json!(pagina));
    // A página 2 da horta está em pé; as de `giradas.pdf` já vêm em 90, 180 e 270.
    for (nome, pagina, era) in [("horta.pdf", 2, 0), ("giradas.pdf", 2, 90), ("giradas.pdf", 3, 180), ("giradas.pdf", 4, 270)] {
        let texto = na(pagina);
        let escrito = com(&prova(nome), "", &por(std::slice::from_ref(&texto)));
        let largura = if era % 180 == 0 { 120.0 } else { 20.0 };
        assert_eq!(como_se_escreveu(&escrito, pagina), (era, largura), "{nome}");
        assert_eq!(ler(&escrito, "").unwrap().anotacoes, [texto.clone()], "{nome}: em pé, não há o que dizer");
        for quanto in [90, 180, 270] {
            let girado = com_a_pagina_girada(&escrito, pagina, quanto);
            let deitado = mudada(&texto, "giro", json!(era));
            assert_eq!(ler(&girado, "").unwrap().anotacoes, [deitado.clone()], "{nome} mais {quanto}");
            assert_eq!(anotar(&girado, "", &por(&[deitado.clone()])).unwrap(), b"", "nada mudou, nada se escreve");

            // Mudar as palavras e o lugar não o põe em pé: a linha continua do comprimento que tinha.
            let mudado = mudada(&mudada(&deitado, "texto", json!("comprar adubo")), "quadro", json!({ "x1": 200.0, "y1": 100.0, "x2": 320.0, "y2": 120.0 }));
            let depois = com(&girado, "", &por(std::slice::from_ref(&mudado)));
            assert_eq!(ler(&depois, "").unwrap().anotacoes, [mudado.clone()], "{nome} mais {quanto}");
            assert_eq!(como_se_escreveu(&depois, pagina), (era, largura), "{nome} mais {quanto}");

            // Apagar e desfazer.
            let sem = com(&depois, "", &apagar(std::slice::from_ref(&mudado)));
            let de_volta = com(&sem, "", &por(std::slice::from_ref(&mudado)));
            assert_eq!(ler(&de_volta, "").unwrap().anotacoes, [mudado], "{nome} mais {quanto}");

            // Um novo, nessa mesma página, sai em pé como a pessoa a vê.
            let novo = mudada(&texto, "id", json!("novo"));
            let com_novo = com(&girado, "", &por(std::slice::from_ref(&novo)));
            assert_eq!(em_ordem(&ler(&com_novo, "").unwrap().anotacoes), em_ordem(&[deitado, novo]), "{nome} mais {quanto}");
        }
    }
}

#[test]
fn o_giro_do_texto_igual_ao_da_pagina_nao_se_guarda_e_o_torto_se_recusa() {
    let horta = prova("horta.pdf");
    let texto = &exemplo(6)[4];
    let volta = ler(&com(&horta, "", &por(&[mudada(texto, "giro", json!(0))])), "").unwrap().anotacoes;
    assert_eq!(volta, [texto.clone()]);
    let torto = anotar(&horta, "", &por(&[mudada(texto, "giro", json!(45))])).unwrap_err();
    assert_eq!(torto.motivo, Motivo::PedidoErrado);
}
