//! Imprimir: a prévia (que é o mesmo desenho do papel), o que o PDF deixa, e o vaivém de um trabalho em passos.
//! Imprimir de verdade só se testa no Windows, em `no_windows`.

use leitor_oficina::pedidos::Jeito;
use leitor_oficina::{Falha, Motivo, Mudanca, NoPapel, Oficina, Papel, Trabalho, Util};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const COM_TUDO: Jeito = Jeito { grifos: true, cor: true };
const SEM_GRIFOS: Jeito = Jeito { grifos: false, cor: true };

fn oficina() -> Oficina {
    Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into())
}

fn prova(nome: &str) -> PathBuf {
    let aqui = Path::new(env!("CARGO_MANIFEST_DIR"));
    let daqui = aqui.join("tests/pdfs").join(nome);
    if daqui.exists() { daqui } else { aqui.join("../../../testes/pdfs").join(nome) }
}

/// A horta com as anotações do exemplo do contrato, gravadas como o leitor grava.
fn anotada(quem_pede: &str) -> PathBuf {
    let pdf = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("anotada {quem_pede}.pdf"));
    fs::write(&pdf, fs::read(prova("horta.pdf")).unwrap()).unwrap();
    let exemplo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/contratos/anotacoes.json");
    let mut todas: Vec<serde_json::Value> = serde_json::from_slice(&fs::read(exemplo).unwrap()).unwrap();
    todas.retain(|a| a["pagina"].as_u64().is_none_or(|p| p <= 6));
    let mudancas = todas.into_iter().map(|a| Mudanca::Por { anotacao: serde_json::from_value(a).unwrap() }).collect();
    let o = oficina();
    let marca = o.ler(&pdf, "").unwrap().marca;
    o.gravar(&pdf, "", &marca, mudancas).unwrap();
    pdf
}

struct Foto {
    largura: usize,
    pontos: Vec<u8>,
}

impl Foto {
    fn de(nome: &str, numero: u32, (largura, altura): (u32, u32), jeito: Jeito) -> Self {
        let pontos = oficina().previa(&prova(nome), "", numero, (largura, altura), jeito).unwrap().expect("a página abre");
        assert_eq!(pontos.len(), (largura * altura * 4) as usize);
        Self { largura: largura as usize, pontos }
    }

    fn em(&self, x: usize, y: usize) -> [u8; 3] {
        let i = (y * self.largura + x) * 4;
        self.pontos[i..i + 3].try_into().unwrap()
    }

    /// Há tinta escura dentro da caixa (esquerda, alto, direita, pé).
    fn tem_letra(&self, [x1, y1, x2, y2]: [usize; 4]) -> bool {
        (y1..y2).any(|y| (x1..x2).any(|x| self.em(x, y).iter().all(|c| *c < 110)))
    }
}

#[test]
fn o_que_a_tela_precisa_saber() {
    let o = oficina();
    let horta = o.para_imprimir(&prova("horta.pdf"), "").unwrap();
    assert!(horta.deixa && horta.paginas.len() == 6);
    assert!((horta.paginas[0].0 - 595.0).abs() < 1.5 && (horta.paginas[0].1 - 842.0).abs() < 1.5, "{:?}", horta.paginas[0]);
    // A girada já vem como a pessoa a vê: deitada.
    let giradas = o.para_imprimir(&prova("giradas.pdf"), "").unwrap().paginas;
    assert!(giradas[1].0 > giradas[1].1 && giradas[2].0 < giradas[2].1, "{giradas:?}");
    // As estragadas contam: o PDFium vê as que estão boas depois dela.
    assert_eq!(o.para_imprimir(&prova("pagina-estragada.pdf"), "").unwrap().paginas.len(), 6);
    assert!(!o.para_imprimir(&prova("nao-deixa-imprimir.pdf"), "").unwrap().deixa);
    assert!(o.para_imprimir(&prova("nao-deixa-imprimir.pdf"), "dono").unwrap().deixa, "o dono pode");
    assert!(o.para_imprimir(&prova("so-imprime-borrado.pdf"), "").unwrap().deixa);
    assert_eq!(o.para_imprimir(&prova("senha.pdf"), "").unwrap_err().motivo, Motivo::PedeSenha);
}

#[test]
fn a_previa_respeita_quem_nao_deixa_e_diz_a_pagina_que_nao_abre() {
    let o = oficina();
    let previa = |nome, numero| o.previa(&prova(nome), "", numero, (100, 140), COM_TUDO);
    assert_eq!(previa("nao-deixa-imprimir.pdf", 1).unwrap_err().motivo, Motivo::NaoDeixaImprimir);
    assert_eq!(previa("pagina-estragada.pdf", 4).unwrap(), None);
    assert!(previa("pagina-estragada.pdf", 5).unwrap().is_some());
    assert_eq!(previa("horta.pdf", 0).unwrap_err().motivo, Motivo::PedidoErrado);
}

#[test]
fn sem_os_grifos_saem_as_marcas_e_ficam_os_campos_preenchidos() {
    let tamanho = (400, 300);
    let [com, sem] = [COM_TUDO, SEM_GRIFOS].map(|j| Foto::de("ficha-preenchida.pdf", 1, tamanho, j));
    // O meio de cada quadrado, com o alto da folha em cima.
    let [vermelho, escondido, azul, verde] = [60, 120, 180, 240].map(|x| (x, 190));
    assert_eq!(com.em(vermelho.0, vermelho.1), [255, 0, 0], "a pessoa vê, então sai no papel");
    assert_eq!(com.em(escondido.0, escondido.1), [255; 3]);
    assert_eq!(com.em(azul.0, azul.1), [0, 0, 255], "a que é só do papel aparece na prévia");
    assert_eq!(com.em(verde.0, verde.1), [255; 3], "o botão da tela não se imprime");
    for (x, y) in [vermelho, escondido, azul, verde] {
        assert_eq!(sem.em(x, y), [255; 3]);
    }
    for (foto, qual) in [(&com, "com"), (&sem, "sem")] {
        assert!(foto.tem_letra([40, 78, 120, 98]), "{qual} grifos: o campo com desenho");
        assert!(foto.tem_letra([40, 128, 120, 148]), "{qual} grifos: o campo que só tem o valor");
        assert!(foto.tem_letra([40, 35, 90, 55]), "{qual} grifos: a página");
    }
}

/// Quando a página usa a lista de letras de todas, o PDFium lhe dá uma nova ao juntar os campos, e a conta das peças muda.
#[test]
fn os_campos_saem_tambem_na_pagina_sem_lista_propria() {
    let foto = Foto::de("inteiro.pdf", 1, (400, 380), COM_TUDO);
    assert!(foto.tem_letra([220, 262, 300, 278]), "o campo");
    assert!(foto.tem_letra([40, 20, 200, 45]), "a página");
}

#[test]
fn o_grifo_de_outro_programa_e_o_preto_e_branco() {
    let amarelo = |f: &Foto| f.pontos.chunks_exact(4).filter(|p| p[0] > 200 && p[1] > 200 && p[2] < 80).count();
    let colorido = |f: &Foto| f.pontos.chunks_exact(4).filter(|p| p[0].abs_diff(p[1]) > 3 || p[1].abs_diff(p[2]) > 3).count();
    let foto = |jeito| Foto::de("anotado-em-outro.pdf", 2, (595, 842), jeito);
    assert!(amarelo(&foto(COM_TUDO)) > 500);
    assert_eq!(colorido(&foto(SEM_GRIFOS)), 0);
    assert_eq!(colorido(&foto(Jeito { grifos: true, cor: false })), 0);
    assert!(colorido(&Foto::de("horta.pdf", 1, (595, 842), COM_TUDO)) > 10_000);
    assert_eq!(colorido(&Foto::de("horta.pdf", 1, (595, 842), Jeito { grifos: true, cor: false })), 0);
}

/// As anotações do leitor também: saem com os grifos ligados, e sem eles a página volta a ser a que era.
#[test]
fn as_nossas_anotacoes_saem_ou_nao() {
    let pdf = anotada("na previa");
    for numero in [1, 2] {
        let foto = |pdf: &Path, jeito| oficina().previa(pdf, "", numero, (595, 842), jeito).unwrap().unwrap();
        let limpa = foto(&prova("horta.pdf"), COM_TUDO);
        assert!(foto(&pdf, SEM_GRIFOS) == limpa, "p. {numero}: sobrou alguma marca");
        let mudou = foto(&pdf, COM_TUDO).chunks_exact(4).zip(limpa.chunks_exact(4)).filter(|(a, b)| a != b).count();
        assert!(numero == 1 || mudou > 300, "p. {numero}: {mudou} pontos");
    }
}

const A4: Papel = Papel { largura: 595.0, altura: 842.0, util: Util { x: 12.0, y: 12.0, largura: 571.0, altura: 818.0 } };

fn trabalho(impressora: &str, arquivo: &Path, lados: &[&[u32]]) -> Trabalho {
    let pagina = |numero: &u32| NoPapel { numero: *numero, x: 12.0, y: 12.0, largura: 571.0, altura: 808.0, giro: 0 };
    Trabalho {
        impressora: impressora.into(),
        nome: "Horta em vasos".into(),
        papel: A4,
        cor: true,
        frente_e_verso: false,
        grifos: true,
        arquivo: Some(arquivo.into()),
        lados: lados.iter().map(|l| l.iter().map(pagina).collect()).collect(),
    }
}

fn papel(nome: &str) -> PathBuf {
    let arquivo = Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome);
    let _ = fs::remove_file(&arquivo);
    arquivo
}

#[test]
fn um_trabalho_vai_lado_por_lado() {
    let arquivo = papel("boa.txt");
    let mut foram = Vec::new();
    oficina().imprimir(&prova("horta.pdf"), "", trabalho("boa", &arquivo, &[&[1, 2], &[3], &[]]), &AtomicBool::new(false), |n| foram.push(n)).unwrap();
    assert_eq!(foram, [1, 2, 3]);
    assert_eq!(fs::read_to_string(&arquivo).unwrap(), "começou\nlado [1, 2]\nlado [3]\nlado []\nacabou\n");
}

#[test]
fn da_para_parar_entre_dois_lados_e_com_a_impressora_presa() {
    let arquivo = papel("parada.txt");
    let parar = AtomicBool::new(false);
    let r = oficina().imprimir(&prova("horta.pdf"), "", trabalho("boa", &arquivo, &[&[1], &[2], &[3]]), &parar, |_| parar.store(true, Ordering::Relaxed));
    assert_eq!(r.unwrap_err().motivo, Motivo::Cancelou);
    assert_eq!(fs::read_to_string(&arquivo).unwrap(), "começou\nlado [1]\nlargou\n");

    let (arquivo, parar, inicio) = (papel("presa.txt"), AtomicBool::new(false), Instant::now());
    let r = oficina().imprimir(&prova("horta.pdf"), "", trabalho("prende", &arquivo, &[&[1], &[2]]), &parar, |_| parar.store(true, Ordering::Relaxed));
    assert_eq!(r.unwrap_err().motivo, Motivo::Cancelou);
    assert!(inicio.elapsed() < Duration::from_secs(10));
}

#[test]
fn se_falha_no_meio_nunca_diz_que_foi() {
    for (impressora, motivo) in [("cai", Motivo::Caiu), ("recusa", Motivo::ImpressoraFalhou)] {
        let arquivo = papel(&format!("{impressora}.txt"));
        let r: Result<_, Falha> = oficina().imprimir(&prova("horta.pdf"), "", trabalho(impressora, &arquivo, &[&[1], &[2], &[3]]), &AtomicBool::new(false), |_| {});
        assert_eq!(r.unwrap_err().motivo, motivo);
        assert_eq!(fs::read_to_string(&arquivo).unwrap(), "começou\nlado [1]\n");
    }
}

/// Imprimir tem a sua própria oficina: a que grava as anotações não espera por ela.
#[test]
fn gravar_nao_espera_a_impressao() {
    let (arquivo, parar) = (papel("longa.txt"), AtomicBool::new(false));
    let (imprime, grava) = (oficina(), oficina());
    std::thread::scope(|s| {
        s.spawn(|| imprime.imprimir(&prova("horta.pdf"), "", trabalho("prende", &arquivo, &[&[1], &[2]]), &parar, |_| {}));
        while !fs::read_to_string(&arquivo).is_ok_and(|t| t.contains("lado")) {
            std::thread::sleep(Duration::from_millis(5));
        }
        let inicio = Instant::now();
        assert_eq!(grava.ler(&prova("horta.pdf"), "").unwrap().lido.paginas, 6);
        assert!(inicio.elapsed() < Duration::from_secs(5));
        parar.store(true, Ordering::Relaxed);
    });
}

/// Imprime de verdade, pela impressora do Windows que grava um PDF, e compara o papel com a prévia.
#[cfg(windows)]
mod no_windows {
    use super::*;
    use std::io::Write;

    const IMPRESSORA: &str = "Microsoft Print to PDF";

    /// Aparece no registro do GitHub mesmo quando o teste passa.
    fn diz(o_que: &str) {
        writeln!(std::io::stderr(), "IMPRESSÃO: {o_que}").unwrap();
    }

    fn espera(arquivo: &Path) -> bool {
        let inicio = Instant::now();
        // Quem escreve é o serviço do Windows, um pouco depois de aceitar o trabalho.
        while inicio.elapsed() < Duration::from_secs(60) {
            if oficina().para_imprimir(arquivo, "").is_ok() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        false
    }

    /// Pontos da imagem por ponto do papel.
    const NITIDEZ: f64 = 2.0;

    struct Esperada {
        largura: usize,
        pontos: Vec<[u8; 3]>,
    }

    impl Esperada {
        /// O lado montado com as prévias, do jeito que a tela faz.
        fn montar(pdf: &Path, papel: &Papel, lado: &[NoPapel], jeito: Jeito) -> Self {
            let em = |v: f64| (v * NITIDEZ).round() as usize;
            let (largura, altura) = (em(papel.largura), em(papel.altura));
            let mut pontos = vec![[255; 3]; largura * altura];
            for p in lado {
                let (l, a) = (em(p.largura), em(p.altura));
                let (de_pe_l, de_pe_a) = if p.giro % 2 == 1 { (a, l) } else { (l, a) };
                let foto = oficina().previa(pdf, "", p.numero, (de_pe_l as u32, de_pe_a as u32), jeito).unwrap().unwrap();
                for y in 0..de_pe_a {
                    for x in 0..de_pe_l {
                        let (px, py) = match p.giro {
                            0 => (x, y),
                            1 => (de_pe_a - 1 - y, x),
                            2 => (de_pe_l - 1 - x, de_pe_a - 1 - y),
                            _ => (y, de_pe_l - 1 - x),
                        };
                        let (px, py, i) = (px + em(p.x), py + em(p.y), (y * de_pe_l + x) * 4);
                        if px < largura && py < altura {
                            pontos[py * largura + px] = foto[i..i + 3].try_into().unwrap();
                        }
                    }
                }
            }
            Self { largura, pontos }
        }

        /// A média de cada quadradinho de 8 × 8: a posição e a cor contam, o jeito de alisar a letra não.
        fn quadradinhos(largura: usize, cor: impl Fn(usize) -> [u8; 3], total: usize) -> Vec<[i32; 3]> {
            let (colunas, linhas) = (largura / 8, total / largura / 8);
            (0..linhas * colunas)
                .map(|q| {
                    let mut soma = [0i32; 3];
                    for y in 0..8 {
                        for x in 0..8 {
                            let c = cor((q / colunas * 8 + y) * largura + q % colunas * 8 + x);
                            (0..3).for_each(|k| soma[k] += i32::from(c[k]));
                        }
                    }
                    soma.map(|s| s / 64)
                })
                .collect()
        }

        fn comparar(&self, impresso: &Path, folha: u32) {
            let altura = self.pontos.len() / self.largura;
            let saiu = oficina().previa(impresso, "", folha, (self.largura as u32, altura as u32), COM_TUDO).unwrap().unwrap();
            let a = Self::quadradinhos(self.largura, |i| self.pontos[i], self.pontos.len());
            let b = Self::quadradinhos(self.largura, |i| saiu[i * 4..i * 4 + 3].try_into().unwrap(), self.pontos.len());
            let longe = a.iter().zip(&b).map(|(a, b)| (0..3).map(|k| (a[k] - b[k]).abs()).max().unwrap()).collect::<Vec<_>>();
            let com_tinta = a.iter().filter(|q| q.iter().any(|c| *c < 250)).count();
            let diferentes = longe.iter().filter(|d| **d > 40).count();
            diz(&format!("folha {folha}: {com_tinta} quadradinhos com tinta, {diferentes} diferentes, o pior por {}", longe.iter().max().unwrap()));
            assert!(com_tinta > 50, "a folha esperada está quase em branco");
            assert!(diferentes * 50 < com_tinta, "a folha {folha} não é a da prévia");
        }
    }

    fn encaixada(numero: u32, (pl, pa): (f64, f64), [x, y, l, a]: [f64; 4], giro: u8) -> NoPapel {
        let (pl, pa) = if giro % 2 == 1 { (pa, pl) } else { (pl, pa) };
        let escala = (l / pl).min(a / pa).min(1.0);
        let (largura, altura) = (pl * escala, pa * escala);
        NoPapel { numero, x: x + (l - largura) / 2.0, y: y + (a - altura) / 2.0, largura, altura, giro }
    }

    #[test]
    fn o_papel_e_a_previa() {
        let o = oficina();
        let impressoras = o.impressoras().unwrap();
        diz(&format!("{impressoras:?}"));
        if !impressoras.iter().any(|i| i.nome == IMPRESSORA) {
            diz("NÃO HÁ impressora que grave em arquivo nesta máquina: nada foi impresso.");
            return;
        }
        let faz = o.o_que_faz(IMPRESSORA).unwrap();
        diz(&format!("{faz:?}"));
        assert_eq!(faz.arquivo.as_deref(), Some("pdf"));
        assert!(faz.cor && faz.papel.largura > 500.0 && faz.papel.largura < faz.papel.altura);

        let u = faz.papel.util;
        let metade = |i: f64| [u.x, u.y + i * u.altura / 2.0, u.largura, u.altura / 2.0];
        let horta = anotada("para imprimir");
        for (nome, jeito) in [("horta", COM_TUDO), ("horta em cinza", Jeito { grifos: false, cor: false }), ("ficha", SEM_GRIFOS)] {
            let pdf = if nome == "ficha" { prova("ficha-preenchida.pdf") } else { horta.clone() };
            let paginas = o.para_imprimir(&pdf, "").unwrap().paginas;
            let p = |numero: u32, onde, giro| encaixada(numero, paginas[numero as usize - 1], onde, giro);
            let inteira = [u.x, u.y, u.largura, u.altura];
            let mut lados = vec![vec![p(1, inteira, 0)]];
            if paginas.len() > 3 {
                lados.extend([vec![p(2, inteira, 0)], vec![p(2, metade(1.0), 3), p(3, metade(0.0), 3)], vec![p(2, metade(0.0), 1)]]);
            }
            let arquivo = papel(&format!("{nome} impressa.pdf"));
            let trabalho = Trabalho { papel: faz.papel, cor: jeito.cor, grifos: jeito.grifos, lados: lados.clone(), ..trabalho(IMPRESSORA, &arquivo, &[]) };
            oficina().imprimir(&pdf, "", trabalho.clone(), &AtomicBool::new(false), |_| {}).unwrap();
            assert!(espera(&arquivo), "o arquivo não apareceu");
            assert_eq!(o.para_imprimir(&arquivo, "").unwrap().paginas.len(), lados.len());
            for (i, lado) in lados.iter().enumerate() {
                Esperada::montar(&pdf, &faz.papel, lado, jeito).comparar(&arquivo, i as u32 + 1);
            }
            // Um arquivo que já existe nunca é trocado.
            let r = oficina().imprimir(&pdf, "", trabalho, &AtomicBool::new(false), |_| {});
            assert_eq!(r.unwrap_err().motivo, Motivo::JaExiste);
        }

        let outro = Trabalho { papel: A4, ..trabalho(IMPRESSORA, &papel("outro.pdf"), &[&[1]]) };
        assert_eq!(oficina().imprimir(&prova("horta.pdf"), "", outro, &AtomicBool::new(false), |_| {}).unwrap_err().motivo, Motivo::ImpressoraMudou);
        assert_eq!(o.o_que_faz("Impressora que não há").unwrap_err().motivo, Motivo::ImpressoraSumiu);
    }

    #[test]
    fn cancelar_e_o_pdf_comprido() {
        let o = oficina();
        if !o.impressoras().unwrap().iter().any(|i| i.nome == IMPRESSORA) {
            return;
        }
        let faz = o.o_que_faz(IMPRESSORA).unwrap();
        let lados = |n: u32| (0..n).map(|i| vec![encaixada(i % 6 + 1, (595.0, 842.0), [faz.papel.util.x, faz.papel.util.y, faz.papel.util.largura, faz.papel.util.altura], 0)]).collect();
        let pdf = anotada("comprida");

        let (arquivo, parar) = (papel("cancelado.pdf"), AtomicBool::new(false));
        let t = Trabalho { papel: faz.papel, lados: lados(50), ..trabalho(IMPRESSORA, &arquivo, &[]) };
        let r = oficina().imprimir(&pdf, "", t, &parar, |n| parar.store(n == 3, Ordering::Relaxed));
        assert_eq!(r.unwrap_err().motivo, Motivo::Cancelou);
        assert!(!arquivo.exists(), "cancelar deixou um arquivo vazio na pasta");

        let (arquivo, inicio) = (papel("comprido.pdf"), Instant::now());
        let t = Trabalho { papel: faz.papel, lados: lados(200), ..trabalho(IMPRESSORA, &arquivo, &[]) };
        let imprime = oficina();
        imprime.imprimir(&pdf, "", t, &AtomicBool::new(false), |_| {}).unwrap();
        diz(&format!("200 folhas entregues ao Windows em {:?}, com {} MB no máximo", inicio.elapsed(), fs::read_to_string(arquivo.with_extension("memoria")).unwrap()));
        assert!(espera(&arquivo));
        diz(&format!("e o arquivo pronto, com {} bytes, em {:?}", fs::metadata(&arquivo).unwrap().len(), inicio.elapsed()));
    }
}
