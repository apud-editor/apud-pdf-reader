//! O que o conserto não pode deixar de fazer. A medida inteira, que demora, está em `medida.rs`.

use super::estragador::{com_zeros, estragos, sem_o_objeto, sorteado};
use super::medida::{escritas, provar, provas, JA_ESTRAGADOS};
use super::{consertar, Consertado, Conserto, Falta, OQue};
use crate::falha::Motivo;
use crate::pdfium::motor;
use flate2::write::ZlibEncoder;
use std::io::Write;
use std::time::{Duration, Instant};

pub fn prova(nome: &str) -> Vec<u8> {
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let onde = [format!("../../../testes/pdfs/{nome}.pdf"), format!("tests/pdfs/{nome}.pdf")];
    onde.iter().find_map(|c| std::fs::read(raiz.join(c)).ok()).unwrap_or_else(|| panic!("{nome}?"))
}

pub fn textos(pdf: &[u8], senha: &str) -> Vec<String> {
    let motor = motor().unwrap();
    let pdf = motor.abrir(pdf, Some(senha)).unwrap();
    (0..pdf.paginas()).map(|i| escritas(&pdf, i)).collect()
}

/// O conserto, que tem de ter saído.
pub fn feito(bytes: &[u8], senha: &str) -> (Consertado, Vec<u8>) {
    match consertar(bytes, senha, None) {
        Ok((Conserto::Consertado(c), pdf)) => (c, pdf),
        outro => panic!("não consertou: {:?}", outro.map(|(c, _)| c)),
    }
}

pub fn deu(bytes: &[u8]) -> Conserto {
    consertar(bytes, "", None).unwrap().0
}

/// Um PDF escrito à mão. Os objetos se numeram a partir de 1, e o primeiro é o catálogo.
pub fn a_mao(objetos: &[Vec<u8>]) -> Vec<u8> {
    let mut b = b"%PDF-1.7\n".to_vec();
    let mut lugares = Vec::new();
    for (i, o) in objetos.iter().enumerate() {
        lugares.push(b.len());
        b.extend([format!("{} 0 obj\n", i + 1).as_bytes(), o, b"\nendobj\n"].concat());
    }
    let indice = b.len();
    b.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objetos.len() + 1).bytes());
    lugares.iter().for_each(|l| b.extend(format!("{l:010} 00000 n \n").bytes()));
    b.extend(format!("trailer\n<</Size {}/Root 1 0 R>>\nstartxref\n{indice}\n%%EOF\n", objetos.len() + 1).bytes());
    b
}

pub fn fluxo(dict: &str, dados: &[u8]) -> Vec<u8> {
    [format!("<<{dict}/Length {}>>\nstream\n", dados.len()).as_bytes(), dados, b"\nendstream"].concat()
}

pub fn apertado(dados: &[u8]) -> Vec<u8> {
    let mut z = ZlibEncoder::new(Vec::new(), flate2::Compression::best());
    z.write_all(dados).unwrap();
    z.finish().unwrap()
}

/// Uma página com um texto por linha.
fn com_texto(linhas: usize) -> String {
    (0..linhas).map(|i| format!("BT /F1 12 Tf 72 {} Td (linha {i}, com a couve de numero {}) Tj ET\n", 720 - i * 14, i * i)).collect()
}

fn uma_pagina(conteudo: Vec<u8>) -> Vec<Vec<u8>> {
    vec![
        b"<</Type/Catalog/Pages 2 0 R>>".to_vec(),
        b"<</Type/Pages/Count 1/Kids[3 0 R]>>".to_vec(),
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>".to_vec(),
        conteudo,
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>".to_vec(),
    ]
}

#[test]
fn o_que_esta_bom_esta_em_ordem() {
    for (nome, bytes, senha) in provas() {
        if ["estragad", "cortado", "sem-indice", "lixo-antes"].iter().any(|r| nome.contains(r)) {
            continue;
        }
        let paginas = {
            let motor = motor().unwrap();
            // Estes nem o PDFium abre: são de provar outras recusas.
            let Ok(pdf) = motor.abrir(&bytes, Some(senha)) else { continue };
            pdf.paginas() as u32
        };
        let (conserto, pdf) = consertar(&bytes, senha, None).unwrap_or_else(|e| panic!("{nome}: {e}"));
        assert_eq!((conserto, pdf.len()), (Conserto::EmOrdem { paginas }, 0), "{nome}");
    }
}

/// Um PDF certo que a tela não mostra inteiro também se refaz: para quem o lê, faltam páginas.
#[test]
fn o_que_a_tela_nao_mostra_inteiro_se_refaz() {
    let sao = prova("horta");
    assert_eq!(consertar(&sao, "", Some(6)).unwrap().0, Conserto::EmOrdem { paginas: 6 });
    let (Conserto::Consertado(c), novo) = consertar(&sao, "", Some(0)).unwrap() else { panic!("não refez") };
    assert_eq!((c.paginas, c.faltas.len(), textos(&novo, "")), (6, 0, textos(&sao, "")));
}

/// De cada página que não ficou igual à do original, alguma coisa se diz. E o que se recupera não diminui.
#[test]
fn nada_se_perde_calado() {
    // (o PDF, a senha, quantas páginas se recuperam somando todos os estragos). As que saem com outra letra não entram na
    // conta: a letra que faz as vezes da perdida não é a mesma no Windows, e ali a página pode ficar diferente.
    for (nome, senha, ao_menos) in [("horta", "", 142), ("outro-inteiro", "", 137), ("ficha-com-senha", "vaso", 55), ("assinado-com-campos", "", 34), ("cifra-aes-256-moderno", "vaso", 36)] {
        let sao = prova(nome);
        let textos = textos(&sao, senha);
        let mut certas = 0;
        for e in estragos(&sao) {
            let p = provar((&sao, &textos), &e.bytes, senha);
            // Zeros no meio de uma figura guardada sem apertar são pontos pretos: não há como saber.
            let sem_como_saber = nome == "outro-inteiro" && e.nome == "64 zeros em 70%";
            assert!(p.caladas.is_empty() || sem_como_saber, "{nome}, {}: {:?} ({})", e.nome, p.caladas, p.motivo);
            certas += p.certas - p.alarmes;
        }
        println!("{nome}: {certas}");
        assert!(certas >= ao_menos, "{nome}: {certas}, eram {ao_menos}");
    }
}

/// O mesmo arquivo dá sempre a mesma resposta, e não a da ordem em que as coisas calharam de ser lidas.
#[test]
fn duas_vezes_da_o_mesmo() {
    // Em cada cópia, o número do documento é outro, e a cifra sorteia.
    let sem_acaso = |mut pdf: Vec<u8>| {
        let i = memchr::memmem::rfind(&pdf, b"/ID").unwrap_or(pdf.len());
        pdf[i..].fill(b' ');
        pdf
    };
    for (nome, senha) in [("dia-a-dia/oficio", ""), ("planilhas/titulos", ""), ("cores", ""), ("ficha-com-senha", "vaso")] {
        for e in estragos(&prova(nome)) {
            let vez = || consertar(&e.bytes, senha, None).map(|(c, pdf)| (c, pdf.len(), if senha.is_empty() { sem_acaso(pdf) } else { Vec::new() })).map_err(|f| f.motivo);
            let primeira = vez();
            assert!((0..3).all(|_| vez() == primeira), "{nome}, {}", e.nome);
        }
    }
}

#[test]
fn o_indice_as_quebras_e_o_lixo_nao_custam_pagina_nenhuma() {
    for (nome, senha) in [("horta", ""), ("giradas", ""), ("senha", "vaso"), ("respostas", ""), ("planilhas/fatura", "")] {
        let sao = prova(nome);
        let textos = textos(&sao, senha);
        for e in estragos(&sao).iter().filter(|e| ["índice", "lixo", "sem catálogo", "sem árvore", "quebras de Windows"].iter().any(|j| e.nome.starts_with(j))) {
            let p = provar((&sao, &textos), &e.bytes, senha);
            assert_eq!((p.certas, p.caladas.len()), (textos.len(), 0), "{nome}, {}: {}", e.nome, p.motivo);
            // O que está fora do PDF não põe em dúvida o que está dentro.
            assert!(!e.nome.starts_with("lixo") || p.alarmes == 0, "{nome}, {}: {}", e.nome, p.motivo);
        }
    }
}

#[test]
fn a_pagina_que_nao_se_le_fica_em_branco_no_lugar_dela() {
    let (c, pdf) = feito(&prova("conteudo-estragado"), "");
    assert_eq!(c.faltas, [Falta { pagina: 4, em_branco: true, pedaco: true, figura: false, letra: false }]);
    let (sao, novo) = (textos(&prova("horta"), ""), textos(&pdf, ""));
    assert_eq!(novo.len(), 6);
    assert_eq!(novo[3], "");
    assert!((0..6).filter(|i| *i != 3).all(|i| novo[i] == sao[i]));
}

#[test]
fn da_pagina_lida_pela_metade_fica_a_metade() {
    let texto = com_texto(50);
    let mut conteudo = apertado(texto.as_bytes());
    let meio = conteudo.len() / 2;
    conteudo[meio..meio + 40].fill(0);
    let pdf = a_mao(&uma_pagina(fluxo("/Filter/FlateDecode", &conteudo)));
    let (c, novo) = feito(&pdf, "");
    assert_eq!(c.faltas, [Falta { pagina: 1, em_branco: false, pedaco: true, figura: false, letra: false }]);
    let (inteiro, metade) = (textos(&a_mao(&uma_pagina(fluxo("", texto.as_bytes()))), ""), textos(&novo, ""));
    assert!(inteiro[0].starts_with(&metade[0]), "{:?}", metade[0]);
    assert!(metade[0].len() * 3 > inteiro[0].len(), "só veio {:?}", metade[0]);
}

#[test]
fn a_foto_e_a_letra_perdidas_nao_levam_a_pagina() {
    for (marca, e) in [("/Image", (true, false)), ("/Font", (false, true))] {
        let sao = prova("inteiro");
        let (c, novo) = feito(&sem_o_objeto(&sao, marca).unwrap(), "");
        assert_eq!(c.paginas, 6, "{marca}");
        assert!(!c.faltas.is_empty() && c.faltas.iter().all(|f| (f.figura, f.letra) == e && !f.em_branco && !f.pedaco), "{marca}: {:?}", c.faltas);
        let (sao, novo) = (textos(&sao, ""), textos(&novo, ""));
        assert!(novo.iter().zip(&sao).all(|(n, s)| n.len() * 2 >= s.len()), "{marca}: {novo:?}");
    }
}

/// Um PDF sem índice, só com estes objetos, do 1 em diante.
fn solto(objetos: &[&str]) -> Vec<u8> {
    let corpo: String = objetos.iter().enumerate().map(|(i, o)| format!("{} 0 obj\n{o}\nendobj\n", i + 1)).collect();
    format!("%PDF-1.4\n{corpo}").into_bytes()
}

/// O que sai não pode apontar para nada, nem trazer uma coisa no lugar de outra: há leitores que reclamam.
#[test]
fn o_que_a_pagina_chama_e_sumiu_ganha_alguem_no_lugar() {
    let desenho = |d: &str| format!("<</Length {}>>stream\n{d}\nendstream", d.len());
    let estragado = solto(&[
        "<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[7 0 R 90 0 R 8 0 R]>>>>",
        "<</Type/Pages/Count 2/Kids[3 0 R 4 0 R]/MediaBox[0 0 200 200]/Resources 91 0 R>>",
        "<</Type/Page/Parent 2 0 R/Contents 5 0 R/Annots[7 0 R 92 0 R]>>",
        "<</Type/Page/Parent 2 0 R/Contents 6>>",
        &desenho("q /G1 gs /F1 12 Tf BT 20 100 Td (Pera e uva) Tj ET Q /Im1 Do BT /F2 12 Tf 20 50 Td <00240025> Tj ET"),
        "7",
        "<</Type/Annot/Subtype/Widget/FT/Tx/T(nome)>>",
        "[1 2]",
    ]);
    let (c, novo) = feito(&estragado, "");
    assert_eq!((c.paginas, c.faltas.iter().map(|f| (f.pagina, f.em_branco)).collect::<Vec<_>>()), (2, vec![(1, false), (2, true)]));
    assert!(textos(&novo, "")[0].starts_with("Peraeuva"));
    let d = lopdf::Document::load_mem(&novo).unwrap();
    let paginas: Vec<_> = d.get_pages().into_values().map(|p| d.get_dictionary(p).unwrap()).collect();
    let usa = |lista: &str, nome: &str| d.get_dict_in_dict(d.get_dict_in_dict(paginas[0], b"Resources").unwrap(), lista.as_bytes()).unwrap().get(nome.as_bytes()).and_then(|o| d.dereference(o)).unwrap().1;
    assert!(usa("XObject", "Im1").as_stream().is_ok());
    assert!(usa("ExtGState", "G1").as_dict().is_ok());
    assert_eq!(usa("Font", "F1").as_dict().unwrap().get(b"BaseFont").unwrap().as_name().unwrap(), b"Helvetica");
    // Dois bytes por letra, e ninguém sabe quais são: não se inventa um texto.
    assert_eq!(usa("Font", "F2").as_dict().unwrap().get(b"Subtype").unwrap().as_name().unwrap(), b"Type0");
    assert!(!paginas[1].has(b"Contents"));
    assert_eq!(paginas[0].get(b"Annots").unwrap().as_array().unwrap().len(), 0);
    let campos = d.get_dict_in_dict(d.catalog().unwrap(), b"AcroForm").unwrap().get(b"Fields").unwrap().as_array().unwrap();
    assert_eq!(campos.len(), 1);
}

#[test]
fn dois_pdfs_colados_saem_um_depois_do_outro() {
    let (um, outro) = (prova("horta"), prova("giradas"));
    let (c, novo) = feito(&[&um[..], &outro].concat(), "");
    let esperado = [textos(&um, ""), textos(&outro, "")].concat();
    assert_eq!((c.colados, c.paginas as usize, c.faltas.len()), (2, esperado.len(), 0));
    assert_eq!(textos(&novo, ""), esperado);
}

#[test]
fn o_download_que_recomecou_e_um_pdf_so() {
    let sao = prova("horta");
    let (c, novo) = feito(&[&sao[..sao.len() / 2], &sao].concat(), "");
    assert_eq!((c.colados, c.paginas, c.faltas.len()), (1, 6, 0));
    assert_eq!(textos(&novo, ""), textos(&sao, ""));
}

/// O PDFium não pula uma quebra de linha a mais antes do conteúdo apertado, e mostraria a página em branco.
#[test]
fn a_quebra_a_mais_antes_do_conteudo_sai() {
    let certo = a_mao(&uma_pagina(fluxo("/Filter/FlateDecode", &apertado(com_texto(9).as_bytes()))));
    let torto = a_mao(&uma_pagina(fluxo("/Filter/FlateDecode", &[b"\n", &apertado(com_texto(9).as_bytes())[..]].concat())));
    let (c, novo) = feito(&torto[..torto.len() - 60], "");
    assert_eq!((c.faltas.len(), textos(&novo, "")), (0, textos(&certo, "")));
}

/// O download que voltou um pouco atrás do lugar em que parou.
#[test]
fn o_pedaco_que_veio_duas_vezes_sai_do_arquivo() {
    let sao = prova("fotos");
    for onde in [sao.len() / 4, sao.len() / 2] {
        let (c, novo) = feito(&[&sao[..onde], &sao[onde - 1500..]].concat(), "");
        assert_eq!((c.paginas, c.faltas.as_slice(), textos(&novo, "")), (6, &[][..], textos(&sao, "")));
    }
}

/// Os bytes que entraram num desenho escrito sem apertar, e o arquivo aberto e salvo como texto, que troca o que não é letra.
#[test]
fn o_lixo_no_meio_de_um_desenho_sem_apertar_se_nota() {
    let texto = com_texto(12);
    let sao = a_mao(&uma_pagina(fluxo("", texto.as_bytes())));
    assert_eq!(deu(&sao), Conserto::EmOrdem { paginas: 1 });
    let onde = sao.windows(8).position(|j| j == b"(linha 5").unwrap();
    let mut sujo = sao.clone();
    sujo[onde..onde + 60].copy_from_slice(&super::estragador::lixo(60));
    assert!(matches!(deu(&sujo), Conserto::Consertado(c) if c.faltas.len() == 1));
    let acentos = [texto.as_bytes(), b"BT /F1 12 Tf 72 90 Td (pe de caf\xe9, sab\xe3o, a\xe7ucar) Tj ET"].concat();
    let como_texto = String::from_utf8_lossy(&a_mao(&uma_pagina(fluxo("", &acentos)))).into_owned();
    assert!(matches!(deu(como_texto.as_bytes()), Conserto::Consertado(c) if c.faltas.len() == 1));
}

#[test]
fn o_que_nao_e_pdf_se_diz_o_que_e() {
    assert_eq!(deu(b"<!DOCTYPE html>\n<html><body>Sua sessao expirou</body></html>"), Conserto::NaoEPdf { o_que: OQue::PaginaDaInternet });
    assert_eq!(deu(b""), Conserto::NaoEPdf { o_que: OQue::Vazio });
    assert_eq!(deu(&[0; 40_000]), Conserto::NaoEPdf { o_que: OQue::Vazio });
    assert_eq!(deu(&prova("horta")[..60]), Conserto::Nada);
    assert_eq!(deu(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n"), Conserto::Nada);
}

#[test]
fn a_senha_continua_e_e_pedida() {
    let estragado = &estragos(&prova("senha")).into_iter().find(|e| e.nome == "índice errado").unwrap().bytes;
    for (senha, motivo) in [("", Motivo::PedeSenha), ("vazo", Motivo::SenhaErrada)] {
        assert_eq!(consertar(estragado, senha, None).unwrap_err().motivo, motivo);
    }
    let (c, novo) = feito(estragado, "vaso");
    assert_eq!((c.paginas, c.faltas.len()), (6, 0));
    assert_eq!(motor().unwrap().abrir(&novo, None).err().unwrap().motivo, Motivo::PedeSenha);
    assert_eq!(textos(&novo, "vaso"), textos(&prova("senha"), "vaso"));
}

#[test]
fn a_assinatura_se_perde_e_isso_se_diz() {
    let estragado = estragos(&prova("assinado")).into_iter().find(|e| e.nome == "índice errado").unwrap().bytes;
    let (c, novo) = feito(&estragado, "");
    assert!(c.assinado);
    assert!(memchr::memmem::find(&novo, b"/ByteRange").is_none());
}

/// Feitos de propósito para derrubar quem os lê, ou para nunca acabar.
#[test]
fn os_maldosos_acabam_depressa() {
    let muitos = |parte: &str, vezes: usize| parte.repeat(vezes).into_bytes();
    let sem_indice = |corpo: Vec<u8>| [b"%PDF-1.4\n", &corpo[..]].concat();
    let bomba = apertado(&apertado(&vec![b' '; 300 << 20]));
    let com_kids = |kids: &str| {
        let mut o = uma_pagina(fluxo("", b"q Q"));
        o[1] = kids.as_bytes().to_vec();
        o
    };
    // Cada nó aponta duas vezes para o seguinte: 2^40 páginas.
    let mut dobra = vec![b"<</Type/Catalog/Pages 2 0 R>>".to_vec()];
    dobra.extend((0..40).map(|i| format!("<</Type/Pages/Count 2/Kids[{0} 0 R {0} 0 R]>>", i + 3).into_bytes()));
    dobra.push(b"<</Type/Page/MediaBox[0 0 9 9]>>".to_vec());
    let mut figura = uma_pagina(fluxo("", b"/I Do"));
    figura[2] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>".to_vec();
    figura[4] = fluxo("/Type/XObject/Subtype/Image/Width 1000000/Height 1000000/BitsPerComponent 16/ColorSpace/DeviceCMYK/Filter/FlateDecode", &[0x78, 0x9c, 1, 2, 3]);
    let casos: Vec<(&str, Vec<u8>)> = vec![
        ("colchetes sem fim", sem_indice([&b"1 0 obj\n"[..], &muitos("[", 3_000_000)].concat())),
        ("dicionários sem fim", sem_indice([&b"1 0 obj\n"[..], &muitos("<</A", 1_000_000)].concat())),
        ("começos de objeto", sem_indice(muitos("1 0 obj ", 1_000_000))),
        ("fluxos sem fim", sem_indice(muitos("1 0 obj<</Length 9>>stream\nx ", 200_000))),
        ("textos sem fim", sem_indice(muitos("1 0 obj(", 500_000))),
        ("nomes de hexadecimal sem fim", sem_indice(muitos("1 0 obj<41", 500_000))),
        ("muitos PDFs", muitos("%PDF-1.4\n1 0 obj<</Type/Page>>endobj\n", 100_000)),
        ("muitos índices", sem_indice(muitos("xref\n0 1\n0000000000 65535 f \ntrailer<</Root 1 0 R>>\nstartxref\n9\n%%EOF\n", 60_000))),
        ("bomba no conteúdo", a_mao(&uma_pagina(fluxo("/Filter[/FlateDecode/FlateDecode]", &bomba)))),
        ("bomba no pacote", a_mao(&[b"<</Type/Catalog/Pages 2 0 R>>".to_vec(), fluxo("/Type/ObjStm/N 1000000000/First 9/Filter[/FlateDecode/FlateDecode]", &bomba)])),
        ("lista dentro dela mesma", a_mao(&com_kids("<</Type/Pages/Parent 2 0 R/Count 999999999/Kids[2 0 R 3 0 R 2 0 R]>>"))),
        ("conta de páginas enorme", a_mao(&com_kids("<</Type/Pages/Count 2147483647/Kids[3 0 R 77 0 R]>>"))),
        ("páginas em dobro", a_mao(&dobra)),
        ("tamanho que aponta para si", a_mao(&uma_pagina(b"<</Length 4 0 R>>stream\nq Q\nendstream".to_vec()))),
        ("figura enorme", a_mao(&figura)),
    ];
    for (nome, bytes) in casos {
        let agora = Instant::now();
        let r = consertar(&bytes, "", None);
        let levou = agora.elapsed();
        assert!(levou < Duration::from_secs(60), "{nome}: {levou:?}");
        if let Ok((Conserto::Consertado(c), _)) = r {
            assert!(c.paginas <= 50_000, "{nome}: {} páginas", c.paginas);
        }
    }
}

/// Estragos sorteados: nenhum derruba, e quase nenhum passa sem se dizer. A conta inteira está em `medida.rs`.
#[test]
fn o_que_se_sorteia_nao_derruba_nem_se_cala() {
    let (mut paginas, mut caladas) = (0, Vec::new());
    for (nome, sao, senha) in provas().into_iter().filter(|(nome, b, _)| b.len() < 12_000 && !JA_ESTRAGADOS.iter().any(|r| nome.contains(r))) {
        let textos = textos(&sao, senha);
        for semente in 1..=12 {
            let e = sorteado(&sao, semente);
            let p = provar((&sao, &textos), &e.bytes, senha);
            paginas += textos.len();
            caladas.extend((!p.caladas.is_empty()).then(|| format!("{nome}, semente {semente}, {}: {:?} {}", e.nome, p.caladas, p.motivo)));
        }
    }
    assert!(caladas.len() * 200 <= paginas, "{paginas} páginas, e {}", caladas.join("\n"));
}

pub fn trocado(b: &[u8], de: &[u8], por: &[u8]) -> Vec<u8> {
    let i = memchr::memmem::find(b, de).unwrap();
    [&b[..i], por, &b[i + de.len()..]].concat()
}

/// O arquivo continua bem escrito e o índice, certo: só um nome, ou um número, não é mais o que era.
#[test]
fn um_nome_que_mudou_se_nota() {
    let mut o = uma_pagina(fluxo("", com_texto(3).as_bytes()));
    o[4] = b"<</Type/Font/Subtype/Type0/BaseFont/A/Encoding/Identity-H/DescendantFonts[6 0 R]>>".to_vec();
    o.push(b"<</Type/Font/Subtype/CIDFontType2/BaseFont/A/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/W[3[500] 10 20 600]>>".to_vec());
    let composta = a_mao(&o);
    let simples = a_mao(&uma_pagina(fluxo("", com_texto(3).as_bytes())));
    // Com uma letra trocada, só cabe um nome ali, e ele volta. Com mais, a página é das que faltam conferir.
    for (sao, de, por, faltas) in [
        (&simples, &b"/Helvetica"[..], &b"/Helvetic!"[..], 0),
        (&simples, b"/Helvetica", b"/He\xff\xff\xff\xffica", 1),
        (&simples, b"/BaseFont", b"/BaseFonu", 0),
        (&simples, b"/MediaBox", b"/MediaBo|", 0),
        (&simples, b"/Contents", b"/Cont\xff\xff\xff\xff", 1),
        (&simples, b"/F1 5 0 R", b"/F9 5 0 R", 0),
        (&simples, b"/Helvetica", b"/Helvet)ca", 1),
        (&simples, b"[0 0 612 792]", b"[0 0 6126127 ]", 1),
        (&simples, b"/Type/Font/Subtype", b"/Type/F>>t/Subtype", 1),
        (&simples, b"/Resources", b"/Resourcfs", 0),
        (&composta, b"/DescendantFonts", b"/DescendantFontt", 0),
        (&composta, b"/Subtype/CIDF", b"/Subtyqe/CIDF", 0),
    ] {
        assert!(matches!(deu(sao), Conserto::EmOrdem { paginas: 1 }));
        let (c, pdf) = feito(&trocado(sao, de, por), "");
        assert_eq!((c.paginas, c.faltas.len()), (1, faltas), "{}", String::from_utf8_lossy(por));
        let motor = motor().unwrap();
        let (sao, novo) = (motor.abrir(sao, None).unwrap(), motor.abrir(&pdf, None).unwrap());
        assert!(faltas > 0 || crate::conferir::diferenca(&sao, &novo, 0, true).unwrap().is_some_and(|d| d.media == 0.0), "{}", String::from_utf8_lossy(por));
    }
    // Sozinho, um número a menos nas larguras não prova nada; num arquivo que já mostrou um defeito, sim.
    let sem_indice = |b: &[u8]| trocado(b, b"startxref\n", b"startxref\n9");
    let sem_numero = trocado(&composta, b"10 20 600", b"10    600");
    assert_eq!([&composta, &sem_numero].map(|b| feito(&sem_indice(b), "").0.faltas.len()), [0, 1]);
}

/// Nomes que se parecem com os certos, ou que são de quem fez o PDF.
#[test]
fn os_nomes_de_quem_fez_o_pdf_nao_sao_defeito() {
    let mut o = uma_pagina(fluxo("", com_texto(3).as_bytes()));
    o[0] = b"<</Type/Catalog/Pages 2 0 R/Dests 6 0 R>>".to_vec();
    o[2] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Annots[7 0 R 9 0 R]/Resources<</ProcSets[/PDF]/Font<</F1 5 0 R>>>>>>".to_vec();
    o[4] = b"<</Type/Font/Subtype/TrueType/BaseFont/Helvetica-Black/FontDescriptor 10 0 R>>".to_vec();
    o.push(b"<</Hist#F3ria[3 0 R/Fit]/Contentt[3 0 R/Fit]/P\xe1gina[3 0 R/Fit]>>".to_vec());
    o.push(b"<</Type/Annot/Subtype/Widget/FT/Btn/T(a)/Rect[9 9 20 20]/AS/N#E3o/AP<</N 8 0 R>>>>".to_vec());
    o.push(b"<</N#E3o null/Sim null>>".to_vec());
    o.push(b"<</Type/Annot/Subtype/Popup>>".to_vec());
    o.push(b"<</Type/FontDescriptor/FontName/Helvetica-Black/Flags 32/XHeight 500/Leading 0>>".to_vec());
    assert!(matches!(deu(&a_mao(&o)), Conserto::EmOrdem { paginas: 1 }));
}

#[test]
fn a_lista_das_paginas_que_aponta_para_outra_coisa() {
    let sao = a_mao(&uma_pagina(fluxo("", com_texto(3).as_bytes())));
    // A lista perdeu o nome; ou aponta para a letra, que perdeu o tipo.
    let sem_tipo = trocado(&sao, b"/Type/Font/Subtype", b"          /Subtype");
    for estragado in [trocado(&sao, b"/Kids[", b"/K\x1cds["), trocado(&sem_tipo, b"/Kids[3", b"/Kids[5")] {
        let (c, novo) = feito(&estragado, "");
        assert_eq!((c.paginas, textos(&novo, "")), (1, textos(&sao, "")), "{c:?}");
    }
}

/// O começo do objeto se perdeu. Num PDF que mudou depois de pronto, podia ser a versão nova de uma página.
#[test]
fn o_objeto_que_perdeu_o_comeco_se_nota() {
    let sao = a_mao(&uma_pagina(fluxo("", com_texto(3).as_bytes())));
    let fim = memchr::memmem::rfind(&sao, b"xref\n").unwrap() - 5;
    let onde = memchr::memmem::rfind(&sao[..fim], b"xref\n").unwrap();
    let mudanca = |cabeca: &str| [&sao[..], cabeca.as_bytes(), b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>\nendobj\n", format!("xref\n3 1\n{:010} 00000 n \ntrailer\n<</Size 6/Root 1 0 R/Prev {onde}>>\nstartxref\n{}\n%%EOF\n", sao.len(), sao.len() + 65).as_bytes()].concat();
    assert_eq!(deu(&mudanca("3 0 obj\n")), Conserto::EmOrdem { paginas: 1 });
    assert!(feito(&mudanca("3 0 xyz\n"), "").0.ultima_mudanca);
}

/// O índice novo é um conteúdo apertado, e a conta dele diz se mudou.
#[test]
fn o_indice_apertado_com_defeito_nao_esta_em_ordem() {
    let sao = prova("moderno");
    let mut torto = sao.clone();
    let i = memchr::memmem::rfind(&sao, b"\nendstream").unwrap();
    torto[i - 1] ^= 1;
    let (c, novo) = feito(&torto, "");
    assert_eq!((c.faltas.len(), textos(&novo, "")), (0, textos(&sao, "")));
}

/// Uma linha do índice que não se lê: ali está uma página, e quem confia nele não a vê.
#[test]
fn o_indice_com_uma_linha_torta_nao_esta_em_ordem() {
    let sao = a_mao(&uma_pagina(fluxo("", com_texto(3).as_bytes())));
    let i = memchr::memmem::find(&sao, b" 00000 n").unwrap();
    let mut torto = sao.clone();
    torto[i + 40 - 2..i + 40 + 2].copy_from_slice(b"*]y\xe1");
    // Ou que aponta para outro lugar.
    let mut errado = sao.clone();
    errado[i + 40 - 2] = if sao[i + 40 - 2] == b'9' { b'1' } else { b'9' };
    for estragado in [torto, errado] {
        let (c, novo) = feito(&estragado, "");
        assert_eq!((c.faltas.len(), textos(&novo, "")), (0, textos(&sao, "")));
    }
}

/// Um arquivo com um defeito em qualquer lugar não derruba ninguém.
#[test]
fn um_defeito_em_qualquer_lugar() {
    for nome in ["respostas", "cifra-aes-128-moderno"] {
        let sao = prova(nome);
        for onde in (0..sao.len()).step_by(sao.len() / 60) {
            let _ = consertar(&com_zeros(&sao, onde, 9), "vaso", None);
            let mut trocado = sao.clone();
            trocado[onde] ^= 0x55;
            let _ = consertar(&trocado, "vaso", None);
            let _ = consertar(&sao[..onde], "vaso", None);
        }
    }
}
