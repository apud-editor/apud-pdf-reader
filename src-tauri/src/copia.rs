//! "Salvar uma cópia…" (src/ponte/copia.ts). Quem faz o PDF novo é a caixa `oficina`, num processo só para isto: gravar
//! um grifo nunca espera. Aqui nada se grava: a cópia volta pronta para a interface, que a confere no PDF.js e a salva
//! como arquivo novo (salvar.rs).

use crate::oficina::e_um_pdf;
use leitor_oficina::{envelope, Aberto, Falha, Fonte, Levar, Motivo, Mudanca, Oficina};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{InvokeBody, Request, Response};

static ANDANDO: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

fn andando() -> MutexGuard<'static, HashMap<String, Arc<AtomicBool>>> {
    ANDANDO.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
pub async fn cancelar_copia(id: String) {
    if let Some(parar) = andando().get(&id) {
        parar.store(true, Ordering::Relaxed);
    }
}

fn uma_oficina() -> Oficina {
    Oficina::nova(std::env::current_exe().unwrap_or_default())
}

fn errado() -> Falha {
    Falha::nova(Motivo::PedidoErrado, "a carta não se entende")
}

#[derive(serde::Deserialize)]
struct Senha {
    senha: String,
}

/// As anotações de um PDF remontado, que não está no disco.
#[tauri::command(async)]
pub fn ler_da_memoria(request: Request<'_>) -> Result<Aberto, Falha> {
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (Senha { senha }, pdf) = envelope::abrir(corpo).ok_or_else(errado)?;
    uma_oficina().ler_da_memoria(pdf, &senha)
}

#[derive(serde::Deserialize)]
struct Pedido {
    id: String,
    caminho: String,
    senha: String,
    /// A do arquivo como o leitor o conhece.
    marca: Option<String>,
    levar: Levar,
    faltam: Vec<Mudanca>,
}

/// O pedido e a resposta vêm num [`envelope`]. Na ida, o PDF só vem quando a cópia sai do que o leitor tem na memória.
#[tauri::command(async)]
pub fn montar_copia(request: Request<'_>) -> Result<Response, Falha> {
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (p, pdf): (Pedido, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let caminho = e_um_pdf(p.caminho)?;
    let de = if pdf.is_empty() { Fonte::Disco { caminho: &caminho, marca: p.marca.as_deref() } } else { Fonte::Memoria(pdf) };
    let parar = Arc::new(AtomicBool::new(false));
    andando().insert(p.id.clone(), parar.clone());
    let pronta = uma_oficina().copiar(de, &p.senha, p.levar, p.faltam, &parar);
    andando().remove(&p.id);
    pronta.map(|(carta, pdf)| Response::new(envelope::fechar(&carta, &pdf)))
}
