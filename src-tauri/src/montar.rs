//! Montar um PDF novo com páginas de outros (src/ponte/montar.ts). O trabalho é da caixa `oficina`, num processo só para
//! ele, como em imprimir.rs: a oficina que grava as anotações nunca espera.

use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Montagem, Oficina};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{Channel, Response};

/// Um trabalho da tela, que pode montar vários PDFs (Dividir). O mesmo processo serve a todos: ele não lê outra vez o
/// PDF que acabou de ler.
struct Trabalho {
    oficina: Oficina,
    parar: AtomicBool,
}

static ANDANDO: LazyLock<Mutex<HashMap<String, Arc<Trabalho>>>> = LazyLock::new(Mutex::default);

fn andando() -> MutexGuard<'static, HashMap<String, Arc<Trabalho>>> {
    ANDANDO.lock().unwrap_or_else(|e| e.into_inner())
}

/// O trabalho acabou, ou a pessoa desistiu no meio dele.
#[tauri::command]
pub async fn largar_montagem(id: String) {
    let largado = andando().remove(&id);
    if let Some(trabalho) = largado {
        trabalho.parar.store(true, Ordering::Relaxed);
    }
}

/// Devolve bytes, para o PDF não passar por JSON: o tamanho dos avisos (4 bytes), os avisos em JSON e, daí em diante, o
/// PDF. `ao_andar` recebe quantos dos PDFs já entraram.
#[tauri::command]
pub async fn montar_pdf(id: String, mut montagem: Montagem, ao_andar: Channel<usize>) -> Result<Response, Falha> {
    for fonte in &mut montagem.fontes {
        fonte.caminho = e_um_pdf(std::mem::take(&mut fonte.caminho).to_string_lossy().into_owned())?;
    }
    let novo = || Arc::new(Trabalho { oficina: Oficina::nova(std::env::current_exe().unwrap_or_default()), parar: AtomicBool::new(false) });
    let trabalho = andando().entry(id).or_insert_with(novo).clone();
    let (avisos, pdf) = em_outra_linha(move || {
        trabalho.oficina.montar(&montagem, &trabalho.parar, |n| {
            let _ = ao_andar.send(n);
        })
    })
    .await?;
    let avisos = serde_json::to_vec(&avisos).unwrap_or_default();
    let mut tudo = Vec::with_capacity(4 + avisos.len() + pdf.len());
    tudo.extend((avisos.len() as u32).to_le_bytes());
    tudo.extend(avisos);
    tudo.extend(pdf);
    Ok(Response::new(tudo))
}
