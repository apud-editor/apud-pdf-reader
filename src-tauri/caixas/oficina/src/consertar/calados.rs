//! O que já passou calado: arquivos simples em que o conserto dizia ter recuperado tudo, ou que estava em ordem, e não era
//! verdade. E os que enchiam a memória.

use super::testes::{a_mao, apertado, deu, feito, fluxo, prova, textos, trocado};
use super::Conserto;
use crate::falha::Motivo;
use std::io::Write;

/// Um PDF de `n` páginas, cada uma com o seu texto apertado, um sumário, um campo de formulário e um anexo.
fn livro(n: usize) -> Vec<Vec<u8>> {
    let filhas: String = (0..n).map(|i| format!("{} 0 R ", 20 + i * 2)).collect();
    let mut o: Vec<Vec<u8>> = [
        "<</Type/Catalog/Pages 2 0 R/Outlines 4 0 R/AcroForm 6 0 R/Names<</EmbeddedFiles 9 0 R>>>>".to_string(),
        format!("<</Type/Pages/Count {n}/Kids[{filhas}]>>"),
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>".into(),
        "<</Type/Outlines/First 5 0 R/Last 5 0 R/Count 1>>".into(),
        "<</Title(A horta)/Parent 4 0 R/Dest[20 0 R/Fit]>>".into(),
        "<</Fields[7 0 R]/DA(/F1 9 Tf)/DR<</Font<</F1 3 0 R>>>>>>".into(),
        "<</FT/Tx/T(dono)/V(Rosa Pereira)/Kids[8 0 R]>>".into(),
        "<</Type/Annot/Subtype/Widget/Parent 7 0 R/Rect[50 50 200 70]/P 20 0 R/AP<</N 12 0 R>>>>".into(),
        "<</Names[(lista.txt)10 0 R]>>".into(),
        "<</Type/Filespec/F(lista.txt)/EF<</F 11 0 R>>>>".into(),
    ]
    .map(String::into_bytes)
    .to_vec();
    o.push(fluxo("/Type/EmbeddedFile/Filter/FlateDecode", &apertado(&b"couve, salsa e cebolinha. ".repeat(20))));
    o.push(fluxo("/Type/XObject/Subtype/Form/BBox[0 0 150 20]/Resources<</Font<</F1 3 0 R>>>>/Filter/FlateDecode", &apertado(b"/Tx BMC BT /F1 9 Tf 2 5 Td (Rosa Pereira) Tj ET EMC")));
    o.resize(19, b"null".to_vec());
    for i in 0..n {
        let annots = if i == 0 { "/Annots[8 0 R]" } else { "" };
        o.push(format!("<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 {}]/Resources<</Font<</F1 3 0 R>>>>/Contents {} 0 R{annots}>>", 500 + i, 21 + i * 2).into_bytes());
        let texto: String = (0..30).map(|l| format!("BT /F1 10 Tf 30 {} Td (pagina {i}, linha {l}: {} mudas de alface) Tj ET\n", 480 - l * 14, (i * 31 + l * 17) % 97)).collect();
        o.push(fluxo("/Filter/FlateDecode", &apertado(texto.as_bytes())));
    }
    o
}

/// O mesmo, do jeito dos PDFs de hoje: o que não é fluxo vai num pacote, e o índice também é um conteúdo apertado.
fn moderno(objetos: &[Vec<u8>]) -> Vec<u8> {
    let e_fluxo = |o: &[u8]| memchr::memmem::find(o, b"stream\n").is_some();
    let mut b = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n".to_vec();
    let pacote = objetos.len() + 1;
    let mut linhas = vec![[0u8, 0, 0, 0, 0, 255]; pacote + 2];
    let mut linha = |n: usize, tipo: u8, campo: usize, i: usize| linhas[n] = [tipo, (campo >> 16) as u8, (campo >> 8) as u8, campo as u8, (i >> 8) as u8, i as u8];
    let (mut cabeca, mut corpo, mut quantos) = (String::new(), Vec::new(), 0);
    for (i, o) in objetos.iter().enumerate() {
        if e_fluxo(o) {
            linha(i + 1, 1, b.len(), 0);
            b.extend([format!("{} 0 obj\n", i + 1).as_bytes(), o, b"\nendobj\n"].concat());
        } else {
            linha(i + 1, 2, pacote, quantos);
            cabeca += &format!("{} {} ", i + 1, corpo.len());
            corpo.extend([o, &b"\n"[..]].concat());
            quantos += 1;
        }
    }
    linha(pacote, 1, b.len(), 0);
    let dentro = apertado(&[cabeca.as_bytes(), &corpo].concat());
    b.extend([format!("{pacote} 0 obj\n").as_bytes(), &fluxo(&format!("/Type/ObjStm/N {quantos}/First {}/Filter/FlateDecode", cabeca.len()), &dentro), b"\nendobj\n"].concat());
    let indice = b.len();
    linha(pacote + 1, 1, indice, 0);
    b.extend([format!("{} 0 obj\n", pacote + 1).as_bytes(), &fluxo(&format!("/Type/XRef/Size {}/W[1 3 2]/Root 1 0 R/Filter/FlateDecode", pacote + 2), &apertado(&linhas.concat())), format!("\nendobj\nstartxref\n{indice}\n%%EOF\n").as_bytes()].concat());
    b
}

/// O PDF com uma mudança no fim, escrita como manda o formato.
fn com_mudanca(sao: &[u8], objetos: &[(u32, &str)], apagados: &[u32]) -> Vec<u8> {
    let onde = memchr::memmem::rfind(sao, b"startxref\n").unwrap() + 10;
    let antes: String = sao[onde..].iter().take_while(|c| c.is_ascii_digit()).map(|c| *c as char).collect();
    let mut b = sao.to_vec();
    let mut linhas = String::new();
    for (n, o) in objetos {
        linhas += &format!("{n} 1\n{:010} 00000 n \n", b.len());
        b.extend(format!("{n} 0 obj\n{o}\nendobj\n").bytes());
    }
    apagados.iter().for_each(|n| linhas += &format!("{n} 1\n0000000000 00001 f \n"));
    let indice = b.len();
    b.extend(format!("xref\n{linhas}trailer\n<</Size 99/Root 1 0 R/Prev {antes}>>\nstartxref\n{indice}\n%%EOF\n").bytes());
    b
}

fn em_ordem(b: &[u8], paginas: u32) {
    assert_eq!(deu(b), Conserto::EmOrdem { paginas });
}

#[test]
fn os_daqui_estao_em_ordem() {
    let o = livro(4);
    em_ordem(&a_mao(&o), 4);
    em_ordem(&moderno(&o), 4);
    assert_eq!(textos(&moderno(&o), ""), textos(&a_mao(&o), ""));
}

/// Um download que parou, e outro PDF logo depois: o que se perdeu do primeiro tem de se dizer.
#[test]
fn o_cortado_seguido_de_um_inteiro_nao_some() {
    let inteiro = prova("giradas");
    let dele = textos(&inteiro, "").len() as u32;
    for (nome, primeiro) in [("horta", prova("horta")), ("a mão", a_mao(&livro(8))), ("moderno", moderno(&livro(8)))] {
        for vinte_avos in 1..20 {
            let cortado = &primeiro[..primeiro.len() * vinte_avos / 20];
            let sozinho = match deu(cortado) {
                Conserto::Consertado(c) => c.paginas,
                _ => 0,
            };
            let (c, novo) = feito(&[cortado, &inteiro].concat(), "");
            assert_eq!((c.colados + c.perdidos, c.paginas), (2, sozinho + dele), "{nome}, {vinte_avos}: {c:?}");
            assert!(textos(&novo, "").ends_with(&textos(&inteiro, "")), "{nome}, {vinte_avos}");
        }
    }
}

#[test]
fn de_dois_colados_o_que_tem_senha_nao_some() {
    let (trancado, aberto) = (prova("senha"), prova("giradas"));
    for (a, b) in [(&trancado, &aberto), (&aberto, &trancado)] {
        let colado = [&a[..], b].concat();
        for senha in ["", "vazo"] {
            let (c, novo) = feito(&colado, senha);
            assert_eq!((c.colados, c.trancados, textos(&novo, "")), (1, 1, textos(&aberto, "")));
        }
        let (c, novo) = feito(&colado, "vaso");
        assert_eq!((c.colados, c.perdidos), (2, 0));
        assert_eq!(textos(&novo, "vaso"), [textos(a, "vaso"), textos(b, "vaso")].concat());
        // O que estava trancado continua trancado.
        assert_eq!(crate::pdfium::motor().unwrap().abrir(&novo, None).err().unwrap().motivo, Motivo::PedeSenha);
    }
}

/// Um byte a menos tira do lugar tudo o que vem depois: quem confia no índice não acha mais nada.
#[test]
fn o_indice_fora_do_lugar_nao_esta_em_ordem() {
    for (nome, sao) in [("a mão", a_mao(&livro(4))), ("moderno", moderno(&livro(4))), ("prova", prova("moderno"))] {
        let sem_um = [&sao[..5], &sao[6..]].concat();
        let com_tres = [&sao[..8], b"   ", &sao[8..]].concat();
        let i = memchr::memmem::find(&sao, b"/Length ").unwrap() + 8;
        let mut menor = sao.clone();
        menor[i] = if sao[i] == b'1' { b'0' } else { b'1' };
        for (jeito, b) in [("sem um", sem_um), ("com três", com_tres), ("Length menor", menor)] {
            assert!(matches!(deu(&b), Conserto::Consertado(_)), "{nome}, {jeito}");
            let (c, novo) = feito(&b, "");
            assert_eq!((c.faltas.len(), textos(&novo, "")), (0, textos(&sao, "")), "{nome}, {jeito}: {c:?}");
        }
    }
}

/// A página que a pessoa apagou continua no arquivo. Se a lista nova se perde, a velha a traz de volta.
#[test]
fn a_pagina_apagada_que_volta_se_diz() {
    let sao = a_mao(&livro(4));
    let lista = "<</Type/Pages/Count 3/Kids[20 0 R 24 0 R 26 0 R]>>";
    let mudado = com_mudanca(&sao, &[(2, lista)], &[]);
    em_ordem(&mudado, 3);
    let onde = memchr::memmem::rfind(&mudado, b"/Count 3").unwrap();
    for (nome, estragado) in [
        ("lista em zeros", super::estragador::com_zeros(&mudado, onde - 14, 40)),
        ("lista sem o começo", super::estragador::com_zeros(&mudado, onde - 30, 12)),
        ("lista pela metade", super::estragador::com_zeros(&mudado, onde + 14, 12)),
        ("sem a lista nova", trocado(&mudado, lista.as_bytes(), "]".repeat(lista.len()).as_bytes())),
        ("cortado", mudado[..onde].to_vec()),
    ] {
        let (c, _) = feito(&estragado, "");
        assert!(c.paginas == 3 || c.lista_antiga || c.ultima_mudanca, "{nome}: {c:?}");
    }
    // O índice novo diz que ela não existe mais: aí não há dúvida.
    let apagada = com_mudanca(&sao, &[(2, lista)], &[22]);
    let (c, _) = feito(&super::estragador::com_zeros(&apagada, onde + 14, 12), "");
    assert_eq!(c.paginas, 3, "{c:?}");
}

/// Fora das páginas também há o que perder.
#[test]
fn o_formulario_o_anexo_e_os_links_que_se_perdem_se_dizem() {
    let sao = a_mao(&livro(4));
    let sem = |n: u32| {
        let de = memchr::memmem::find(&sao, format!("\n{n} 0 obj\n").as_bytes()).unwrap() + format!("\n{n} 0 obj\n").len();
        let ate = de + memchr::memmem::find(&sao[de..], b"\nendobj").unwrap();
        let mut b = sao.clone();
        b[de..ate].fill(b']');
        feito(&b, "").0
    };
    assert!(sem(4).sumario && sem(5).sumario);
    for n in [6, 7] {
        assert!(sem(n).formulario, "{n}: {:?}", sem(n));
    }
    for n in [9, 10, 11] {
        assert!(sem(n).anexos, "{n}: {:?}", sem(n));
    }
    // O conteúdo do anexo, com um defeito.
    let onde = memchr::memmem::find(&sao, b"/EmbeddedFile/").unwrap() + 80;
    assert!(feito(&super::estragador::com_zeros(&sao, onde, 9), "").0.anexos);
}

/// Uma letra trocada no nome de um campo: o arquivo continua bem escrito, e sem o campo.
#[test]
fn o_nome_trocado_fora_da_pagina_tambem_se_nota() {
    let sao = a_mao(&livro(4));
    let mut com_link = livro(4);
    com_link[7] = b"<</Type/Annot/Subtype/Link/Rect[50 50 200 70]/Dest[24 0 R/Fit]>>".to_vec();
    com_link[6] = b"<</FT/Tx/T(dono)/V(Rosa Pereira)>>".to_vec();
    let com_link = a_mao(&com_link);
    em_ordem(&com_link, 4);
    for (sao, de, por) in [
        (&sao, "/AcroForm", "/AcroFprm"),
        (&sao, "/EmbeddedFiles", "/EmbeddedFilfs"),
        (&sao, "/Outlines 4", "/Outlinfs 4"),
        (&sao, "/Names<<", "/Namfs<<"),
        (&sao, "/AP<<", "/AQ<<"),
        (&sao, "/Fields", "/Fielts"),
        (&com_link, "/Dest", "/Desu"),
    ] {
        assert!(matches!(deu(&trocado(sao, de.as_bytes(), por.as_bytes())), Conserto::Consertado(_)), "{por}");
    }
}

/// Uma quebra de linha que entrou no meio de um nome.
#[test]
fn a_foto_com_o_nome_partido_volta() {
    let mut o = livro(1);
    o[19] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 500]/Resources<</XObject<</I 22 0 R>>>>/Contents 21 0 R>>".to_vec();
    o[20] = fluxo("", b"q 90 0 0 90 50 50 cm /I Do Q");
    o.push(fluxo("/Type /XObject /Subtype /Image /Width 8 /Height 8 /BitsPerComponent 8 /ColorSpace /DeviceGray", &[90; 64]));
    let sao = a_mao(&o);
    em_ordem(&sao, 1);
    let partido = trocado(&sao, b"/Subtype /Image", b"/Subtype /Ima\nge");
    let (c, novo) = feito(&partido, "");
    let motor = crate::pdfium::motor().unwrap();
    let (velho, novo) = (motor.abrir(&sao, None).unwrap(), motor.abrir(&novo, None).unwrap());
    let igual = crate::conferir::diferenca(&velho, &novo, 0, true).unwrap().is_some_and(|d| d.media < 0.02);
    assert!(igual || c.faltas.iter().any(|f| f.figura), "{c:?}");
}

/// Sem compressão não há conta que confira, mas o desenho que se apagou no meio deixa de fazer sentido.
#[test]
fn o_desenho_sem_compressao_que_se_apagou_se_nota() {
    let com = |desenhos: [&str; 4]| {
        let mut o = livro(4);
        desenhos.iter().enumerate().for_each(|(i, d)| o[20 + i * 2] = fluxo("", d.as_bytes()));
        a_mao(&o)
    };
    let bom = "BT /F1 10 Tf 30 480 Td (couve) Tj ET\nBT /F1 10 Tf 30 460 Td (alface) Tj ET\n";
    em_ordem(&com([bom; 4]), 4);
    let apagado = bom.replacen("Tf 30 480 Td (couve) Tj ET", &" ".repeat(26), 1);
    let (c, novo) = feito(&com([bom, &apagado, bom, bom]), "");
    assert_eq!(c.faltas.iter().map(|f| (f.pagina, f.pedaco)).collect::<Vec<_>>(), [(2, true)]);
    assert!(textos(&novo, "")[1].contains("alface"));
    // Em quase todas, é o jeito do programa que fez o arquivo. E entre "BX" e "EX" ele avisa.
    let estranho = &format!("{bom}5 inventado\n");
    em_ordem(&com([bom, estranho, estranho, estranho]), 4);
    em_ordem(&com([bom, &format!("{bom}BX 5 inventado EX\n"), bom, bom]), 4);
}

/// O arquivo continua bem escrito, mas onde havia uma medida, ou um desenho, há outra coisa.
#[test]
fn a_medida_que_nao_e_de_numeros_se_nota() {
    let mut o = livro(2);
    o[7] = b"<</Type/Annot/Subtype/Highlight/QuadPoints[50 70 200 70 50 50 200 50]/Rect[50 50 200 70]/P 20 0 R/AP<</N 12 0 R>>>>".to_vec();
    o[5] = b"null".to_vec();
    o[6] = b"null".to_vec();
    let sao = trocado(&a_mao(&o), b"/AcroForm 6 0 R", b"               ");
    em_ordem(&sao, 2);
    for (de, por) in [("Points[50 70", "Points[50 /0"), ("Rect[50 50", "Rect[50 (0"), ("/AP<</N 12 0 R>>", "/AP 629         "), ("MediaBox[0 0 400", "MediaBox[0 0 /00")] {
        let (c, _) = feito(&trocado(&sao, de.as_bytes(), por.as_bytes()), "");
        assert!(c.faltas.iter().any(|f| f.pagina == 1), "{por}: {c:?}");
    }
}

/// A conta do fim sumiu, e o tamanho não é o que o arquivo diz: nada prova que o que se abriu é o que havia.
#[test]
fn o_conteudo_sem_a_conta_e_de_outro_tamanho_nao_passa_por_inteiro() {
    let mut o = livro(4);
    let dentro = apertado(b"BT /F1 10 Tf 30 480 Td (couve) Tj ET");
    let sem_a_conta = &dentro[..dentro.len() - 4];
    o[22] = fluxo("/Filter/FlateDecode", sem_a_conta);
    em_ordem(&a_mao(&o), 4);
    o[22] = trocado(&o[22], format!("/Length {}", sem_a_conta.len()).as_bytes(), format!("/Length {}", dentro.len()).as_bytes());
    let (c, _) = feito(&a_mao(&o), "");
    assert_eq!(c.faltas.iter().map(|f| f.pagina).collect::<Vec<_>>(), [2]);
}

/// O escaneado em preto e branco não traz conta que prove o conteúdo, mas um pedaço trocado aparece quando se leem as linhas.
#[test]
fn o_escaneado_com_um_pedaco_trocado_se_nota() {
    let fax = crate::consertar::ccitt::testes::G4;
    let com = |dados: &[u8]| {
        let mut o = livro(1);
        o[19] = b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 500]/Resources<</XObject<</I 22 0 R>>>>/Contents 21 0 R>>".to_vec();
        o[20] = fluxo("", b"q 90 0 0 90 50 50 cm /I Do Q");
        o.push(fluxo("/Type/XObject/Subtype/Image/Width 40/Height 24/BitsPerComponent 1/ColorSpace/DeviceGray/Filter/CCITTFaxDecode/DecodeParms<</K -1/Columns 40>>", dados));
        a_mao(&o)
    };
    em_ordem(&com(fax), 1);
    for i in 0..fax.len() - 12 {
        let mut b = fax.to_vec();
        b[i..i + 5].fill(0xff);
        let (c, _) = feito(&com(&b), "");
        assert!(c.faltas.iter().any(|f| f.figura || f.em_branco), "{i}: {c:?}");
    }
}

/// Um conteúdo apertado de `total` bytes: a mesma linha, até encher.
fn inchado(linha: &[u8], total: usize) -> Vec<u8> {
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
    let bloco = linha.repeat((1 << 20) / linha.len());
    (0..total >> 20).for_each(|_| z.write_all(&bloco).unwrap());
    z.finish().unwrap()
}

/// Um arquivo pequeno que, aberto, é enorme. Cada um vai num processo só dele, para se ver quanta memória pediu.
#[test]
fn o_malfeito_nao_enche_a_memoria() {
    let pasta = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("malfeitos");
    std::fs::create_dir_all(&pasta).unwrap();
    let paginas = |n: usize, desenho: &[u8]| {
        let mut o = vec![b"<</Type/Catalog/Pages 2 0 R>>".to_vec(), format!("<</Type/Pages/Count {n}/Kids[{}]>>", (0..n).map(|i| format!("{} 0 R ", i * 2 + 3)).collect::<String>()).into_bytes()];
        for i in 0..n {
            o.push(format!("<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents {} 0 R>>", i * 2 + 4).into_bytes());
            o.push(fluxo("/Filter/FlateDecode", desenho));
        }
        a_mao(&o)
    };
    let sem_indice = |b: Vec<u8>| b[..memchr::memmem::rfind(&b, b"xref\n0").unwrap()].to_vec();
    // Tudo certo com ele, a não ser o tamanho: o PDFium, para mostrar esta página, pediria mais de 10 GB.
    let comprido = inchado(b"1 1 9 9 re f\n", 500 << 20);
    // Um defeito no meio de cada desenho, e todos guardados ao mesmo tempo.
    let mut furado = inchado(b"0 0 9 9 re f                                                                                    \n", 100 << 20);
    let meio = furado.len() / 2;
    furado[meio] ^= 0x55;
    let mut indices = sem_indice(paginas(1, &apertado(b"0 0 9 9 re f")));
    let indice = inchado(&[1, 0, 0, 0, 16, 0, 0], 64 << 20);
    let mut antes = String::new();
    for i in 0..30 {
        let onde = indices.len();
        indices.extend([format!("{} 0 obj\n", 10 + i).as_bytes(), &fluxo(&format!("/Type/XRef/W[1 4 2]/Root 1 0 R/Size 9000000/Index[0 9]/Filter/FlateDecode{antes}"), &indice), b"\nendobj\n"].concat());
        antes = format!("/Prev {onde}");
    }
    indices.extend(format!("startxref\n{}\n%%EOF\n", &antes[6..]).bytes());
    let mut listas = sem_indice(paginas(1, &apertado(b"0 0 9 9 re f")));
    let lista = [&b"100 0 "[..], b"[", &b"0 ".repeat(900_000), b"]"].concat();
    (0..40).for_each(|i| listas.extend([format!("{} 0 obj\n", 10 + i).as_bytes(), &fluxo("/Type/ObjStm/N 1/First 6/Filter/FlateDecode", &apertado(&lista)), b"\nendobj\n"].concat()));
    for (nome, b, megas, espera) in [
        ("comprido", paginas(1, &comprido), 200, "em-ordem"),
        ("furados", paginas(4, &furado), 320, "consertado"),
        ("indices", indices, 300, "consertado"),
        ("listas", listas, 2000, "consertado"),
    ] {
        let arquivo = pasta.join(format!("{nome}.pdf"));
        assert!(b.len() < 24 << 20, "{nome}: {}", b.len());
        std::fs::write(&arquivo, b).unwrap();
        // Abrir para ler é o mesmo caminho, e não se espera duas vezes pelos demorados.
        for ler in [false, true].into_iter().filter(|ler| !ler || matches!(nome, "comprido" | "indices")) {
            let mut comando = std::process::Command::new(std::env::current_exe().unwrap());
            comando.args(["--exact", "consertar::medida::quanto_um_arquivo_pede", "--ignored", "--nocapture"]).env("ARQUIVO", &arquivo);
            if ler {
                comando.env("LER", "1");
            }
            let disse = String::from_utf8(comando.output().unwrap().stdout).unwrap();
            assert!(disse.contains(if ler { "remontado" } else { espera }), "{nome}: {disse}");
            // Só o Linux conta o quanto já se usou.
            let pico = disse.split("VmHWM:").nth(1).map_or(0, |p| p.chars().take_while(|c| *c != 'k').filter(char::is_ascii_digit).collect::<String>().parse::<usize>().unwrap() / 1024);
            assert!(pico < megas, "{nome} pediu {pico} MB");
        }
    }
    std::fs::remove_dir_all(&pasta).unwrap();
}
