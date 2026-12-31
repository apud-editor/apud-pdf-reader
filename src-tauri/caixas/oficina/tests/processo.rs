//! A oficina em outro processo: o que acontece quando ela cai, se prende ou perde o leitor.

use leitor_oficina::consertar::{Conserto, OQue};
use leitor_oficina::{Anotacao, Fonte, Levar, Motivo, Mudanca, Oficina};
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const PROGRAMA: &str = env!("CARGO_BIN_EXE_oficina-de-prova");

fn oficina() -> Oficina {
    Oficina::nova(PROGRAMA.into())
}

/// Uma cópia da horta numa pasta só deste teste.
fn horta(pasta: &str, nome: &str) -> PathBuf {
    let pasta = Path::new(env!("CARGO_TARGET_TMPDIR")).join("processo").join(pasta);
    let _ = fs::remove_dir_all(&pasta);
    fs::create_dir_all(&pasta).unwrap();
    let arquivo = pasta.join(nome);
    fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs/horta.pdf"), &arquivo).unwrap();
    arquivo
}

fn nota(id: &str) -> Anotacao {
    serde_json::from_value(json!({
        "tipo": "nota", "id": id, "autor": "João", "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:00:00Z",
        "deFora": false, "pagina": 2, "texto": format!("a nota {id}")
    }))
    .unwrap()
}

fn por(id: &str) -> Vec<Mudanca> {
    vec![Mudanca::Por { anotacao: nota(id) }]
}

#[test]
fn le_grava_e_le_de_novo() {
    let (oficina, arquivo) = (oficina(), horta("comum", "horta.pdf"));
    let aberto = oficina.ler(&arquivo, "").unwrap();
    assert_eq!((aberto.lido.paginas, aberto.lido.anotacoes.len()), (6, 0));
    // Os nomes que a interface espera (PdfLido, em src/ponte/oficina.ts).
    let nomes: Vec<_> = serde_json::to_value(&aberto).unwrap().as_object().unwrap().keys().cloned().collect();
    assert_eq!(nomes, ["anotacoes", "assinado", "formulario", "marca", "noPdfJs", "paginas", "recusa"]);
    let marca = oficina.gravar(&arquivo, "", &aberto.marca, por("a")).unwrap();
    assert_ne!(marca, aberto.marca);
    let marca = oficina.gravar(&arquivo, "", &marca, por("b")).unwrap();
    let agora = oficina.ler(&arquivo, "").unwrap();
    assert_eq!(agora.marca, marca);
    assert_eq!(agora.lido.anotacoes, [nota("a"), nota("b")]);
    // Nada a mudar: o arquivo nem é tocado.
    let antes = fs::metadata(&arquivo).unwrap().modified().unwrap();
    assert_eq!(oficina.gravar(&arquivo, "", &marca, por("b")).unwrap(), marca);
    assert_eq!(fs::metadata(&arquivo).unwrap().modified().unwrap(), antes);
}

#[test]
fn nome_com_acento_e_caminho_longo() {
    let oficina = oficina();
    let longo = "uma pasta de nome comprido/".repeat(12);
    for (pasta, nome) in [("Área de Trabalho/Ação & cia (2)", "Lição nº 1 — “horta” 日本.pdf"), (&longo[..], "horta.pdf")] {
        let arquivo = horta(pasta, nome);
        let marca = oficina.ler(&arquivo, "").unwrap().marca;
        oficina.gravar(&arquivo, "", &marca, por("a")).unwrap();
        assert_eq!(oficina.ler(&arquivo, "").unwrap().lido.anotacoes, [nota("a")]);
    }
}

#[test]
fn o_que_outro_programa_mudou_nao_se_perde() {
    let (oficina, arquivo) = (oficina(), horta("mudou", "horta.pdf"));
    let velha = oficina.ler(&arquivo, "").unwrap().marca;
    oficina.gravar(&arquivo, "", &velha, por("do outro")).unwrap();
    let como_ficou = fs::read(&arquivo).unwrap();
    assert_eq!(oficina.gravar(&arquivo, "", &velha, por("a")).unwrap_err().motivo, Motivo::MudouNoDisco);
    assert_eq!(fs::read(&arquivo).unwrap(), como_ficou);
    fs::remove_file(&arquivo).unwrap();
    assert_eq!(oficina.gravar(&arquivo, "", &velha, por("a")).unwrap_err().motivo, Motivo::Sumiu);
}

#[test]
fn se_cair_o_pedido_volta_com_erro_e_ela_sobe_de_novo() {
    let oficina = Oficina::com_tempo(PROGRAMA.into(), Duration::from_secs(2));
    let boa = horta("cai", "horta.pdf");
    for (nome, motivo) in [("derruba.pdf", Motivo::Caiu), ("prende.pdf", Motivo::Demorou), ("suja.pdf", Motivo::Caiu)] {
        let ruim = boa.with_file_name(nome);
        fs::copy(&boa, &ruim).unwrap();
        assert_eq!(oficina.ler(&ruim, "").unwrap_err().motivo, motivo, "{nome}");
        assert_eq!(oficina.ler(&boa, "").unwrap().lido.paginas, 6, "depois de {nome}");
    }
    let sem_programa = Oficina::nova("/nao/existe".into());
    assert_eq!(sem_programa.ler(&boa, "").unwrap_err().motivo, Motivo::Caiu);
}

#[test]
fn derrubada_no_meio_de_uma_gravacao_o_arquivo_fica_inteiro() {
    let (oficina, arquivo) = (oficina(), horta("azar", "azar.pdf"));
    let original = fs::read(&arquivo).unwrap();
    let (mut marca, mut gravadas, mut quedas) = (leitor_guarda::Marca::de(&original).to_string(), Vec::new(), 0);
    for i in 0..60 {
        let id = format!("n{i}");
        match oficina.gravar(&arquivo, "", &marca, por(&id)) {
            Ok(nova) => {
                marca = nova;
                gravadas.push(nota(&id));
            }
            Err(falha) => {
                assert_eq!(falha.motivo, Motivo::Caiu);
                quedas += 1;
            }
        }
        let agora = fs::read(&arquivo).unwrap();
        assert_eq!(agora[..original.len()], original);
        assert_eq!(leitor_oficina::pedidos::ler(&agora, "").unwrap().anotacoes, gravadas);
    }
    println!("{quedas} quedas, {} gravações", gravadas.len());
    assert!(quedas > 5 && gravadas.len() > 5, "{quedas} quedas em 60");
    // Nenhum temporário para trás.
    assert_eq!(fs::read_dir(arquivo.parent().unwrap()).unwrap().count(), 1);
}

static NAO_PARE: AtomicBool = AtomicBool::new(false);

#[test]
fn a_copia_sai_do_disco_ou_da_memoria() {
    let (oficina, arquivo) = (oficina(), horta("copia", "horta.pdf"));
    let original = fs::read(&arquivo).unwrap();
    let marca = oficina.ler(&arquivo, "").unwrap().marca;
    let do_disco = |marca| Fonte::Disco { caminho: &arquivo, marca };
    let (carta, copia) = oficina.copiar(do_disco(Some(&marca)), "", Levar::Todas, por("a"), &NAO_PARE).unwrap();
    assert_eq!((carta.paginas, carta.ficaram.len()), (6, 0));
    assert_eq!(leitor_oficina::pedidos::ler(&copia, "").unwrap().anotacoes, [nota("a")]);
    assert_eq!(fs::read(&arquivo).unwrap(), original);

    // Outro programa mudou o arquivo, e depois ele sumiu: a cópia sai do que o leitor tem.
    oficina.gravar(&arquivo, "", &marca, por("do outro")).unwrap();
    let falha = oficina.copiar(do_disco(Some(&marca)), "", Levar::Todas, por("a"), &NAO_PARE).unwrap_err();
    assert_eq!(falha.motivo, Motivo::MudouNoDisco);
    fs::remove_file(&arquivo).unwrap();
    let falha = oficina.copiar(do_disco(None), "", Levar::Todas, por("a"), &NAO_PARE).unwrap_err();
    assert_eq!(falha.motivo, Motivo::Sumiu);
    let (_, copia) = oficina.copiar(Fonte::Memoria(&original), "", Levar::Todas, por("a"), &NAO_PARE).unwrap();
    let da_memoria = oficina.ler_da_memoria(&copia, "").unwrap();
    assert_eq!((da_memoria.marca, da_memoria.lido.anotacoes), (String::new(), vec![nota("a")]));
    assert!(!arquivo.exists());
}

#[test]
fn a_oficina_que_cai_ou_se_prende_ao_copiar_nao_deixa_nada_para_tras() {
    let boa = horta("copia-cai", "horta.pdf");
    let original = fs::read(&boa).unwrap();
    let ruim = boa.with_file_name("derruba.pdf");
    fs::copy(&boa, &ruim).unwrap();
    let copiar = |oficina: &Oficina, caminho: &Path, parar: &AtomicBool| oficina.copiar(Fonte::Disco { caminho, marca: None }, "", Levar::Nenhuma, por("a"), parar);
    assert_eq!(copiar(&oficina(), &ruim, &NAO_PARE).unwrap_err().motivo, Motivo::Caiu);
    let presa = boa.with_file_name("prende.pdf");
    fs::rename(&ruim, &presa).unwrap();
    // A pessoa desistiu: volta logo, mesmo com a oficina presa.
    let (parar, inicio) = (AtomicBool::new(false), Instant::now());
    std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(Duration::from_millis(300));
            parar.store(true, Ordering::Relaxed);
        });
        assert_eq!(copiar(&oficina(), &presa, &parar).unwrap_err().motivo, Motivo::Cancelou);
    });
    assert!(inicio.elapsed() < Duration::from_secs(10));
    assert_eq!(fs::read(&presa).unwrap(), original);
    assert_eq!(fs::read_dir(boa.parent().unwrap()).unwrap().count(), 2);
}

/// Sem o leitor do outro lado, ela some, mesmo presa num pedido.
#[test]
fn morre_junto_com_o_leitor() {
    for nome in ["horta.pdf", "prende.pdf"] {
        let arquivo = horta(&format!("morre-{nome}"), nome);
        let mut filho = Command::new(PROGRAMA).arg("--oficina").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap();
        let mut entrada = filho.stdin.take().unwrap();
        let carta = json!({ "numero": 1, "conteudo": { "pedido": "ler", "caminho": arquivo, "senha": "" } }).to_string();
        use std::io::Write;
        entrada.write_all(&[&(carta.len() as u32).to_le_bytes()[..], &0u64.to_le_bytes(), carta.as_bytes()].concat()).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        assert!(filho.try_wait().unwrap().is_none(), "ainda não era hora");
        drop(entrada);
        let inicio = Instant::now();
        while filho.try_wait().unwrap().is_none() {
            assert!(inicio.elapsed() < Duration::from_secs(5), "{nome}: ficou viva");
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}

#[test]
fn arquivo_grande_demais() {
    let arquivo = horta("grande", "horta.pdf");
    let f = fs::OpenOptions::new().write(true).open(&arquivo).unwrap();
    f.set_len((1 << 30) + 1).unwrap();
    assert_eq!(oficina().ler(&arquivo, "").unwrap_err().motivo, Motivo::GrandeDemais);
    fs::remove_file(&arquivo).unwrap();
}

fn fotos(pasta: &str) -> PathBuf {
    let arquivo = horta(pasta, "fotos.pdf");
    fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/pdfs/fotos.pdf"), &arquivo).unwrap();
    arquivo
}

#[test]
fn coloca_e_tira_a_senha_sem_tocar_no_original() {
    let (oficina, arquivo) = (oficina(), horta("senha", "horta.pdf"));
    let (antes, parar) = (fs::read(&arquivo).unwrap(), AtomicBool::new(false));
    let trancado = arquivo.with_file_name("trancado.pdf");
    fs::write(&trancado, oficina.colocar_senha(&arquivo, "", "Pé de maçã 7", &parar).unwrap()).unwrap();
    assert_eq!(fs::read(&arquivo).unwrap(), antes);
    assert_eq!(oficina.ler(&trancado, "").unwrap_err().motivo, Motivo::PedeSenha);
    assert_eq!(oficina.ler(&trancado, "Pé de maçã 7").unwrap().lido.paginas, 6);
    let errada = oficina.tirar_senha(&trancado, "segredo-errado", &parar).unwrap_err();
    assert_eq!(errada.motivo, Motivo::SenhaErrada);
    assert!(!format!("{errada:?}").contains("segredo-errado"));
    fs::write(&trancado, oficina.tirar_senha(&trancado, "Pé de maçã 7", &parar).unwrap()).unwrap();
    assert_eq!(oficina.ler(&trancado, "").unwrap().lido.paginas, 6);
}

#[test]
fn mede_uma_vez_e_diminui_para_cada_tamanho() {
    let (oficina, arquivo) = (oficina(), fotos("diminuir"));
    let (antes, parar) = (fs::metadata(&arquivo).unwrap().len() as usize, AtomicBool::new(false));
    let mut foi = Vec::new();
    oficina.medir_fotos(&arquivo, "", &parar, |x| foi.push(x)).unwrap();
    assert!(foi.is_sorted() && foi.last() == Some(&1.0), "{foi:?}");
    let mut anterior = 0;
    for limite in [1, antes * 6 / 10, antes * 8 / 10] {
        let (dito, pdf) = oficina.diminuir(limite, &parar, |_| {}).unwrap();
        assert_eq!((dito.antes, dito.depois), (antes, pdf.len()));
        assert_eq!(dito.cabe, pdf.len() <= limite);
        assert!(pdf.len() > anterior && pdf.starts_with(b"%PDF-"));
        anterior = pdf.len();
    }
}

#[test]
fn cancelar_para_logo_e_a_oficina_serve_de_novo() {
    let (oficina, arquivo) = (oficina(), fotos("cancelar"));
    let parar = AtomicBool::new(false);
    // Para no primeiro sinal de andamento.
    let erro = oficina.medir_fotos(&arquivo, "", &parar, |_| parar.store(true, Ordering::Relaxed)).unwrap_err();
    assert_eq!(erro.motivo, Motivo::Cancelou);
    assert_eq!(oficina.ler(&arquivo, "").unwrap().lido.paginas, 6);
}

#[test]
fn conserta_sem_tocar_no_original() {
    let arquivo = horta("consertar", "horta.pdf");
    let sao = fs::read(&arquivo).unwrap();
    let nunca = AtomicBool::new(false);
    assert!(matches!(oficina().consertar(&arquivo, "", None, &nunca).unwrap(), (Conserto::EmOrdem { paginas: 6 }, pdf) if pdf.is_empty()));
    // O índice foi embora com o fim do arquivo.
    let estragado = &sao[..sao.len() - 400];
    fs::write(&arquivo, estragado).unwrap();
    let quando = fs::metadata(&arquivo).unwrap().modified().unwrap();
    let (deu, novo) = oficina().consertar(&arquivo, "", None, &nunca).unwrap();
    assert!(matches!(&deu, Conserto::Consertado(c) if c.paginas == 6 && c.faltas.is_empty()), "{deu:?}");
    assert!(fs::read(&arquivo).unwrap() == estragado && fs::metadata(&arquivo).unwrap().modified().unwrap() == quando);
    // Os nomes que a interface espera (src/ponte/consertar.ts).
    let dito = serde_json::to_value(&deu).unwrap();
    assert_eq!(dito, json!({ "deu": "consertado", "paginas": 6, "faltas": [], "semLugar": 0, "incerta": false, "ultimaMudanca": false, "semOrdem": false, "listaAntiga": false, "colados": 1, "perdidos": 0, "trancados": 0, "sumario": false, "formulario": false, "anexos": false, "links": false, "escondido": false, "assinado": false, "semPdfA": false }));
    assert_eq!(serde_json::to_value(Conserto::NaoEPdf { o_que: OQue::PaginaDaInternet }).unwrap(), json!({ "deu": "nao-e-pdf", "o_que": "pagina-da-internet" }));
    let saiu = arquivo.with_file_name("saiu.pdf");
    fs::write(&saiu, novo).unwrap();
    assert_eq!(oficina().ler(&saiu, "").unwrap().lido.paginas, 6);
}

/// O PDF anotado aqui e copiado pela metade: as páginas estão todas, e o comentário que se perdeu não passa calado.
#[test]
fn o_comentario_que_se_perdeu_no_corte_se_diz() {
    let arquivo = horta("consertar-anotado", "horta.pdf");
    let antes = fs::read(&arquivo).unwrap().len();
    let marca = oficina().ler(&arquivo, "").unwrap().marca;
    oficina().gravar(&arquivo, "", &marca, por("a")).unwrap();
    let anotado = fs::read(&arquivo).unwrap();
    let nunca = AtomicBool::new(false);
    for parte in [3, 5, 7] {
        fs::write(&arquivo, &anotado[..antes + (anotado.len() - antes) * parte / 10]).unwrap();
        let (deu, _) = oficina().consertar(&arquivo, "", None, &nunca).unwrap();
        assert!(matches!(&deu, Conserto::Consertado(c) if c.paginas == 6 && c.ultima_mudanca && c.faltas.iter().map(|f| f.pagina).eq([2])), "{parte}: {deu:?}");
    }
}

/// Um arquivo malfeito não toma a memória do computador inteiro.
#[cfg(windows)]
#[test]
fn a_memoria_da_oficina_tem_teto() {
    let blocos: u64 = oficina().ler(&horta("teto", "enche.pdf"), "").unwrap_err().detalhe.parse().unwrap();
    let teto = leitor_oficina::teto::quanto();
    assert!(blocos * (256 << 20) <= teto && blocos >= 8, "{blocos} blocos, com um teto de {teto}");
}

/// O que não acaba nunca volta sozinho, com outra resposta que não a de "não é um PDF".
#[test]
fn o_conserto_que_nao_acaba_para_no_fim_do_tempo() {
    let arquivo = horta("consertar-sem-fim", "preso.pdf");
    fs::write(&arquivo, lista_sem_fim()).unwrap();
    let agora = Instant::now();
    let parado = Oficina::com_tempo(PROGRAMA.into(), Duration::from_millis(100)).consertar(&arquivo, "", None, &AtomicBool::new(false));
    assert_eq!(parado.err().unwrap().motivo, Motivo::Demorou);
    assert!(agora.elapsed() < Duration::from_secs(3), "{:?}", agora.elapsed());
}

fn lista_sem_fim() -> Vec<u8> {
    let mut b = b"%PDF-1.7\n".to_vec();
    for i in 1..200_000 {
        b.extend(format!("{i} 0 obj<</Type/Page/Parent 1 0 R/Contents {}  0 R/A[1 2 3 4 5 6 7 8 9]>>endobj\n", i + 1).bytes());
    }
    b
}

/// Um arquivo que prende a oficina não prende a pessoa.
#[test]
fn cancelar_o_conserto_responde_logo() {
    let arquivo = horta("consertar-e-parar", "preso.pdf");
    fs::write(&arquivo, lista_sem_fim()).unwrap();
    let (oficina, parar) = (oficina(), AtomicBool::new(false));
    std::thread::scope(|s| {
        let trabalho = s.spawn(|| oficina.consertar(&arquivo, "", None, &parar));
        std::thread::sleep(Duration::from_millis(400));
        let agora = Instant::now();
        parar.store(true, Ordering::Relaxed);
        assert_eq!(trabalho.join().unwrap().err().unwrap().motivo, Motivo::Cancelou);
        assert!(agora.elapsed() < Duration::from_secs(2), "{:?}", agora.elapsed());
    });
}
