//! Separar, na linha de comando que o Windows passa, o que é arquivo do que é opção.
//!
//! Só usa a biblioteca padrão, para o teste rodar sozinho, sem montar o programa (ver .github/workflows/testes.yml):
//! `rustc --edition 2021 --test src-tauri/src/abrir/linha_de_comando.rs`

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// `args` vem sem o nome do programa; `pasta` é onde o programa foi chamado, para completar um caminho pela metade.
///
/// O que começa com `-` é opção; depois de `--`, tudo é arquivo. Não se confere se o arquivo existe nem se é PDF:
/// quem lê é que sabe, e assim a pessoa fica sabendo o que não abriu.
pub fn arquivos<A: Into<OsString>>(args: impl IntoIterator<Item = A>, pasta: &Path) -> Vec<PathBuf> {
    let mut acabaram_as_opcoes = false;
    let mut achados = Vec::new();
    for arg in args {
        let arg: OsString = arg.into();
        if arg.is_empty() {
            continue;
        }
        if !acabaram_as_opcoes {
            if arg == "--" {
                acabaram_as_opcoes = true;
                continue;
            }
            if arg.as_encoded_bytes().starts_with(b"-") {
                continue;
            }
        }
        // Um caminho inteiro passa como está.
        achados.push(pasta.join(arg));
    }
    achados
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Uma pasta inteira no jeito do sistema em que o teste roda.
    fn pasta() -> PathBuf {
        PathBuf::from(if cfg!(windows) { r"C:\Pessoa\Downloads" } else { "/home/pessoa/Downloads" })
    }

    fn inteiro(nome: &str) -> String {
        pasta().join(nome).to_string_lossy().into_owned()
    }

    fn achar(args: &[&str]) -> Vec<String> {
        arquivos(args.iter().copied(), &pasta()).iter().map(|c| c.to_string_lossy().into_owned()).collect()
    }

    #[test]
    fn um_caminho_inteiro_passa_como_veio() {
        let caminho = inteiro("horta.pdf");
        assert_eq!(achar(&[&caminho]), [caminho]);
    }

    #[test]
    fn varios_de_uma_vez_na_ordem() {
        let (a, b, c) = (inteiro("um.pdf"), inteiro("dois.pdf"), inteiro("tres.pdf"));
        assert_eq!(achar(&[&a, &b, &c]), [a, b, c]);
    }

    #[test]
    fn nome_com_acento_e_espaco_fica_inteiro() {
        let caminho = inteiro("Relatório de João (versão 2).pdf");
        assert_eq!(achar(&[&caminho]), [caminho]);
    }

    #[test]
    fn opcao_nao_e_arquivo() {
        assert_eq!(achar(&["--flag", "-v", "horta.pdf", "--outra=1"]), [inteiro("horta.pdf")]);
    }

    #[test]
    fn depois_de_dois_tracos_tudo_e_arquivo() {
        assert_eq!(achar(&["--", "-rascunho.pdf", "--"]), [inteiro("-rascunho.pdf"), inteiro("--")]);
    }

    #[test]
    fn sem_argumento_ou_com_argumento_vazio_nao_ha_arquivo() {
        assert!(achar(&[]).is_empty());
        assert!(achar(&[""]).is_empty());
    }

    #[test]
    fn caminho_que_nao_existe_e_arquivo_que_nao_e_pdf_passam_para_a_pessoa_saber() {
        assert_eq!(achar(&["nao-existe.pdf", "foto.jpg", "sem-extensao"]), [inteiro("nao-existe.pdf"), inteiro("foto.jpg"), inteiro("sem-extensao")]);
    }

    #[cfg(windows)]
    #[test]
    fn caminhos_do_windows() {
        assert_eq!(achar(&[r"D:\a b\x.pdf", r"\\servidor\pasta\y.pdf"]), [r"D:\a b\x.pdf", r"\\servidor\pasta\y.pdf"]);
        // Sem a letra da unidade, vale a da pasta de onde o programa foi chamado.
        assert_eq!(achar(&[r"\z.pdf"]), [r"C:\z.pdf"]);
    }
}
