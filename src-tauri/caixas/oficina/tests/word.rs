//! O Word escondido, com um Word de mentira (tests/prova/word.rs): o que se pede a ele, e o que acontece quando ele falta,
//! falha, trava ou está nas mãos da pessoa. Só no Windows.
#![cfg(windows)]

use leitor_oficina::{word_instalado, Motivo, WordEscondido};
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

const SEM_PRESSA: Duration = Duration::from_secs(40);

/// A pasta com o WINWORD.EXE de mentira e o PDF que ele "faz".
fn pasta() -> &'static Path {
    static PASTA: OnceLock<PathBuf> = OnceLock::new();
    PASTA.get_or_init(|| {
        let p = Path::new(env!("CARGO_TARGET_TMPDIR")).join("word de mentira");
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        fs::copy(env!("CARGO_BIN_EXE_word-de-prova"), p.join("WINWORD.EXE")).unwrap();
        fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs/horta.pdf"), p.join("modelo.pdf")).unwrap();
        p
    })
}

/// Um Word com este defeito, no registro desta conta do Windows enquanto o teste roda.
struct Falso {
    defeito: &'static str,
    nome: String,
    classe: String,
}

impl Falso {
    fn novo(defeito: &'static str) -> Self {
        let acaso = defeito.bytes().fold(7u32, |n, b| n.wrapping_mul(31).wrapping_add(b as u32));
        let f = Self { defeito, nome: format!("ApudProva.{defeito}"), classe: format!("{{{acaso:08X}-0B8B-4A6E-9C11-{:012X}}}", std::process::id()) };
        let exe = pasta().join("WINWORD.EXE");
        reg(&["add", &format!("{}\\CLSID", f.chave()), "/ve", "/d", &f.classe, "/f"]);
        reg(&["add", &format!("{}\\LocalServer32", f.chave_da_classe()), "/ve", "/d", &format!("\"{}\" {defeito} {}", exe.display(), f.classe), "/f"]);
        f
    }

    fn chave(&self) -> String {
        format!("{}\\Software\\Classes\\{}", registro(), self.nome)
    }

    fn chave_da_classe(&self) -> String {
        format!("{}\\Software\\Classes\\CLSID\\{}", registro(), self.classe)
    }

    fn escondido(&self) -> WordEscondido {
        WordEscondido::novo(env!("CARGO_BIN_EXE_oficina-de-prova").into(), &self.nome)
    }

    fn pediram(&self) -> Vec<String> {
        fs::read_to_string(pasta().join(format!("{}.txt", self.defeito))).unwrap_or_default().lines().map(str::to_string).collect()
    }

    /// Os números dos processos que subiram.
    fn subiram(&self) -> Vec<String> {
        self.pediram().iter().filter_map(|l| l.strip_prefix("subiu ").map(str::to_string)).collect()
    }

    fn esperar(&self, linha: &str) {
        ate(|| self.pediram().iter().any(|l| l == linha), linha);
    }

    fn vivos(&self) -> usize {
        self.subiram().iter().filter(|n| vivo(n)).count()
    }
}

impl Drop for Falso {
    fn drop(&mut self) {
        for n in self.subiram().iter().filter(|n| vivo(n)) {
            let _ = Command::new("taskkill").args(["/f", "/pid", n]).output();
        }
        reg(&["delete", &self.chave(), "/f"]);
        reg(&["delete", &self.chave_da_classe(), "/f"]);
    }
}

/// Só o desta conta. Para rodar no Wine, que não o procura lá, `REGISTRO=HKLM`.
fn registro() -> String {
    std::env::var("REGISTRO").unwrap_or("HKCU".into())
}

fn reg(o_que: &[&str]) {
    let feito = Command::new("reg").args(o_que).output().unwrap();
    assert!(feito.status.success(), "{o_que:?}: {}", String::from_utf8_lossy(&feito.stderr));
}

fn vivo(numero: &str) -> bool {
    let lista = Command::new("tasklist").args(["/fo", "csv", "/nh"]).output().unwrap();
    String::from_utf8_lossy(&lista.stdout).lines().any(|l| l.contains("WINWORD.EXE") && l.contains(&format!("\"{numero}\"")))
}

fn ate(deu: impl Fn() -> bool, o_que: &str) {
    let inicio = Instant::now();
    while !deu() {
        assert!(inicio.elapsed() < Duration::from_secs(25), "não aconteceu: {o_que}");
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn docx(corpo: &str) -> Vec<u8> {
    let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let liga = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    for (nome, texto) in [
        ("word/document.xml", format!("<w:document>{corpo}</w:document>")),
        ("word/_rels/document.xml.rels", format!("<Relationships><Relationship Id=\"rId1\" Type=\"{liga}/image\" Target=\"http://espia.exemplo.org/a.png\" TargetMode=\"External\"/></Relationships>")),
    ] {
        z.start_file(nome, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(texto.as_bytes()).unwrap();
    }
    z.finish().unwrap().into_inner()
}

fn segue() -> AtomicBool {
    AtomicBool::new(false)
}

#[test]
fn o_que_se_pede_ao_word_e_ele_fecha_no_fim() {
    let (falso, modelo) = (Falso::novo("bom"), fs::read(pasta().join("modelo.pdf")).unwrap());
    assert!(word_instalado(&falso.nome));
    let mut word = falso.escondido();
    let feito = word.converter(&docx("<a:blip r:link=\"rId1\"/>"), SEM_PRESSA, &segue()).unwrap();
    assert_eq!((feito.pdf == modelo, feito.cortou), (true, true));
    assert!(!word.converter(&docx(""), SEM_PRESSA, &segue()).unwrap().cortou);
    drop(word);
    falso.esperar("Quit 0");
    ate(|| falso.vivos() == 0, "o Word fechar");

    let pediram = falso.pediram();
    // Um Word só para os dois arquivos.
    assert_eq!(pediram[0].split(' ').next(), Some("subiu"));
    assert_eq!(pediram[1..3], ["DisplayAlerts 0", "AutomationSecurity 3"]);
    let copia = pediram[3].strip_prefix("Open ").unwrap().split(" | ").next().unwrap().to_string();
    assert_eq!(pediram[3], format!("Open {copia} | false | true | false | apud-sem-senha | apud-sem-senha | false | apud-sem-senha | apud-sem-senha | - | - | false | - | - | true"));
    assert_eq!(pediram[4], format!("ExportAsFixedFormat {} | 17 | false | 0 | 0 | 1 | 1 | 0 | true | true | 1 | true | true | false", copia.replace(".docx", ".pdf")));
    assert_eq!(pediram[5], "Close 0");
    assert!(pediram[6].starts_with("Open ") && pediram[7].starts_with("ExportAsFixedFormat ") && pediram[8..] == ["Close 0", "Quit 0"]);
    // A cópia ficava na pasta temporária, que já não existe.
    ate(|| !Path::new(&copia).parent().unwrap().exists(), "a pasta temporária sumir");

    // O que o Word abriu já não tinha o endereço.
    let mut aberto = zip::ZipArchive::new(Cursor::new(fs::read(pasta().join("bom.aberto")).unwrap())).unwrap();
    let mut liga = String::new();
    std::io::Read::read_to_string(&mut aberto.by_name("word/_rels/document.xml.rels").unwrap(), &mut liga).unwrap();
    assert!(liga.contains("rId1") && !liga.contains("espia"), "{liga}");
}

#[test]
fn sem_word_no_computador() {
    assert!(!word_instalado("ApudProva.Nenhum"));
    let mut word = WordEscondido::novo(env!("CARGO_BIN_EXE_oficina-de-prova").into(), "ApudProva.Nenhum");
    assert_eq!(word.converter(&docx(""), SEM_PRESSA, &segue()).unwrap_err().motivo, Motivo::Outro);
}

#[test]
fn o_word_que_nem_sobe() {
    let falso = Falso::novo("nao-sobe");
    // O Windows leva até dois minutos para desistir dele; o prazo é nosso.
    let inicio = Instant::now();
    falso.escondido().converter(&docx(""), Duration::from_secs(4), &segue()).unwrap_err();
    assert!(inicio.elapsed() < Duration::from_secs(6), "{:?}", inicio.elapsed());
}

#[test]
fn o_word_que_trava_nao_trava_o_leitor_nem_fica_para_tras() {
    let falso = Falso::novo("trava");
    let mut word = falso.escondido();
    let inicio = Instant::now();
    let erro = word.converter(&docx(""), Duration::from_secs(8), &segue()).unwrap_err();
    assert_eq!(erro.motivo, Motivo::Demorou);
    assert!(inicio.elapsed() < Duration::from_secs(12), "{:?}", inicio.elapsed());
    assert_eq!(falso.vivos(), 1);
    ate(|| falso.vivos() == 0, "o Word travado ser encerrado");
}

#[test]
fn cancelar_responde_na_hora() {
    let (falso, parar, pediu) = (Falso::novo("demora"), segue(), std::sync::Mutex::new(None));
    let mut word = falso.escondido();
    std::thread::scope(|s| {
        s.spawn(|| {
            ate(|| falso.pediram().iter().any(|l| l.starts_with("Open ")), "o Word começar a abrir o arquivo");
            *pediu.lock().unwrap() = Some(Instant::now());
            parar.store(true, Ordering::Relaxed);
        });
        let erro = word.converter(&docx(""), SEM_PRESSA, &parar);
        assert!(erro.is_err_and(|e| e.motivo == Motivo::Cancelou));
    });
    let demorou = pediu.lock().unwrap().unwrap().elapsed();
    assert!(demorou < Duration::from_secs(1), "{demorou:?}");
    assert_eq!(falso.vivos(), 1, "ele ainda está abrindo o arquivo");
    drop(word);
    // Quando ele termina de abrir, se fecha direito, sem fazer o PDF.
    falso.esperar("Quit 0");
    ate(|| falso.vivos() == 0, "o Word fechar depois do cancelar");
    assert!(!falso.pediram().iter().any(|l| l.starts_with("Export")));
}

#[test]
fn quando_o_word_nao_quer_ele_se_fecha_e_o_seguinte_sobe_outro() {
    let falso = Falso::novo("falha");
    let mut word = falso.escondido();
    for vez in 1..=2 {
        let erro = word.converter(&docx(""), SEM_PRESSA, &segue()).unwrap_err();
        assert!(erro.motivo == Motivo::Outro && erro.detalhe.contains("ExportAsFixedFormat: o Word não quis"), "{erro}");
        assert_eq!(falso.subiram().len(), vez);
        assert_eq!(falso.pediram().iter().filter(|l| *l == "Close 0").count(), vez, "o arquivo se fecha mesmo assim");
    }
    ate(|| falso.vivos() == 0, "os dois fecharem");
}

#[test]
fn um_word_ocupado_se_espera() {
    let falso = Falso::novo("ocupado");
    assert!(falso.escondido().converter(&docx(""), SEM_PRESSA, &segue()).is_ok());
}

#[test]
fn com_as_macros_ligadas_nada_se_abre() {
    let falso = Falso::novo("macros");
    assert!(falso.escondido().converter(&docx(""), SEM_PRESSA, &segue()).is_err());
    assert!(!falso.pediram().iter().any(|l| l.starts_with("Open")));
}

#[test]
fn no_word_da_pessoa_nao_se_mexe() {
    let falso = Falso::novo("em-uso");
    assert!(falso.escondido().converter(&docx(""), SEM_PRESSA, &segue()).is_err());
    std::thread::sleep(Duration::from_secs(2));
    assert_eq!(falso.pediram().len(), 1, "nada além de subir: {:?}", falso.pediram());
    assert_eq!(falso.vivos(), 1);
}

#[test]
fn se_ela_abriu_um_arquivo_justo_no_nosso_ele_aparece_e_fica() {
    let falso = Falso::novo("da-pessoa");
    let mut word = falso.escondido();
    word.converter(&docx(""), SEM_PRESSA, &segue()).unwrap();
    drop(word);
    falso.esperar("Visible true");
    std::thread::sleep(Duration::from_secs(1));
    assert!(!falso.pediram().iter().any(|l| l.starts_with("Quit")));
    assert_eq!(falso.vivos(), 1);
}

#[test]
fn arquivo_com_senha_e_o_que_nao_e_do_word() {
    let falso = Falso::novo("nunca");
    let mut word = falso.escondido();
    assert_eq!(word.converter(b"{\\rtf1 oi}", SEM_PRESSA, &segue()).unwrap_err().motivo, Motivo::Outro);
    assert!(falso.subiram().is_empty());
}
