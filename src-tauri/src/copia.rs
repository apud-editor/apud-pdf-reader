//! "Salvar uma cópia…" (src/ponte/copia.ts). Quem faz o PDF novo é a caixa `oficina`, num processo só para isto: gravar
//! um grifo nunca espera. A cópia volta pronta para a interface, que a confere no PDF.js e a salva como arquivo novo
//! (salvar.rs).
//!
//! A cópia de passagem é a mesma, para as ferramentas e a impressão: o PDF como a pessoa o vê, com o que ela ainda não
//! salvou, num arquivo da pasta do programa que se apaga assim que o trabalho acaba (src/ponte/como-na-tela.ts).

use crate::oficina::{e_um_pdf, em_outra_linha};
use crate::rascunho::pasta_do_programa;
use leitor_oficina::{envelope, Aberto, Copiado, Falha, Fonte, Levar, Motivo, Mudanca, Oficina};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::AppHandle;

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

/// O pedido vem num [`envelope`]. O PDF só vem nele quando a cópia sai do que o leitor tem na memória.
fn montar(request: &Request<'_>) -> Result<(Copiado, Vec<u8>), Falha> {
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (p, pdf): (Pedido, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let caminho = e_um_pdf(p.caminho)?;
    let de = if pdf.is_empty() { Fonte::Disco { caminho: &caminho, marca: p.marca.as_deref() } } else { Fonte::Memoria(pdf) };
    let parar = Arc::new(AtomicBool::new(false));
    andando().insert(p.id.clone(), parar.clone());
    let pronta = uma_oficina().copiar(de, &p.senha, p.levar, p.faltam, &parar);
    andando().remove(&p.id);
    pronta
}

/// A resposta também vem num [`envelope`].
#[tauri::command(async)]
pub fn montar_copia(request: Request<'_>) -> Result<Response, Falha> {
    montar(&request).map(|(carta, pdf)| Response::new(envelope::fechar(&carta, &pdf)))
}

fn passagem(app: &AppHandle) -> Result<PathBuf, Falha> {
    pasta_do_programa(app, "passagem")
}

#[derive(serde::Serialize)]
pub struct DePassagem {
    caminho: PathBuf,
    #[serde(flatten)]
    copiado: Copiado,
}

/// O mesmo pedido de `montar_copia`. O PDF fica na pasta do programa até `largar_passagem`.
#[tauri::command(async)]
pub fn copia_de_passagem(app: AppHandle, request: Request<'_>) -> Result<DePassagem, Falha> {
    let pasta = passagem(&app)?;
    let (copiado, pdf) = montar(&request)?;
    let _andando = crate::atualizacao::trabalho();
    std::fs::create_dir_all(&pasta).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    static VEZ: AtomicU32 = AtomicU32::new(0);
    // O nome é nosso, e a pasta foi esvaziada ao abrir o programa.
    let caminho = pasta.join(format!("{}-{}.pdf", std::process::id(), VEZ.fetch_add(1, Ordering::Relaxed)));
    leitor_guarda::criar(&caminho, &pdf)?;
    Ok(DePassagem { caminho, copiado })
}

/// Só apaga o que está na pasta das cópias de passagem.
#[tauri::command]
pub async fn largar_passagem(app: AppHandle, caminho: PathBuf) -> Result<(), Falha> {
    let pasta = passagem(&app)?;
    let daqui = caminho.parent() == Some(pasta.as_path()) && caminho.extension().is_some_and(|e| e == "pdf");
    if !daqui {
        return Err(errado());
    }
    em_outra_linha(move || Ok(leitor_guarda::apagar_o_nosso(&caminho)?)).await
}

/// Ao abrir e ao fechar o programa: o que uma queda deixou, ou um trabalho cortado no meio, sai.
pub fn varrer_passagem(app: &AppHandle) {
    if let Ok(pasta) = passagem(app) {
        let _ = std::fs::remove_dir_all(pasta);
    }
}
