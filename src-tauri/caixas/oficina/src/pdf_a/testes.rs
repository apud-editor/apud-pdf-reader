use super::trabalho::Porque;
use super::*;
use crate::falha::Motivo;
use crate::pedidos::ler;
use lopdf::{dictionary, Dictionary, Document, Object};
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
        "anotacoes-de-fora.pdf" => Convertido { ficou: Ficou { links: vec![1], escondidas: [1].into(), ..Ficou::default() }, ..nada },
        // Uma camada que só se imprimia.
        "camadas.pdf" => Convertido { ficou: Ficou { papel: true, ..Ficou::default() }, ..nada },
        "som-video-e-anexos.pdf" => Convertido { ficou: Ficou { midia: [1].into(), links: vec![1], anexos: vec!["regas.csv".into(), "regas.txt".into()], comandos: true, ..Ficou::default() }, ..nada },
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

/// A letra que não veio no PDF se desenha com a do computador, e nem todo computador tem a japonesa.
fn tem_tinta(bytes: &[u8], linhas: usize) -> bool {
    let motor = crate::pdfium::motor().unwrap();
    let desenho = motor.abrir(bytes, None).unwrap().desenho(0, (595, 842), false).unwrap().unwrap();
    desenho.chunks_exact(4).take(595 * linhas).any(|p| p[0] < 128)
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
            assert_eq!(feito.err().unwrap().motivo, Motivo::FolhaEnorme, "{nome}");
            continue;
        }
        let Feito { dito, copia, porques } = feito.unwrap_or_else(|e| panic!("{nome}: {e:?}"));
        let mut certo = esperado(&nome);
        if nome == "letra-do-japao.pdf" && !tem_tinta(&antes, 100) {
            certo.sem_letra = vec![1];
        }
        assert_eq!(dito, certo, "{nome}: {porques:?}");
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

/// O "horta.pdf" com uma anotação a mais na primeira página, e o que se quiser mudar nele.
fn com_anotacao(anotacao: Dictionary, mudar: impl FnOnce(&mut Document)) -> Convertido {
    let mut doc = Document::load_mem(&prova("horta.pdf")).unwrap();
    let id = doc.page_iter().next().unwrap();
    doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Annots", vec![Object::Dictionary(anotacao)]);
    mudar(&mut doc);
    converter(salvo(&mut doc), "").unwrap().dito
}

fn salvo(doc: &mut Document) -> Vec<u8> {
    let mut b = Vec::new();
    doc.save_to(&mut b).unwrap();
    b
}

/// Um PDF/A não tem nada que só apareça no papel, nem nada que se esconda: o que era assim sai, e a tela fica sabendo.
#[test]
fn o_que_nao_se_via_sai_e_fica_dito() {
    let quadrado = |f: i64| dictionary! { "Type" => "Annot", "Subtype" => "Square", "Rect" => vec![9.into(), 9.into(), 18.into(), 18.into()], "F" => f };
    let com = |mut d: Dictionary, desenho: &str| com_anotacao(Dictionary::new(), |doc| {
        let desenho = doc.add_object(lopdf::Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 9.into(), 9.into()] }, desenho.into()));
        d.set("AP", dictionary! { "N" => desenho });
        let id = doc.page_iter().next().unwrap();
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Annots", vec![Object::Dictionary(d)]);
    }).ficou;
    let (nada, tinta) = (Ficou::default(), "0 0 9 9 re f");
    let escondida = Ficou { escondidas: [1].into(), ..nada.clone() };
    assert_eq!(com(quadrado(4), tinta), nada);
    assert_eq!(com(quadrado(4 | 32), tinta), Ficou { papel: true, ..nada.clone() });
    // Escondida sem nada nela, não é perda.
    assert_eq!(com(quadrado(2), ""), nada);
    for f in [2, 32, 2 | 4] {
        assert_eq!(com(quadrado(f), tinta), escondida, "{f}");
        let mut nota = quadrado(f);
        nota.set("Contents", Object::string_literal("Regar cedo"));
        assert_eq!(com_anotacao(nota, |_| ()).ficou, escondida, "{f}");
    }
    // O texto que só veio formatado também é texto; a marca sem nada dentro, não.
    for (formatado, certo) in [("<body><p>Regar cedo</p></body>", &escondida), ("<body><p> </p></body>", &nada)] {
        let mut nota = quadrado(2);
        nota.set("RC", Object::string_literal(formatado));
        assert_eq!(com_anotacao(nota, |_| ()).ficou, *certo, "{formatado}");
    }
    let campo = |f: i64, valor: &str| dictionary! {
        "Type" => "Annot", "Subtype" => "Widget", "FT" => "Tx", "T" => Object::string_literal("total"), "V" => Object::string_literal(valor), "Rect" => vec![9.into(), 9.into(), 99.into(), 18.into()], "F" => f,
    };
    assert_eq!(com_anotacao(campo(2, "cenoura"), |_| ()).ficou, Ficou { campos_escondidos: [1].into(), ..nada.clone() });
    assert_eq!(com_anotacao(campo(2, ""), |_| ()).ficou, nada);
    assert_eq!(com_anotacao(campo(4, "cenoura"), |_| ()).ficou, nada);
    // De um tipo que não existe: com desenho, vira um carimbo e o comentário fica. Sem desenho, não aparece em lugar nenhum.
    let mut nova = quadrado(4);
    nova.set("Subtype", "Horta");
    nova.set("Contents", Object::string_literal("Regar cedo"));
    assert_eq!(com(nova.clone(), tinta), nada);
    assert_eq!(com_anotacao(nova, |_| ()).ficou, escondida);
}

/// O filme não toca mais, mas o que alguém escreveu sobre ele continua no comentário, com o mesmo desenho.
#[test]
fn a_descricao_de_um_filme_fica() {
    for tipo in ["Movie", "Screen", "3D", "RichMedia"] {
        for chave in ["Contents", "RC"] {
            let mut doc = Document::load_mem(&uma_pagina("0 0 9 9 re f", Dictionary::new())).unwrap();
            let desenho = doc.add_object(lopdf::Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 90.into(), 90.into()] }, b"0 0 90 90 re f".to_vec()));
            let mut filme = dictionary! { "Type" => "Annot", "Subtype" => tipo, "Rect" => vec![90.into(), 90.into(), 180.into(), 180.into()], "F" => 4 };
            filme.set(chave, Object::string_literal("Como regar"));
            let com = |filme: &Dictionary| {
                let mut doc = doc.clone();
                let id = doc.page_iter().next().unwrap();
                doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Annots", vec![Object::Dictionary(filme.clone())]);
                converter(salvo(&mut doc), "").unwrap()
            };
            assert_eq!(com(&filme).dito.ficou.escondidas, [1].into(), "{tipo}: sem desenho, o que se escreveu não aparece em lugar nenhum");
            filme.set("AP", dictionary! { "N" => desenho });
            let feito = com(&filme);
            assert_eq!(feito.dito, Convertido { ficou: Ficou { midia: [1].into(), ..Ficou::default() }, ..Convertido::default() }, "{tipo}");
            let copia = Document::load_mem(&feito.copia.unwrap()).unwrap();
            let pagina = copia.get_dictionary(copia.page_iter().next().unwrap()).unwrap();
            let carimbo = copia.dereference(&copia.dereference(pagina.get(b"Annots").unwrap()).unwrap().1.as_array().unwrap()[0]).unwrap().1.as_dict().unwrap();
            assert_eq!(carimbo.get(b"Subtype").unwrap().as_name().unwrap(), b"Stamp");
            assert_eq!(carimbo.get(chave.as_bytes()).unwrap().as_str().unwrap(), b"Como regar", "{tipo}");
        }
    }
}

/// O "Aceita" que o Acrobat junta a um comentário vem escondido. Fica, sem aparecer na página, e ninguém precisa saber.
#[test]
fn o_andamento_de_um_comentario_fica() {
    let feito = converter(prova("respostas.pdf"), "").unwrap();
    assert!(feito.dito.imagens.is_empty() && !feito.dito.ficou.escondidas.contains(&3), "{:?}", feito.dito);
    let doc = Document::load_mem(feito.copia.as_ref().unwrap()).unwrap();
    let andamento: Vec<&Dictionary> = doc.objects.values().filter_map(|o| o.as_dict().ok()).filter(|d| d.has(b"StateModel")).collect();
    let [d] = andamento[..] else { panic!("{andamento:?}") };
    assert_eq!(d.get(b"State").unwrap().as_str().unwrap(), b"Accepted");
    assert_eq!(d.get(b"F").unwrap().as_i64().unwrap(), 28);
    let resposta = doc.get_dictionary(d.get(b"IRT").unwrap().as_reference().unwrap()).unwrap();
    assert!(resposta.has(b"Contents"));
    let desenho = d.get(b"AP").unwrap().as_dict().unwrap().get(b"N").unwrap().as_reference().unwrap();
    assert!(doc.get_object(desenho).unwrap().as_stream().unwrap().get_plain_content().unwrap().is_empty());
}

#[test]
fn o_que_o_pdf_fazia_sozinho_fica_dito() {
    let script = || dictionary! { "S" => "JavaScript", "JS" => Object::string_literal("app.beep(0)") };
    let raiz = |doc: &mut Document| doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
    let com = |mudar: &dyn Fn(&mut Document)| com_anotacao(Dictionary::new(), mudar).ficou;
    let (nada, comandos) = (Ficou::default(), Ficou { comandos: true, ..Ficou::default() });
    let em_por = |chave: &'static str, o: Object| move |doc: &mut Document| {
        let id = raiz(doc);
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set(chave, o.clone());
    };
    assert_eq!(com(&em_por("OpenAction", script().into())), comandos);
    assert_eq!(com(&em_por("AA", dictionary! { "WC" => script() }.into())), comandos);
    assert_eq!(com(&em_por("Names", dictionary! { "JavaScript" => dictionary! { "Names" => vec![Object::string_literal("a"), script().into()] } }.into())), comandos);
    assert_eq!(com(&|doc| {
        let id = doc.page_iter().next().unwrap();
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("AA", dictionary! { "O" => script() });
    }), comandos);
    // Abrir numa página não é nada que se perca.
    assert_eq!(com(&|doc| {
        let (id, p) = (raiz(doc), doc.page_iter().next().unwrap());
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("OpenAction", dictionary! { "S" => "GoTo", "D" => vec![p.into(), "Fit".into()] });
    }), nada);
}

/// Um PDF de uma página, com este desenho e estes recursos.
fn uma_pagina(desenho: &str, recursos: Dictionary) -> Vec<u8> {
    let mut doc = Document::with_version("1.7");
    let paginas = doc.new_object_id();
    let conteudo = doc.add_object(lopdf::Stream::new(Dictionary::new(), desenho.as_bytes().to_vec()));
    let pagina = doc.add_object(dictionary! { "Type" => "Page", "Parent" => paginas, "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()], "Contents" => conteudo, "Resources" => recursos });
    doc.objects.insert(paginas, dictionary! { "Type" => "Pages", "Kids" => vec![pagina.into()], "Count" => 1 }.into());
    let raiz = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => paginas });
    doc.trailer.set("Root", raiz);
    salvo(&mut doc)
}

/// O texto sem tinta não precisa da letra dentro, mas um sinal que ela não tem não pode ficar.
#[test]
fn o_texto_invisivel_com_um_sinal_que_nao_existe() {
    for base in ["Helvetica", "Times-Roman", "Courier", "Arial"] {
        for sinal in ["\\t", "\\n", "\\000", "\\001", "\t", " "] {
            let letra = dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => base, "Encoding" => "WinAnsiEncoding" };
            let antes = uma_pagina(&format!("BT /F 14 Tf 3 Tr 50 700 Td (antes{sinal}depois) Tj ET"), dictionary! { "Font" => dictionary! { "F" => letra } });
            let copia = converter(antes.clone(), "").unwrap_or_else(|e| panic!("{base} {sinal:?}: {e:?}")).copia.expect("já era?");
            // A cópia não tem a letra, e então não tem o sinal; ou tem a letra.
            let doc = Document::load_mem(&copia).unwrap();
            let com_letra = doc.objects.values().any(|o| o.as_dict().is_ok_and(|d| ["FontFile", "FontFile2", "FontFile3"].iter().any(|k| d.has(k.as_bytes()))));
            assert!(com_letra || sinal == " " && base != "Arial", "{base} {sinal:?}");
            let lido = |b: &[u8]| texto(b, 0).split_whitespace().collect::<Vec<_>>().join(" ");
            assert!(lido(&copia).starts_with("antes") && lido(&copia).ends_with("depois"), "{:?}", lido(&copia));
        }
    }
}

/// Uma língua de que nem o PDF nem o computador têm a letra: a imagem sai com um vazio ali, e isso se diz.
#[test]
fn o_texto_sem_letra_nenhuma_fica_dito() {
    let com = |texto: &str, modo: i64| {
        let filha = dictionary! {
            "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => "Horta", "CIDSystemInfo" => dictionary! { "Registry" => Object::string_literal("Adobe"), "Ordering" => Object::string_literal("Identity"), "Supplement" => 0 },
            "FontDescriptor" => dictionary! { "Type" => "FontDescriptor", "FontName" => "Horta", "Flags" => 4, "FontBBox" => vec![0.into(), 0.into(), 9.into(), 9.into()], "ItalicAngle" => 0, "Ascent" => 9, "Descent" => 0, "CapHeight" => 9, "StemV" => 9 },
        };
        let letra = dictionary! { "Type" => "Font", "Subtype" => "Type0", "BaseFont" => "Horta", "Encoding" => "Identity-H", "DescendantFonts" => vec![filha.into()] };
        let sinais: String = texto.encode_utf16().map(|c| format!("{c:04X}")).collect();
        let pdf = uma_pagina(&format!("BT /F 20 Tf {modo} Tr 40 150 Td <{sinais}> Tj ET"), dictionary! { "Font" => dictionary! { "F" => letra } });
        (tem_tinta(&pdf, 842), converter(pdf, "").unwrap().dito)
    };
    // Letras da Etiópia.
    let (desenhada, d) = com("\u{1230}\u{120b}\u{121d}", 0);
    assert_eq!((&d.imagens[..], d.sem_letra.is_empty()), (&[1][..], desenhada));
    assert!(com("\u{1230}\u{120b}\u{121d}", 3).1.sem_letra.is_empty(), "sem tinta, não falta nada");
}

/// Uma cor sem nada dentro derrubava a oficina.
#[test]
fn a_cor_vazia_nao_derruba() {
    let antes = uma_pagina("/C cs 0.5 sc 50 50 99 99 re f BT ET", dictionary! { "ColorSpace" => dictionary! { "C" => Vec::<Object>::new() } });
    assert!(converter(antes, "").unwrap().copia.is_some());
}

/// Na página que vira imagem, o texto que corre para trás ou se amontoa continua a se ler na ordem.
#[test]
fn o_texto_de_uma_imagem_nao_se_embaralha() {
    let fontes = || {
        let quase_sem_largura = dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding", "FirstChar" => 0, "LastChar" => 255, "Widths" => vec![Object::Integer(75); 256] };
        dictionary! { "Font" => dictionary! { "F" => dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" }, "Z" => quase_sem_largura } }
    };
    // Tantos "q" um dentro do outro nenhum PDF/A aceita.
    let (abre, fecha) = ("q ".repeat(30), "Q ".repeat(30));
    for (desenho, certo) in [("/F -14 Tf 300 700 Td (da feira) Tj", "da feira"), ("/F -14 Tf -1 0 0 -1 50 700 Tm (da feira) Tj", "da feira"), ("/Z 14 Tf 300 700 Td (cedo) Tj", "cedo"), ("/Z 14 Tf 300 700 Td (aabba) Tj", "aabba")] {
        let Feito { copia, dito, .. } = converter(uma_pagina(&format!("{abre} BT {desenho} ET {fecha}"), fontes()), "").unwrap_or_else(|e| panic!("{desenho}: {e:?}"));
        assert_eq!(dito.imagens, [1], "{desenho}");
        let so_letras: String = texto(&copia.unwrap(), 0).split_whitespace().collect();
        assert_eq!(so_letras, certo.replace(' ', ""), "{desenho}");
    }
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
    assert_eq!(falha.motivo, Motivo::FolhaEnorme);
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

/// Desenhos dentro de desenhos: 2 KB no disco e bilhões de peças na memória. Recusa-se antes de desenhar.
#[test]
fn o_que_nao_cabe_na_memoria_se_recusa_antes() {
    let aninhado = |niveis: usize, estraga: &str| {
        let mut doc = Document::load_mem(&uma_pagina(&format!("{estraga} /X Do"), Dictionary::new())).unwrap();
        let mut x = None;
        for i in 0..=niveis {
            let desenho = if i == 0 { "0 0 9 9 re f".into() } else { format!("{estraga}\n") + &"/X Do\n".repeat(10) };
            let mut d = dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 99.into(), 99.into()] };
            if let Some(x) = x {
                d.set("Resources", dictionary! { "XObject" => dictionary! { "X" => Object::Reference(x) } });
            }
            x = Some(doc.add_object(lopdf::Stream::new(d, desenho.into_bytes())));
        }
        let id = doc.page_iter().next().unwrap();
        doc.get_object_mut(id).unwrap().as_dict_mut().unwrap().set("Resources", dictionary! { "XObject" => dictionary! { "X" => x.unwrap() } });
        salvo(&mut doc)
    };
    assert!(converter(aninhado(3, ""), "").is_ok());
    for estraga in ["", ">> ) 1..2"] {
        for niveis in [6, 9, 30] {
            let comeco = std::time::Instant::now();
            assert_eq!(converter(aninhado(niveis, estraga), "").err().unwrap().motivo, Motivo::NaoViraPdfA, "{niveis} {estraga}");
            assert!(comeco.elapsed().as_secs() < 5);
        }
    }
}
