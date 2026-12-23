//! Ler o PDF que a pessoa escolheu.

use std::path::Path;
use tauri::ipc::Response;

/// Devolve os bytes, sem passar por JSON. Só lê PDF: a interface não pode pedir qualquer arquivo do computador.
#[tauri::command]
pub async fn ler_arquivo(caminho: String) -> Result<Response, String> {
    let e_pdf = Path::new(&caminho).extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !e_pdf {
        return Err("nao-e-pdf".into());
    }
    match std::fs::read(&caminho) {
        Ok(bytes) => Ok(Response::new(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err("sumiu".into()),
        Err(e) => Err(e.to_string()),
    }
}
