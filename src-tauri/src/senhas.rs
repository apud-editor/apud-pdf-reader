//! Colocar e tirar a senha (src/ponte/senhas.ts). As senhas passam por aqui sem parar: não se guardam, não se escrevem
//! em registro nenhum, e nenhum erro as repete.

use crate::diminuir::Trabalhos;
use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Oficina};
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::LazyLock;
use tauri::ipc::Response;

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

/// Num processo só para isto, que se fecha no fim.
async fn arquivo_novo(
    id: String,
    caminho: String,
    fazer: impl FnOnce(&Oficina, &Path, &AtomicBool) -> Result<Vec<u8>, Falha> + Send + 'static,
) -> Result<Response, Falha> {
    let caminho = e_um_pdf(caminho)?;
    let t = TRABALHOS.abrir(&id);
    let feito = em_outra_linha(move || fazer(&t.oficina, &caminho, &t.parar)).await;
    TRABALHOS.largar(&id);
    feito.map(Response::new)
}

#[tauri::command]
pub async fn cancelar_senha(id: String) {
    TRABALHOS.largar(&id);
}

#[tauri::command]
pub async fn colocar_senha(id: String, caminho: String, senha: String, nova: String) -> Result<Response, Falha> {
    arquivo_novo(id, caminho, move |o, c, parar| o.colocar_senha(c, &senha, &nova, parar)).await
}

#[tauri::command]
pub async fn tirar_senha(id: String, caminho: String, senha: String) -> Result<Response, Falha> {
    arquivo_novo(id, caminho, move |o, c, parar| o.tirar_senha(c, &senha, parar)).await
}
