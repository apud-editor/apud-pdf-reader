//! As pastas do Início (src/ponte/pastas.ts). O trabalho com o disco é de `pastas/disco.rs`; aqui ficam os comandos.
//!
//! A interface não diz ao programa que pasta juntar: ela pede a janela do Windows, e só o que a pessoa escolhe ali entra
//! na lista. Pedir para listar qualquer outra é recusado.

pub(crate) mod assinado;
pub(crate) mod disco;

use disco::{Escolhidas, Pdf, Recusa, LIMITES};
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

/// Um PDF maior que isto fica sem capa e só se acha pelo nome: lê-lo inteiro para uma miniatura pesaria demais.
const MAIOR_LEITURA: u64 = 200 * 1024 * 1024;

#[derive(serde::Serialize)]
pub struct Ficha {
    caminho: String,
    nome: String,
    tamanho: u64,
    mudou: u64,
    #[serde(rename = "naNuvem")]
    na_nuvem: bool,
}

impl From<Pdf> for Ficha {
    fn from(p: Pdf) -> Self {
        Ficha { caminho: p.caminho, nome: p.nome, tamanho: p.tamanho, mudou: p.mudou, na_nuvem: p.na_nuvem }
    }
}

#[derive(serde::Serialize)]
pub struct Listagem {
    pdfs: Vec<Ficha>,
    cortada: bool,
}

/// Fora da linha principal, que não pode parar enquanto o disco (ou um disco da rede que não responde) trabalha.
async fn no_disco<T: Send + 'static>(faz: impl FnOnce() -> Result<T, Recusa> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(faz).await.unwrap_or(Err(Recusa::Outro)).map_err(|r| r.palavra().into())
}

async fn com_as_escolhidas<T: Send + 'static>(
    app: AppHandle,
    faz: impl FnOnce(&Escolhidas) -> Result<T, Recusa> + Send + 'static,
) -> Result<T, String> {
    /// Uma mudança por vez na lista.
    static VEZ: Mutex<()> = Mutex::new(());
    let arquivo = app.path().app_data_dir().map_err(|e| e.to_string())?.join("pastas.txt");
    no_disco(move || {
        let _vez = VEZ.lock().unwrap_or_else(PoisonError::into_inner);
        faz(&Escolhidas::em(arquivo))
    })
    .await
}

#[tauri::command]
pub async fn pastas_escolhidas(app: AppHandle) -> Result<Vec<String>, String> {
    com_as_escolhidas(app, |e| Ok(e.ler()?)).await
}

/// Abre a janela do Windows e junta a pasta escolhida. Nulo se a pessoa desistiu.
#[tauri::command]
pub async fn escolher_pasta(app: AppHandle, janela: WebviewWindow) -> Result<Option<String>, String> {
    let dialogo = app.dialog().file().set_parent(&janela);
    let escolhida = tauri::async_runtime::spawn_blocking(move || dialogo.blocking_pick_folder()).await.map_err(|e| e.to_string())?;
    let Some(pasta) = escolhida.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    com_as_escolhidas(app, move |e| e.juntar(&pasta)).await.map(Some)
}

#[tauri::command]
pub async fn tirar_pasta(app: AppHandle, caminho: String) -> Result<(), String> {
    com_as_escolhidas(app, move |e| e.tirar(&caminho)).await
}

#[tauri::command]
pub async fn listar_pasta(app: AppHandle, caminho: String) -> Result<Listagem, String> {
    let pasta = com_as_escolhidas(app, move |e| e.conferir(&caminho)).await?;
    // Já sem a vez: uma pasta demorada não segura as outras.
    no_disco(move || disco::listar(&pasta, LIMITES)).await.map(|l| Listagem {
        pdfs: l.pdfs.into_iter().map(Ficha::from).collect(),
        cortada: l.cortada,
    })
}

/// De um PDF que a pessoa já abriu, em qualquer lugar: o tamanho, a data e se está só na nuvem.
#[tauri::command]
pub async fn ficha_do_pdf(caminho: String) -> Result<Ficha, String> {
    no_disco(move || disco::ficha(Path::new(&caminho))).await.map(Ficha::from)
}

/// Os bytes, para a capa e para a busca. Recusa o que está só na nuvem, em vez de fazer o Windows baixar.
#[tauri::command]
pub async fn ler_pdf_sem_baixar(caminho: String) -> Result<Response, String> {
    no_disco(move || disco::ler_sem_baixar(Path::new(&caminho), MAIOR_LEITURA)).await.map(Response::new)
}
