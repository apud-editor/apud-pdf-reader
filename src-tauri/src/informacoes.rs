//! O que só o disco sabe de um PDF (src/ponte/informacoes.ts).

use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Motivo};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize)]
pub struct DadosDoArquivo {
    bytes: u64,
    /// Em milissegundos, como o JavaScript conta. `None`: o disco não sabe.
    criado: Option<u64>,
    mudado: Option<u64>,
}

fn em_milissegundos(quando: std::io::Result<SystemTime>) -> Option<u64> {
    Some(quando.ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

#[tauri::command]
pub async fn dados_do_arquivo(caminho: String) -> Result<DadosDoArquivo, Falha> {
    let caminho = e_um_pdf(caminho)?;
    em_outra_linha(move || {
        let m = std::fs::metadata(&caminho).map_err(|e| Falha::nova(Motivo::Sumiu, e.to_string()))?;
        Ok(DadosDoArquivo { bytes: m.len(), criado: em_milissegundos(m.created()), mudado: em_milissegundos(m.modified()) })
    })
    .await
}
