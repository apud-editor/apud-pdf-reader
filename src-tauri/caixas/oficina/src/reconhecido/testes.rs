use super::*;
use crate::Quadro;
use lopdf::Document;
use std::path::Path;

fn pdf(nome: &str) -> Vec<u8> {
    let aqui = Path::new(env!("CARGO_MANIFEST_DIR"));
    let dos_dois = [aqui.join("tests/pdfs"), aqui.join("../../../testes/pdfs")];
    dos_dois.iter().find_map(|p| std::fs::read(p.join(nome)).ok()).unwrap_or_else(|| panic!("falta {nome}"))
}

/// O que a interface leu de escaneado.pdf. O teste dela confere que é isto mesmo que sai.
fn lido() -> Vec<PaginaLida> {
    serde_json::from_str(include_str!("../../../../../testes/contratos/texto-reconhecido.json")).expect("o contrato mudou só de um lado?")
}

fn linha(x: f64, y: f64, angulo: f64, palavras: &[(&str, f64, f64)]) -> LinhaLida {
    LinhaLida { x, y, angulo, tamanho: 12.0, palavras: palavras.iter().map(|&(t, de, mede)| (t.into(), de, mede)).collect() }
}

/// Onde a palavra está, com 3 pontos de folga.
fn quadro(l: &LinhaLida, de: f64, mede: f64) -> Quadro {
    let (sen, cos) = l.angulo.to_radians().sin_cos();
    let canto = |u: f64, v: f64| (l.x + u * cos - v * sen, l.y + u * sen + v * cos);
    let c = [canto(de, -0.2 * l.tamanho), canto(de + mede, -0.2 * l.tamanho), canto(de, 0.9 * l.tamanho), canto(de + mede, 0.9 * l.tamanho)];
    let menor = |v: [f64; 4]| v.into_iter().fold(f64::INFINITY, f64::min) - 3.0;
    let maior = |v: [f64; 4]| v.into_iter().fold(f64::NEG_INFINITY, f64::max) + 3.0;
    Quadro { x1: menor(c.map(|c| c.0)), y1: menor(c.map(|c| c.1)), x2: maior(c.map(|c| c.0)), y2: maior(c.map(|c| c.1)) }
}

const TUDO: Quadro = Quadro { x1: -9999.0, y1: -9999.0, x2: 9999.0, y2: 9999.0 };

/// O texto da página inteira, na ordem em que o PDFium o entrega a quem copia.
fn corrido(bytes: &[u8], senha: &str, indice: usize) -> String {
    let motor = motor().unwrap();
    let pdf = motor.abrir(bytes, Some(senha)).unwrap();
    let pagina = pdf.pagina(indice).unwrap();
    pagina.textos_em(&[&[TUDO]]).remove(0)
}

fn imagens(bytes: &[u8]) -> Vec<Vec<u8>> {
    let doc = Document::load_mem(bytes).unwrap();
    let e_imagem = |s: &&Stream| s.dict.get(b"Subtype").is_ok_and(|n| n.as_name().is_ok_and(|n| n == b"Image"));
    let mut todas: Vec<_> = doc.objects.values().filter_map(|o| o.as_stream().ok()).filter(e_imagem).map(|s| s.content.clone()).collect();
    todas.sort();
    todas
}

#[test]
fn no_escaneado_cada_palavra_se_acha_no_lugar_dela_e_a_imagem_nao_muda_um_ponto() {
    let antes = pdf("escaneado.pdf");
    let lidas = lido();
    // `por_texto` já compara o desenho das páginas.
    let depois = por_texto(&antes, "", &lidas).unwrap();
    assert_eq!(imagens(&antes), imagens(&depois));
    assert!(depois.len() < antes.len() + 7_000, "cresceu {} bytes", depois.len() - antes.len());
    {
        let motor = motor().unwrap();
        let novo = motor.abrir(&depois, None).unwrap();
        for (i, p) in lidas.iter().enumerate() {
            let pagina = novo.pagina(i).unwrap();
            for l in &p.linhas {
                for (texto, de, mede) in &l.palavras {
                    let achado = pagina.textos_em(&[&[quadro(l, *de, *mede)]]).remove(0);
                    assert!(achado.split(' ').any(|t| t == texto), "{texto}: {achado}");
                }
            }
        }
    }
    let texto = corrido(&depois, "", 0);
    assert!(texto.contains("Uma horta em casa começa pela luz, e não pela planta. Antes de comprar mudas, observe a janela"), "{texto}");
}

/// O PDFium só entendia as primeiras 256 letras: o "€" e as aspas curvas saíam da imagem sem se poder copiar nem achar.
#[test]
fn o_que_nao_e_do_teclado_tambem_se_copia() {
    let l = linha(100.0, 150.0, 0.0, &[("“Olá”", 0.0, 30.0), ("€", 40.0, 8.0), ("野菜", 60.0, 20.0), ("ﬁm…", 90.0, 20.0)]);
    let depois = por_texto(&pdf("inteiro.pdf"), "", &[PaginaLida { pagina: 1, linhas: vec![l] }]).unwrap();
    let texto = corrido(&depois, "", 0);
    assert!(["“Olá”", "€", "野菜", "m…"].iter().all(|t| texto.contains(t)), "{texto}");
}

/// A página torta e o texto em pé: as palavras saem inteiras, na ordem, e o fim de uma linha não se mistura com a outra.
#[test]
fn em_qualquer_angulo_o_texto_se_copia_na_ordem() {
    let antes = pdf("inteiro.pdf");
    for angulo in [0.0, 1.5, -1.5, 5.0, -5.0, 12.0, 90.0, 93.0, -90.0, -92.0] {
        let (sen, cos) = f64::to_radians(angulo).sin_cos();
        // Três linhas compridas, uma embaixo da outra.
        let linhas: Vec<_> = (0..3).map(|n| {
            let desce = 16.0 * n as f64;
            linha(200.0 + desce * sen, 150.0 - desce * cos, angulo, &[("maçã,", 0.0, 30.0), (["pão", "chá", "sol"][n], 34.0, 18.0), ("comprido", 200.0, 50.0), ("Ação.", 254.0, 30.0)])
        }).collect();
        let depois = por_texto(&antes, "", &[PaginaLida { pagina: 1, linhas }]).unwrap();
        let texto = corrido(&depois, "", 0);
        let certo = "maçã, pão comprido Ação. maçã, chá comprido Ação. maçã, sol comprido Ação.";
        assert!(texto.split_whitespace().collect::<Vec<_>>().join(" ").contains(certo), "{angulo}: {texto}");
    }
}

#[test]
fn serve_a_qualquer_montagem_e_o_que_ja_havia_continua() {
    for (nome, senha) in [
        ("moderno.pdf", ""),
        ("como-o-word.pdf", ""),
        ("listas.pdf", ""),
        ("lixo-antes.pdf", ""),
        ("pagina-repetida.pdf", ""),
        ("ficha-preenchida.pdf", ""),
        ("cifra-40.pdf", "vaso"),
        ("cifra-aes-256-moderno.pdf", "vaso"),
        ("cores.pdf", ""),
        ("giradas.pdf", ""),
    ] {
        println!("{nome}");
        let antes = pdf(nome);
        let velho = corrido(&antes, senha, 0);
        let nova = |n| PaginaLida { pagina: n, linhas: vec![linha(20.0, 8.0, 0.0, &[("jabuticaba", 0.0, 60.0)])] };
        let duas = motor().unwrap().abrir(&antes, Some(senha)).unwrap().paginas() > 1;
        let depois = por_texto(&antes, senha, &if duas { vec![nova(1), nova(2)] } else { vec![nova(1)] }).unwrap();
        let texto = corrido(&depois, senha, 0);
        assert!(texto.contains("jabuticaba"), "{texto}");
        for palavra in velho.split_whitespace() {
            assert!(texto.contains(palavra), "sumiu {palavra}");
        }
        if !senha.is_empty() {
            assert_eq!(motor().unwrap().abrir(&depois, None).err().unwrap().motivo, Motivo::PedeSenha);
        }
        // Outra vez no mesmo PDF: a letra de antes não atrapalha a de agora.
        let outra = por_texto(&depois, senha, &[PaginaLida { pagina: 1, linhas: vec![linha(20.0, 20.0, 0.0, &[("pitanga", 0.0, 40.0)])] }]).unwrap();
        let texto = corrido(&outra, senha, 0);
        assert!(texto.contains("jabuticaba") && texto.contains("pitanga"), "{texto}");
    }
}

#[test]
fn o_que_nao_da_diz_por_que() {
    let uma = |pagina| [PaginaLida { pagina, linhas: vec![linha(20.0, 20.0, 0.0, &[("um", 0.0, 12.0)])] }];
    assert_eq!(por_texto(&pdf("assinado.pdf"), "", &uma(1)).unwrap_err().motivo, Motivo::Assinado);
    assert_eq!(por_texto(&pdf("horta.pdf"), "", &uma(7)).unwrap_err().motivo, Motivo::PedidoErrado);
    assert_eq!(por_texto(&pdf("horta.pdf"), "", &uma(0)).unwrap_err().motivo, Motivo::PedidoErrado);
}

#[test]
fn numeros_sem_sentido_e_letras_raras_ficam_de_fora() {
    let l = [linha(f64::NAN, 0.0, 0.0, &[("um", 0.0, 9.0)]), linha(0.0, 0.0, 0.0, &[("\u{1f331}", 0.0, 9.0), ("dois", 9.0, 0.0), (" ", 20.0, 5.0)])];
    assert_eq!(escrever(&l, "L"), "");
    assert!(escrever(&[linha(0.0, 0.0, 0.0, &[("a\u{1f331}b", 0.0, 9.0)])], "L").contains("<00610062>"));
}
