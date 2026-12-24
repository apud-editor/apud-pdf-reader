//! O endereço da tela de aplicativos padrão do Windows. Só usa a biblioteca do próprio Rust, para os testes rodarem
//! sozinhos: `node scripts/testar-rust.mjs src-tauri/src/leitor_padrao/endereco.rs`.
//!
//! Nos Windows que aceitam, a tela já abre na página deste programa. A lista é a da Microsoft ("Launch the Default Apps
//! settings page"): Windows 11 23H2 ou mais novo, e 21H2 e 22H2 com a atualização de abril de 2023. Ela não diz o que os
//! outros fazem com o nome no endereço: neles, abre-se a tela geral.

const TELA: &str = "ms-settings:defaultapps";

/// O número do Windows: a versão e a atualização dela (22631.3007).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Windows {
    pub versao: u32,
    pub atualizacao: u32,
}

/// `programa`: o nome que o instalador escreveu em `RegisteredApplications`.
pub fn endereco(windows: Option<Windows>, programa: &str) -> String {
    if windows.is_some_and(abre_na_pagina_do_programa) {
        format!("{TELA}?registeredAppUser={}", codificar(programa))
    } else {
        TELA.into()
    }
}

fn abre_na_pagina_do_programa(w: Windows) -> bool {
    match w.versao {
        22000 => w.atualizacao >= 1817,
        22621 => w.atualizacao >= 1555,
        v => v >= 22631,
    }
}

/// Só letras sem acento, números e `-._~` passam como estão.
fn codificar(texto: &str) -> String {
    texto
        .bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => char::from(b).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    const NOME: &str = "Apud PDF Reader";
    const COM_NOME: &str = "ms-settings:defaultapps?registeredAppUser=Apud%20PDF%20Reader";

    fn no(versao: u32, atualizacao: u32) -> String {
        endereco(Some(Windows { versao, atualizacao }), NOME)
    }

    #[test]
    fn os_que_aceitam_abrem_na_pagina_do_programa() {
        for (versao, atualizacao) in [(22000, 1817), (22000, 3260), (22621, 1555), (22631, 0), (26100, 1), (30000, 0)] {
            assert_eq!(no(versao, atualizacao), COM_NOME, "{versao}.{atualizacao}");
        }
    }

    #[test]
    fn os_outros_abrem_a_tela_geral() {
        for (versao, atualizacao) in [(10240, 0), (19045, 9999), (22000, 1816), (22621, 1554), (22623, 9999)] {
            assert_eq!(no(versao, atualizacao), TELA, "{versao}.{atualizacao}");
        }
    }

    #[test]
    fn sem_saber_qual_e_o_windows_abre_a_tela_geral() {
        assert_eq!(endereco(None, NOME), TELA);
    }

    #[test]
    fn o_nome_nao_consegue_mudar_o_endereco() {
        assert_eq!(codificar("a&b=c?d#e/é"), "a%26b%3Dc%3Fd%23e%2F%C3%A9");
    }
}
