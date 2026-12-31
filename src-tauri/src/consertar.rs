//! Consertar um PDF estragado (src/ponte/consertar.ts). Só na memória: quem salva é o molde das ferramentas.

use crate::diminuir::Trabalhos;
use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Motivo};
use std::sync::LazyLock;
use tauri::ipc::Response;

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

/// Num processo só para isto, que se fecha no fim. Devolve bytes, para o PDF não passar por JSON: o tamanho do que se diz
/// dele (4 bytes), isso em JSON e, se saiu um, o PDF.
#[tauri::command]
pub async fn consertar_pdf(id: String, caminho: String, senha: String, vistas: Option<u32>) -> Result<Response, Falha> {
    let caminho = e_um_pdf(caminho)?;
    let t = TRABALHOS.abrir(&id);
    let feito = em_outra_linha(move || t.oficina.consertar(&caminho, &senha, vistas, &t.parar)).await;
    TRABALHOS.largar(&id);
    let (deu, pdf) = feito?;
    let deu = serde_json::to_vec(&deu).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    Ok(Response::new([&(deu.len() as u32).to_le_bytes()[..], &deu, &pdf].concat()))
}

#[tauri::command]
pub async fn cancelar_conserto(id: String) {
    TRABALHOS.largar(&id);
}
