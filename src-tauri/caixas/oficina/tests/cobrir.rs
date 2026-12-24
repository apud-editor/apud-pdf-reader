//! Cobrir dados pela oficina, em outro processo, como a tela faz (src/ponte/cobrir.ts). O que se apaga está em
//! src/cobrir/ataque.rs; aqui, a conversa: ler, cobrir, cobrir outra vez, cancelar e a senha.

use leitor_oficina::cobrir::{Coberto, Onde, Trecho};
use leitor_oficina::{Motivo, Oficina};
use serde_json::Value;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

fn oficina() -> Oficina {
    Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into())
}

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs").join(nome)).unwrap()
}

/// O texto de cada página, pelas letras que a tela recebe, uma para cada posição.
fn textos(oficina: &Oficina, paginas: usize) -> Vec<Vec<char>> {
    let segue = AtomicBool::new(false);
    let mut todos = Vec::new();
    while todos.len() < paginas {
        let (ate, bytes) = oficina.letras_para_cobrir(todos.len(), &segue).unwrap();
        let mut resto = &bytes[..];
        let mut numero = |quantos: usize| {
            let (n, r) = resto.split_at(4 * quantos);
            resto = r;
            (!n.is_empty()).then(|| u32::from_le_bytes(n[..4].try_into().unwrap()))
        };
        for _ in todos.len()..ate {
            let quantas = numero(1).unwrap();
            todos.push((0..quantas).map(|_| char::from_u32(numero(5).unwrap() & !(1 << 31)).unwrap()).collect());
        }
        assert!(resto.is_empty());
    }
    todos
}

/// A primeira vez que a palavra aparece na página.
fn palavra(textos: &[Vec<char>], pagina: usize, qual: &str) -> Trecho {
    let qual: Vec<char> = qual.chars().collect();
    let de = textos[pagina].windows(qual.len()).position(|j| j == qual).unwrap();
    Trecho { pagina, onde: Onde::Letras(de, de + qual.len()) }
}

fn lidas(pdf: &[u8], senha: &str) -> Vec<String> {
    let (oficina, segue) = (oficina(), AtomicBool::new(false));
    let paginas = oficina.abrir_para_cobrir(pdf, senha, &segue).unwrap();
    textos(&oficina, paginas).into_iter().map(|t| t.into_iter().collect()).collect()
}

#[test]
fn le_cobre_e_cobre_de_novo_com_outra_escolha() {
    let (oficina, segue, horta) = (oficina(), AtomicBool::new(false), prova("horta.pdf"));
    let paginas = oficina.abrir_para_cobrir(&horta, "", &segue).unwrap();
    assert_eq!(paginas, 6);
    let antes = textos(&oficina, paginas);
    let mut foi = Vec::new();
    let (coberto, primeira) = oficina.cobrir(vec![palavra(&antes, 1, "varanda")], &segue, |f| foi.push(f)).unwrap();
    assert!(foi.is_sorted() && foi.last() == Some(&1.0), "{foi:?}");
    assert_eq!(coberto.imagens, [0; 0]);
    assert!(!lidas(&primeira, "")[1].contains("varanda"));
    // A segunda não lembra da primeira.
    let (_, segunda) = oficina.cobrir(vec![palavra(&antes, 1, "janela")], &segue, |_| {}).unwrap();
    let depois = &lidas(&segunda, "")[1];
    assert!(depois.contains("varanda") && !depois.contains("janela"));
    // Um pedido sem sentido se recusa, e o PDF continua aberto.
    let falha = oficina.cobrir(vec![Trecho { pagina: 99, onde: Onde::Letras(0, 1) }], &segue, |_| {}).unwrap_err();
    assert_eq!(falha.motivo, Motivo::PedidoErrado);
    assert!(oficina.cobrir(vec![palavra(&antes, 2, "vaso")], &segue, |_| {}).is_ok());
}

#[test]
fn a_copia_continua_com_a_senha() {
    let (oficina, segue, pdf) = (oficina(), AtomicBool::new(false), prova("senha.pdf"));
    assert_eq!(oficina.abrir_para_cobrir(&pdf, "errada", &segue).unwrap_err().motivo, Motivo::SenhaErrada);
    let paginas = oficina.abrir_para_cobrir(&pdf, "vaso", &segue).unwrap();
    let antes = textos(&oficina, paginas);
    let quantas = |t: &[String]| t.iter().map(|p| p.matches("vaso").count()).sum::<usize>();
    let inteiro: Vec<String> = antes.iter().map(|t| t.iter().collect()).collect();
    let pagina = inteiro.iter().position(|t| t.contains("vaso")).unwrap();
    let (_, copia) = oficina.cobrir(vec![palavra(&antes, pagina, "vaso")], &segue, |_| {}).unwrap();
    assert_eq!(self::oficina().abrir_para_cobrir(&copia, "", &segue).unwrap_err().motivo, Motivo::PedeSenha);
    assert_eq!(quantas(&lidas(&copia, "vaso")), quantas(&inteiro) - 1);
}

#[test]
fn cancelar_para_no_meio() {
    let (oficina, parar, horta) = (oficina(), AtomicBool::new(false), prova("horta.pdf"));
    let paginas = oficina.abrir_para_cobrir(&horta, "", &parar).unwrap();
    let antes = textos(&oficina, paginas);
    let falha = oficina.cobrir(vec![palavra(&antes, 1, "varanda")], &parar, |_| parar.store(true, Ordering::Relaxed)).unwrap_err();
    assert_eq!(falha.motivo, Motivo::Cancelou);
}

/// Os nomes que a interface usa, lidos também por src/ponte/cobrir.test.ts.
#[test]
fn a_conversa_e_a_combinada() {
    let combinado: Value = serde_json::from_slice(&std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/contratos/cobrir.json")).unwrap()).unwrap();
    let trechos: Vec<Trecho> = serde_json::from_value(combinado["trechos"].clone()).unwrap();
    assert!(matches!(trechos[..], [Trecho { pagina: 0, onde: Onde::Letras(4, 18) }, Trecho { pagina: 2, onde: Onde::Area(q) }] if q.y1 == 640.5));
    let coberto: Coberto = serde_json::from_value(combinado["coberto"].clone()).unwrap();
    assert_eq!(serde_json::to_value(coberto).unwrap(), combinado["coberto"]);
}
