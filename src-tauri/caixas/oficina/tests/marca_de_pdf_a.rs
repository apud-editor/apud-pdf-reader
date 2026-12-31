//! Quem mexe num PDF/A não deixa a marca de PDF/A num arquivo que deixou de ser um. O que o juiz de fora diz de cada um
//! destes: ver documentos/estado/8e.md.

use leitor_oficina::pdf_a::conferir::conferir;
use leitor_oficina::pdf_a::marca::dita_no;
use leitor_oficina::pedidos::{anotar, atender, copiar, ler, Pedido};
use leitor_oficina::*;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn prova(nome: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs").join(nome)
}

/// Um PDF de prova convertido aqui, num arquivo.
fn convertido(nome: &str, para: &str) -> PathBuf {
    let oficina = Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into());
    let (_, copia) = oficina.em_pdf_a(&prova(nome), "", &AtomicBool::new(false), |_| {}).unwrap();
    let caminho = Path::new(env!("CARGO_TARGET_TMPDIR")).join(para);
    std::fs::write(&caminho, copia).unwrap();
    caminho
}

fn montagem(caminhos: &[&Path]) -> Montagem {
    let total = |c: &Path| ler(&std::fs::read(c).unwrap(), "").unwrap().paginas;
    Montagem {
        fontes: caminhos.iter().map(|c| Origem { caminho: c.to_path_buf(), senha: String::new(), total: total(c), titulo: None, anexos: true }).collect(),
        paginas: caminhos.iter().enumerate().flat_map(|(fonte, c)| (1..=total(c)).map(move |numero| Pagina { fonte, numero, giro: 0 })).collect(),
        numeros: vec![],
        imagens: vec![],
        desenhos: vec![],
        marca: None,
    }
}

/// O PDF novo, e se a tela diz que ele não é mais PDF/A.
fn montar(m: Montagem) -> (Vec<u8>, bool) {
    atender(Pedido::LargarMontagem, vec![]).unwrap();
    for passo in m.em_passos().unwrap() {
        atender(Pedido::Montar { passo }, vec![]).unwrap();
    }
    let Montagem { numeros, imagens, desenhos, marca, .. } = m;
    let (dito, pdf) = atender(Pedido::AcabarMontagem { numeros, imagens, desenhos, marca }, vec![]).unwrap();
    (pdf, dito.to_string().contains("sem-pdf-a"))
}

/// Com `PARA_O_JUIZ=pasta`, guarda cada um, para o veraPDF olhar também.
fn guardar(nome: &str, pdf: &[u8]) {
    if let Some(pasta) = std::env::var_os("PARA_O_JUIZ") {
        std::fs::write(Path::new(&pasta).join(format!("{nome}.pdf").replace(['/', ' '], "-")), pdf).unwrap();
    }
}

#[track_caller]
fn continua(nome: &str, pdf: &[u8], nivel: &str) {
    guardar(nome, pdf);
    assert_eq!(conferir(pdf), [], "{nome}");
    assert_eq!(dita_no(pdf).as_deref(), Some(nivel), "{nome}");
}

#[track_caller]
fn deixou(nome: &str, pdf: &[u8]) {
    guardar(nome, pdf);
    assert_eq!(dita_no(pdf), None, "{nome}");
    assert!(conferir(pdf).iter().any(|f| f.regra.starts_with("6.6.4")), "{nome}");
}

fn as_bases() -> [(&'static str, PathBuf); 3] {
    [("do libreoffice", prova("pdf-a/do-libreoffice-a2.pdf")), ("horta", convertido("horta.pdf", "marca-horta.pdf")), ("ficha", convertido("ficha.pdf", "marca-ficha.pdf"))]
}

#[test]
fn numerado_assinado_e_com_marca_dagua_continua_sendo() {
    let numero = |pagina| Numero { pagina, texto: format!("{pagina} de 9"), x: 300.0, y: 30.0, tamanho: 11.0, giro: 0 };
    let imagem = || Imagem { cor: [10, 20, 90], largura: 2, altura: 2, alfa: vec![0, 128, 255, 30], cores: None };
    for (base, caminho) in as_bases() {
        let m = montagem(&[&caminho]);
        let assinatura = Desenho { pagina: 1, imagem: 0, x: 100.0, y: 100.0, largura: 90.0, altura: 40.0, giro: 0 };
        let marca = Marca { imagem: imagem(), forca: 0.3, lugares: vec![Lugar { pagina: 1, conta: [200.0, 0.0, 0.0, 200.0, 100.0, 100.0] }] };
        for (jeito, m) in [
            ("so montado", m.clone()),
            ("numerado", Montagem { numeros: vec![numero(1)], ..m.clone() }),
            ("assinado", Montagem { imagens: vec![imagem()], desenhos: vec![assinatura], ..m.clone() }),
            ("com marca", Montagem { marca: Some(marca), ..m.clone() }),
        ] {
            let (pdf, avisou) = montar(m);
            continua(&format!("{base} {jeito}"), &pdf, "2B");
            assert!(!avisou, "{base} {jeito}");
        }
    }
}

#[test]
fn juntado_com_outro_continua_se_nada_se_perde_e_se_nao_a_tela_diz() {
    let a = prova("pdf-a/do-libreoffice-a2.pdf");
    let (pdf, avisou) = montar(montagem(&[&a, &prova("horta.pdf")]));
    continua("juntado com a horta", &pdf, "2B");
    assert!(!avisou);
    // Este traz som, vídeo e anexos, que não cabem num PDF/A e não podem sumir calados.
    let (pdf, avisou) = montar(montagem(&[&a, &prova("pdf-a/som-video-e-anexos.pdf")]));
    deixou("juntado com o do som", &pdf);
    assert!(avisou);
}

#[test]
fn o_que_so_diz_que_e_nao_continua_a_dizer() {
    let (pdf, _) = montar(montagem(&[&prova("pdf-a/so-diz-que-e.pdf")]));
    guardar("so diz montado", &pdf);
    assert_eq!(dita_no(&pdf).is_some(), conferir(&pdf).is_empty());
}

/// O que o Consertar devolve, e se a tela diz que o PDF novo não é PDF/A.
fn consertado(nome: &str, estragado: &[u8]) -> (Vec<u8>, bool) {
    let caminho = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("consertar {nome}.pdf"));
    std::fs::write(&caminho, estragado).unwrap();
    let (dito, pdf) = atender(Pedido::Consertar { caminho, senha: String::new(), vistas: None }, vec![]).unwrap();
    assert_eq!(dito["deu"], "consertado", "{nome}");
    (pdf, dito["semPdfA"].as_bool().unwrap())
}

#[test]
fn consertado_so_diz_que_e_se_ainda_e() {
    for (base, caminho) in as_bases() {
        let sao = std::fs::read(&caminho).unwrap();
        // Sem o índice, tudo volta.
        let fim = memchr::memmem::rfind(&sao, b"startxref").unwrap();
        let (pdf, avisou) = consertado(&format!("{base} sem indice"), &sao[..fim]);
        continua(&format!("{base} sem indice"), &pdf, "2B");
        assert!(!avisou, "{base}");
        // Sem o arquivo de uma letra, a página se lê com outra, que não vai dentro do PDF.
        let letra = memchr::memmem::find(&sao, b"/Length1").unwrap();
        let de = letra + memchr::memmem::find(&sao[letra..], b"stream").unwrap() + 40;
        let mut furado = sao.clone();
        furado[de..de + 600].fill(0);
        let (pdf, avisou) = consertado(&format!("{base} sem a letra"), &furado);
        deixou(&format!("{base} sem a letra"), &pdf);
        assert!(avisou, "{base}");
    }
}

#[test]
fn anotado_e_preenchido_diz_a_verdade() {
    let exemplo = std::fs::read_to_string(prova("../contratos/anotacoes.json")).unwrap();
    let mut todas: Vec<serde_json::Value> = serde_json::from_str(&exemplo).unwrap();
    for a in &mut todas {
        a["deFora"] = false.into();
        if a["pagina"].is_number() {
            a["pagina"] = 1.into();
        }
    }
    let todas: Vec<Anotacao> = serde_json::from_value(todas.into()).unwrap();
    for (base, caminho) in as_bases() {
        let bytes = std::fs::read(&caminho).unwrap();
        let mudancas: Vec<Mudanca> = todas.iter().map(|a| Mudanca::Por { anotacao: a.clone() }).collect();
        for (i, m) in mudancas.iter().enumerate() {
            let pdf = [&bytes[..], &anotar(&bytes, "", std::slice::from_ref(m)).unwrap()].concat();
            continua(&format!("{base} anotado {i}"), &pdf, "2B");
        }
        continua(&format!("{base} copiado com tudo"), &copiar(&bytes, "", &Levar::Todas, &mudancas).unwrap().pdf, "2B");
        continua(&format!("{base} copiado sem anotacoes"), &copiar(&bytes, "", &Levar::Nenhuma, &mudancas).unwrap().pdf, "2B");
        // Sem nada a mudar, a cópia é o mesmo arquivo.
        assert!(copiar(&bytes, "", &Levar::Todas, &[]).unwrap().pdf == bytes);
    }
    // A letra que o formulário usa para o que se escreve nele não vai dentro do arquivo.
    let ficha = std::fs::read(convertido("ficha.pdf", "marca-ficha-2.pdf")).unwrap();
    let campo = ler(&ficha, "").unwrap().formulario.campos.into_iter().find(|c| c.nome.contains("airro")).unwrap();
    let pdf = [&ficha[..], &anotar(&ficha, "", &[Mudanca::Preencher { campo: campo.id, valor: vec!["Centro".into()] }]).unwrap()].concat();
    guardar("ficha preenchida", &pdf);
    assert_eq!(dita_no(&pdf).is_some(), conferir(&pdf).is_empty());
}

#[test]
fn com_senha_deixa_de_ser_e_o_resto_continua() {
    for (base, caminho) in as_bases() {
        let bytes = std::fs::read(&caminho).unwrap();
        let com_senha = atender(Pedido::ColocarSenha { caminho: caminho.clone(), senha: String::new(), nova: "vaso".into() }, vec![]).unwrap().1;
        let aberta = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{base}-com-senha.pdf"));
        std::fs::write(&aberta, com_senha).unwrap();
        let sem_senha = atender(Pedido::TirarSenha { caminho: aberta, senha: "vaso".into() }, vec![]).unwrap().1;
        deixou(&format!("{base} que teve senha"), &sem_senha);
        let lida = serde_json::from_value(serde_json::json!({ "pagina": 1, "linhas": [{ "x": 100.0, "y": 100.0, "angulo": 0.0, "tamanho": 12.0, "palavras": [["horta", 0.0, 40.0]] }] })).unwrap();
        let lido = atender(Pedido::PorTexto { senha: String::new(), paginas: vec![lida] }, bytes).unwrap().1;
        continua(&format!("{base} reconhecido"), &lido, "2B");
    }
}
