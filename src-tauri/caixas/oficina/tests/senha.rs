//! Pôr e tirar a senha: o que entra sai igual, só abre com a senha certa, e ela não aparece em lugar nenhum.

use leitor_oficina::pedidos::ler;
use leitor_oficina::senha::{colocar, tirar};
use leitor_oficina::{Falha, Motivo};
use std::path::Path;

fn pdf(nome: &str) -> Vec<u8> {
    let aqui = Path::new(env!("CARGO_MANIFEST_DIR"));
    let dos_dois = [aqui.join("tests/pdfs"), aqui.join("../../../testes/pdfs")];
    dos_dois.iter().find_map(|p| std::fs::read(p.join(nome)).ok()).unwrap_or_else(|| panic!("falta {nome}"))
}

fn motivo<T>(r: Result<T, Falha>) -> Motivo {
    r.err().expect("devia falhar").motivo
}

/// Guarda para se poder abrir em outros leitores.
fn guardar(nome: &str, bytes: &[u8]) {
    std::fs::write(Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome), bytes).unwrap();
}

#[test]
fn cada_montagem_ganha_e_perde_a_senha_sem_mudar() {
    for (nome, senha) in [
        ("moderno.pdf", ""),
        ("para-a-web.pdf", ""),
        ("lixo-antes.pdf", ""),
        ("como-o-word.pdf", ""),
        ("listas.pdf", ""),
        ("ficha-preenchida.pdf", ""),
        ("pagina-repetida.pdf", ""),
        ("cifra-40.pdf", "vaso"),
        ("cifra-128.pdf", "vaso"),
        ("cifra-aes-128.pdf", "vaso"),
        ("cifra-aes-128-moderno.pdf", "vaso"),
        ("cifra-aes-256-moderno.pdf", "vaso"),
        ("cifra-aes-256-moderno.pdf", "dono"),
        ("horta.pdf", ""),
        ("cores.pdf", ""),
        ("escaneado.pdf", ""),
        ("senha.pdf", "vaso"),
    ] {
        println!("{nome}");
        let antes = pdf(nome);
        let anotacoes = ler(&antes, senha).unwrap().anotacoes;
        let nova = "Pé de maçã 7";
        let com = colocar(&antes, senha, nova).unwrap();
        assert_eq!(motivo(ler(&com, "")), Motivo::PedeSenha);
        for errada in ["Pe de maca 7", "pé de maçã 7", "Pé de maçã", senha].iter().filter(|e| !e.is_empty()) {
            assert_eq!(motivo(ler(&com, errada)), Motivo::SenhaErrada);
        }
        assert_eq!(ler(&com, nova).unwrap().anotacoes, anotacoes);
        assert_eq!(motivo(tirar(&com, "errada")), Motivo::SenhaErrada);
        // `colocar` e `tirar` já compararam o desenho das páginas.
        let sem = tirar(&com, nova).unwrap();
        assert_eq!(ler(&sem, "").unwrap().anotacoes, anotacoes);
        assert_eq!(motivo(tirar(&sem, "")), Motivo::SemSenha);
        guardar(&format!("com-{nome}"), &com);
        guardar(&format!("sem-{nome}"), &sem);
    }
}

#[test]
fn a_cifra_e_a_de_256_bits() {
    let com = String::from_utf8_lossy(&colocar(&pdf("horta.pdf"), "", "vaso").unwrap()).into_owned();
    for parte in ["/V 5", "/R 6", "/CFM/AESV3", "/Length 256"] {
        assert!(com.contains(parte), "falta {parte}");
    }
}

#[test]
fn aceita_ate_127_letras_e_recusa_o_que_nem_todo_leitor_entende() {
    let horta = pdf("horta.pdf");
    let comprida = "a".repeat(127);
    let com = colocar(&horta, "", &comprida).unwrap();
    assert!(ler(&com, &comprida).is_ok());
    assert_eq!(motivo(ler(&com, &"a".repeat(126))), Motivo::SenhaErrada);
    guardar("com-127.pdf", &com);
    // "ç" ocupa dois lugares; "º" vira "o" em uns leitores e em outros não; o que está junto e separado também difere.
    for nao in [String::new(), "a".repeat(128), "ç".repeat(64), "casa nº 5".into(), "m²".into(), "e\u{301}".into(), "flor 🌻".into(), "a\u{7}b".into()] {
        assert_eq!(motivo(colocar(&horta, "", &nao)), Motivo::SenhaNaoServe, "{nao:?}");
    }
}

#[test]
fn o_que_o_autor_proibiu() {
    for (nome, senha) in [("nao-deixa-imprimir.pdf", ""), ("so-o-dono-anota.pdf", "vaso"), ("nao-aceita-mudancas.pdf", "")] {
        println!("{nome}");
        let antes = pdf(nome);
        // Pôr uma senha não desfaz a proibição: abrir a cópia e tirar a senha dela, sim.
        let com = colocar(&antes, senha, "nova").unwrap();
        assert_eq!(ler(&com, "nova").unwrap().recusa, ler(&antes, senha).unwrap().recusa);
        for travado in [tirar(&antes, senha), tirar(&com, "nova")] {
            let livre = travado.unwrap();
            assert!(!String::from_utf8_lossy(&livre).contains("/Encrypt"));
            assert_eq!(ler(&livre, "").unwrap().recusa, None);
        }
    }
}

#[test]
fn nao_desfaz_uma_assinatura() {
    for nome in ["assinado.pdf", "certificado-3.pdf"] {
        assert_eq!(motivo(colocar(&pdf(nome), "", "nova")), Motivo::Assinado);
    }
}

#[test]
fn nenhum_erro_diz_a_senha() {
    let (segredo, outra) = ("girassol-secreto", "margarida-secreta");
    let estragado = b"%PDF-1.7 estragado".to_vec();
    let com = colocar(&pdf("horta.pdf"), "", segredo).unwrap();
    assert!(!com.windows(segredo.len()).any(|j| j == segredo.as_bytes()));
    let comprida = format!("{segredo}{}", "x".repeat(200));
    let falhas = [
        colocar(&com, outra, segredo),
        colocar(&estragado, outra, segredo),
        colocar(&pdf("assinado.pdf"), outra, segredo),
        colocar(&pdf("horta.pdf"), outra, &comprida),
        colocar(&pdf("horta.pdf"), outra, &format!("{segredo}\u{7}")),
        tirar(&com, outra),
        tirar(&estragado, segredo),
    ];
    for f in falhas {
        let f = f.unwrap_err();
        let dito = format!("{f} {f:?} {}", serde_json::to_string(&f).unwrap());
        assert!(!dito.contains(segredo) && !dito.contains(outra), "{dito}");
    }
}
