//! Imagens em PDF (src/ponte/imagens-em-pdf.ts). O trabalho é da caixa `oficina`, num processo só para cada PDF: a
//! oficina que grava as anotações não espera, e o processo leva a memória consigo quando acaba. O programa não grava
//! nada aqui: o PDF volta para a tela, que o salva como o de qualquer ferramenta.

use crate::imagens::e_uma_imagem;
use crate::oficina::em_outra_linha;
use leitor_oficina::{Falha, FolhaDeImagem, Motivo, Oficina};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{Channel, Response};

/// Os que estão sendo montados, e o aviso de parar de cada um.
static ANDANDO: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

fn andando() -> MutexGuard<'static, HashMap<String, Arc<AtomicBool>>> {
    ANDANDO.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
pub async fn cancelar_imagens_em_pdf(id: String) {
    if let Some(parar) = andando().get(&id) {
        parar.store(true, Ordering::Relaxed);
    }
}

/// Devolve os bytes do PDF. `ao_andar` recebe quantas imagens já entraram.
#[tauri::command]
pub async fn imagens_em_pdf(id: String, folhas: Vec<FolhaDeImagem>, ao_andar: Channel<usize>) -> Result<Response, Falha> {
    // A interface não pode pedir qualquer arquivo do computador.
    if folhas.iter().any(|f| !e_uma_imagem(&f.caminho)) {
        return Err(Falha::nova(Motivo::PedidoErrado, "não é uma imagem"));
    }
    let parar = Arc::new(AtomicBool::new(false));
    andando().insert(id.clone(), parar.clone());
    let pdf = em_outra_linha(move || {
        Oficina::nova(std::env::current_exe().unwrap_or_default()).imagens_em_pdf(folhas, &parar, |n| {
            // Se a tela sumiu, o trabalho segue e o resultado se perde.
            let _ = ao_andar.send(n);
        })
    })
    .await;
    andando().remove(&id);
    pdf.map(Response::new)
}
