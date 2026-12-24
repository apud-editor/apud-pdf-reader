//! O PDF que mudou de pasta (src/ponte/mudou-de-pasta.ts). A procura é de `pastas/procura.rs`; aqui fica o comando.

use crate::pastas::{disco, pastas_escolhidas, Ficha};
use leitor_guarda::Marca;
use std::path::PathBuf;
use tauri::AppHandle;

#[derive(serde::Serialize, Default)]
pub struct Achados {
    certeza: bool,
    pdfs: Vec<Ficha>,
}

/// Onde pode estar o PDF que estava em `caminho`. A `marca` é a de quando ele se abriu ou se gravou pela última vez.
#[tauri::command]
pub async fn procurar_pdf(app: AppHandle, caminho: String, marca: Option<String>) -> Result<Achados, String> {
    let de = PathBuf::from(caminho);
    if !de.is_absolute() {
        return Ok(Achados::default());
    }
    // Sem a lista das pastas, ainda há a vizinhança.
    let escolhidas: Vec<_> = pastas_escolhidas(app).await.unwrap_or_default().into_iter().map(PathBuf::from).collect();
    let marca = marca.and_then(|m| m.parse::<Marca>().ok());
    let tamanho = marca.as_ref().and_then(|m| m.to_string().split('-').next()?.parse().ok());
    tauri::async_runtime::spawn_blocking(move || {
        let igual = |p: &std::path::Path| disco::ler_sem_baixar(p, tamanho.unwrap_or(0)).is_ok_and(|b| Some(Marca::de(&b)) == marca);
        let disco::procura::Achados { certeza, pdfs } = disco::procura::procurar(&de, tamanho, &escolhidas, igual);
        Achados { certeza, pdfs: pdfs.into_iter().map(Ficha::from).collect() }
    })
    .await
    .map_err(|e| e.to_string())
}
