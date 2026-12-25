//! O que acontece com um PDF aberto com dois cliques no meio da instalação.
//!
//! No Windows, o programa se encerra e o instalador troca o arquivo dele. Se nessa hora a pessoa der dois cliques num
//! PDF, o programa antigo abriria outra vez: a janela seria derrubada pelo instalador, ou o arquivo ficaria preso e a
//! troca pararia no meio. Por isso, quem abre no meio de uma instalação só anota o PDF e sai; o programa novo, ao
//! abrir, abre o que ficou anotado.
//!
//! Duas coisas dizem que há uma instalação: um arquivo com o número da versão nova, que vale por alguns segundos (até o
//! instalador começar), e um sinal que o instalador mantém enquanto trabalha (windows/instalador.nsh).

use crate::e_mais_nova;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const ANOTADA: &str = "instalando";
const PARA_ABRIR: &str = "abrir-depois";

/// O tempo que o instalador leva para começar, com folga. Se ele não vier, o programa volta a abrir como sempre.
const ATE_O_INSTALADOR_COMECAR: Duration = Duration::from_secs(20);

/// O programa vai se encerrar para esta versão entrar.
pub fn vai_comecar(pasta: &Path, versao: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(pasta)?;
    std::fs::write(pasta.join(ANOTADA), versao)
}

/// Não vai mais (o instalador não abriu), ou já acabou.
pub fn acabou(pasta: &Path) {
    let _ = std::fs::remove_file(pasta.join(ANOTADA));
}

/// O programa que abriu agora é o antigo, no meio da troca?
pub fn no_meio(pasta: &Path, minha_versao: &str) -> bool {
    o_instalador_trabalha() || esta_anotada(pasta, minha_versao, SystemTime::now())
}

fn esta_anotada(pasta: &Path, minha_versao: &str, agora: SystemTime) -> bool {
    let arquivo = pasta.join(ANOTADA);
    let Ok(nova) = std::fs::read_to_string(&arquivo) else { return false };
    let Ok(quando) = std::fs::metadata(&arquivo).and_then(|m| m.modified()) else { return false };
    // Uma hora do futuro (o relógio mudou) não pode prender o programa.
    let recente = agora.duration_since(quando).is_ok_and(|d| d < ATE_O_INSTALADOR_COMECAR);
    recente && e_mais_nova(minha_versao, nova.trim())
}

/// O nome tem de ser o mesmo de windows/instalador.nsh (um teste confere).
#[cfg(any(windows, test))]
const SINAL: &str = "app.apud.leitor.instalando";

#[cfg(windows)]
fn o_instalador_trabalha() -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    let nome: Vec<u16> = SINAL.encode_utf16().chain([0]).collect();
    // O sinal some sozinho quando o instalador termina, mesmo que ele caia.
    let sinal = unsafe { OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, nome.as_ptr()) };
    if sinal.is_null() {
        return false;
    }
    unsafe { CloseHandle(sinal) };
    true
}

#[cfg(not(windows))]
fn o_instalador_trabalha() -> bool {
    false
}

/// Anota os PDFs que o programa novo vai abrir. Um por linha: um caminho do Windows não tem quebra de linha.
pub fn abrir_depois(pasta: &Path, pdfs: &[PathBuf]) -> std::io::Result<()> {
    use std::io::Write;
    if pdfs.is_empty() {
        return Ok(());
    }
    std::fs::create_dir_all(pasta)?;
    let linhas: String = pdfs.iter().map(|p| format!("{}\n", p.to_string_lossy())).collect();
    // Dois cliques em vários PDFs abrem um programa para cada um: cada escrita entra inteira, no fim.
    std::fs::OpenOptions::new().create(true).append(true).open(pasta.join(PARA_ABRIR))?.write_all(linhas.as_bytes())
}

/// Os PDFs que ficaram anotados. Só saem uma vez.
pub fn o_que_ficou(pasta: &Path) -> Vec<PathBuf> {
    let arquivo = pasta.join(PARA_ABRIR);
    let Ok(texto) = std::fs::read_to_string(&arquivo) else { return Vec::new() };
    let _ = std::fs::remove_file(&arquivo);
    let mut pdfs: Vec<PathBuf> = Vec::new();
    for linha in texto.lines().map(PathBuf::from) {
        if linha.is_absolute() && !pdfs.contains(&linha) {
            pdfs.push(linha);
        }
    }
    pdfs
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes::pasta;

    fn pdf(nome: &str) -> PathBuf {
        PathBuf::from(if cfg!(windows) { r"C:\Pessoa\Meus PDFs" } else { "/home/pessoa/Meus PDFs" }).join(nome)
    }

    #[test]
    fn sem_nada_anotado_o_programa_abre_como_sempre() {
        let p = pasta("instalando-nada");
        assert!(!no_meio(&p, "0.1.40"));
        assert!(!no_meio(&p.join("nao-existe"), "0.1.40"));
    }

    #[test]
    fn o_programa_antigo_sabe_que_esta_no_meio_e_o_novo_abre() {
        let p = pasta("instalando");
        vai_comecar(&p, "0.1.41").unwrap();
        assert!(no_meio(&p, "0.1.40"));
        assert!(!no_meio(&p, "0.1.41"), "o novo já é a versão que ia entrar");
        assert!(!no_meio(&p, "0.1.42"));
    }

    #[test]
    fn se_o_instalador_nao_comecar_o_programa_volta_a_abrir() {
        let p = pasta("instalando-velho");
        vai_comecar(&p, "0.1.41").unwrap();
        let agora = SystemTime::now();
        assert!(esta_anotada(&p, "0.1.40", agora + Duration::from_secs(10)));
        assert!(!esta_anotada(&p, "0.1.40", agora + Duration::from_secs(30)));
        assert!(!esta_anotada(&p, "0.1.40", agora - Duration::from_secs(3600)), "o relógio andou para trás");
        acabou(&p);
        assert!(!no_meio(&p, "0.1.40"));
    }

    #[test]
    fn uma_anotacao_ilegivel_nao_prende_o_programa() {
        let p = pasta("instalando-ruim");
        for ruim in ["", "mais nova", "0.1"] {
            vai_comecar(&p, ruim).unwrap();
            assert!(!no_meio(&p, "0.1.40"), "{ruim:?}");
        }
    }

    #[test]
    fn os_pdfs_dos_dois_cliques_esperam_o_programa_novo_e_saem_uma_vez_so() {
        let p = pasta("abrir-depois");
        assert_eq!(o_que_ficou(&p), Vec::<PathBuf>::new());
        abrir_depois(&p, &[pdf("horta é minha.pdf")]).unwrap();
        abrir_depois(&p, &[pdf("ficha.pdf"), pdf("horta é minha.pdf")]).unwrap();
        abrir_depois(&p, &[]).unwrap();
        assert_eq!(o_que_ficou(&p), [pdf("horta é minha.pdf"), pdf("ficha.pdf")]);
        assert_eq!(o_que_ficou(&p), Vec::<PathBuf>::new());
    }

    #[test]
    fn so_um_caminho_inteiro_sai_da_anotacao() {
        let p = pasta("abrir-depois-ruim");
        std::fs::write(p.join(PARA_ABRIR), format!("--oficina\n\nsolto.pdf\n{}\n", pdf("certo.pdf").display())).unwrap();
        assert_eq!(o_que_ficou(&p), [pdf("certo.pdf")]);
    }

    #[test]
    fn o_instalador_usa_o_mesmo_sinal() {
        assert!(include_str!("../../../windows/instalador.nsh").contains(&format!("\"{SINAL}\"")));
    }

    /// Enquanto alguém segura o sinal, há uma instalação; quando solta, não há mais.
    #[cfg(windows)]
    #[test]
    fn o_sinal_do_instalador_vale_enquanto_ele_trabalha() {
        use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::CreateMutexW};
        assert!(!o_instalador_trabalha());
        let nome: Vec<u16> = SINAL.encode_utf16().chain([0]).collect();
        let sinal = unsafe { CreateMutexW(std::ptr::null(), 0, nome.as_ptr()) };
        assert!(o_instalador_trabalha());
        unsafe { CloseHandle(sinal) };
        assert!(!o_instalador_trabalha());
    }
}
