//! Converter em PDF/A (src/ponte/pdf-a.ts). Só na memória: quem salva é o molde das ferramentas.

use crate::diminuir::Trabalhos;
use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Motivo};
use std::sync::LazyLock;
use tauri::ipc::{Channel, Response};

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

/// Num processo só para isto, que se fecha no fim. `ao_andar` recebe quanto já foi, de 0 a 1. Devolve bytes, para o PDF
/// não passar por JSON: o tamanho do que se diz dele (4 bytes), isso em JSON e, se saiu um, o PDF.
#[tauri::command]
pub async fn converter_em_pdf_a(id: String, caminho: String, senha: String, ao_andar: Channel<f64>) -> Result<Response, Falha> {
    let caminho = e_um_pdf(caminho)?;
    let t = TRABALHOS.abrir(&id);
    let feito = em_outra_linha(move || t.oficina.em_pdf_a(&caminho, &senha, &t.parar, |foi| drop(ao_andar.send(foi)))).await;
    TRABALHOS.largar(&id);
    let (dito, pdf) = feito?;
    let dito = serde_json::to_vec(&dito).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    Ok(Response::new([&(dito.len() as u32).to_le_bytes()[..], &dito, &pdf].concat()))
}

#[tauri::command]
pub async fn cancelar_pdf_a(id: String) {
    TRABALHOS.largar(&id);
}
