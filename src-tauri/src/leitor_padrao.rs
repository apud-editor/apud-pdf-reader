//! O leitor de PDF padrão do Windows: se já é este programa, e a tela do Windows em que a pessoa escolhe.
//!
//! O programa só pergunta e abre a tela. Nunca muda o padrão nem escreve no registro: quem escolhe é a pessoa, e quem
//! apresenta o programa ao Windows é o instalador (windows/instalador.nsh).

#[cfg_attr(not(windows), allow(dead_code))]
mod endereco;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

#[derive(serde::Serialize)]
#[serde(rename_all = "kebab-case")]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Situacao {
    Sim,
    Nao,
    /// O instalador não passou por aqui: o Windows não tem este programa na lista dele.
    SemInstalador,
}

#[tauri::command]
pub async fn leitor_padrao(app: AppHandle) -> Result<Situacao, String> {
    let nome = nome(&app);
    // O Windows às vezes demora a responder, e a janela não espera.
    tauri::async_runtime::spawn_blocking(move || sistema::situacao(&nome)).await.map_err(|e| e.to_string())
}

/// Abre a tela do Windows. O endereço se monta aqui: a interface não tem licença para abrir outros.
#[tauri::command]
pub fn escolher_leitor_padrao(app: AppHandle) -> Result<(), String> {
    let onde = endereco::endereco(sistema::windows(), &nome(&app));
    app.opener().open_url(onde, None::<&str>).map_err(|e| e.to_string())
}

/// O mesmo `PRODUCTNAME` do instalador.
fn nome(app: &AppHandle) -> String {
    app.config().product_name.clone().unwrap_or_default()
}

#[cfg(windows)]
mod sistema {
    use super::{endereco::Windows, Situacao};
    use std::ffi::c_void;
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};
    use windows::Win32::UI::Shell::{ApplicationAssociationRegistration, IApplicationAssociationRegistration, AL_EFFECTIVE, AT_FILEEXTENSION};

    /// O `PDF_PROGID` do instalador: como o Windows chama "um PDF aberto por este programa".
    const PDF_NOSSO: &str = "ApudPDFReader.pdf";
    const DO_WINDOWS: PCWSTR = w!(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion");

    pub fn situacao(nome: &str) -> Situacao {
        if !registrado(nome) {
            return Situacao::SemInstalador;
        }
        match quem_abre_pdf() {
            Ok(quem) if quem.eq_ignore_ascii_case(PDF_NOSSO) => Situacao::Sim,
            // Um computador em que ninguém abre PDF também responde com erro.
            _ => Situacao::Nao,
        }
    }

    fn registrado(nome: &str) -> bool {
        // SAFETY: os textos vivem até o fim da chamada, que só diz se o valor existe.
        unsafe { RegGetValueW(HKEY_CURRENT_USER, w!(r"Software\RegisteredApplications"), &HSTRING::from(nome), RRF_RT_REG_SZ, None, None, None) }.is_ok()
    }

    fn quem_abre_pdf() -> windows::core::Result<String> {
        // SAFETY: a conversa com o Windows começa e acaba nesta linha de trabalho, e o texto que ele devolve é nosso para
        // soltar. `padroes` se solta antes de a conversa acabar.
        unsafe {
            // Recusa quando outra tarefa já a começou nesta linha: aí serve a dela, e não é nossa para acabar.
            let comecou = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let quem = (|| {
                let padroes: IApplicationAssociationRegistration = CoCreateInstance(&ApplicationAssociationRegistration, None, CLSCTX_INPROC_SERVER)?;
                let texto = padroes.QueryCurrentDefault(w!(".pdf"), AT_FILEEXTENSION, AL_EFFECTIVE)?;
                let quem = texto.to_string();
                CoTaskMemFree(Some(texto.0 as *const c_void));
                Ok(quem?)
            })();
            if comecou {
                CoUninitialize();
            }
            quem
        }
    }

    pub fn windows() -> Option<Windows> {
        let mut letras = [0u16; 16];
        let mut tamanho = size_of_val(&letras) as u32;
        // SAFETY: o tamanho dito é o do lugar em que o Windows escreve, nos dois casos.
        unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, DO_WINDOWS, w!("CurrentBuildNumber"), RRF_RT_REG_SZ, None, Some(letras.as_mut_ptr().cast()), Some(&mut tamanho)) }.ok().ok()?;
        let texto = String::from_utf16_lossy(&letras);
        let versao = texto.trim_end_matches('\0').parse().ok()?;

        let mut atualizacao = 0u32;
        let mut tamanho = size_of::<u32>() as u32;
        // Sem este número, vale 0: abre-se a tela geral.
        let _ = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, DO_WINDOWS, w!("UBR"), RRF_RT_REG_DWORD, None, Some((&raw mut atualizacao).cast()), Some(&mut tamanho)) };
        Some(Windows { versao, atualizacao })
    }
}

/// Fora do Windows o programa só se monta para provar: não há o que perguntar.
#[cfg(not(windows))]
mod sistema {
    use super::{endereco::Windows, Situacao};

    pub fn situacao(_: &str) -> Situacao {
        Situacao::SemInstalador
    }
    pub fn windows() -> Option<Windows> {
        None
    }
}
