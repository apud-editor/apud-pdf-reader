//! Ler as imagens que a pessoa escolheu para uma ferramenta.

use std::path::Path;
use tauri::ipc::Response;

/// Os mesmos de `IMAGENS`, em src/ponte/escolher.ts: o que o programa sabe desenhar.
const TIPOS: [&str; 5] = ["jpg", "jpeg", "png", "webp", "bmp"];

pub(crate) fn e_uma_imagem(caminho: &Path) -> bool {
    caminho.is_absolute() && caminho.extension().is_some_and(|e| TIPOS.iter().any(|t| e.eq_ignore_ascii_case(t)))
}

/// Devolve os bytes. Só lê imagem: a interface não pode pedir qualquer arquivo do computador.
#[tauri::command]
pub async fn ler_imagem(caminho: String) -> Result<Response, String> {
    let e_imagem = Path::new(&caminho).extension().is_some_and(|e| TIPOS.iter().any(|t| e.eq_ignore_ascii_case(t)));
    if !e_imagem {
        return Err("nao-e-imagem".into());
    }
    match std::fs::read(&caminho) {
        Ok(bytes) => Ok(Response::new(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err("sumiu".into()),
        Err(e) => Err(e.to_string()),
    }
}
