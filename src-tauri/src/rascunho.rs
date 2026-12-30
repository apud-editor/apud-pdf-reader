//! O que a pessoa fez num PDF e ainda não mandou salvar (src/ponte/rascunho.ts). Fica na pasta de dados do programa, e
//! nunca na do PDF. Como se grava, se cifra e se acha é da caixa `guarda`.

use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_guarda as guarda;
use leitor_oficina::{envelope, Falha, Motivo};
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

pub(crate) fn pasta_do_programa(app: &AppHandle, nome: &str) -> Result<PathBuf, Falha> {
    let dados = app.path().app_local_data_dir().map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    Ok(dados.join(nome))
}

fn pasta(app: &AppHandle) -> Result<PathBuf, Falha> {
    pasta_do_programa(app, "rascunhos")
}

/// Ao abrir o programa: o que uma queda deixou pela metade sai.
pub fn varrer(app: &AppHandle) {
    if let Ok(pasta) = pasta(app) {
        guarda::varrer_rascunhos(&pasta);
    }
}

#[derive(serde::Deserialize)]
struct Pedido {
    caminho: String,
    marca: String,
    /// O PDF tem senha: ou se guarda cifrado, ou não se guarda.
    so_cifrado: bool,
}

/// O pedido vem num [`envelope`], com o rascunho no lugar do PDF. Devolve se ficou guardado.
#[tauri::command(async)]
pub fn guardar_rascunho(app: AppHandle, request: Request<'_>) -> Result<bool, Falha> {
    let errado = || Falha::nova(Motivo::PedidoErrado, "a carta não se entende");
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (p, conteudo): (Pedido, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let _andando = crate::atualizacao::trabalho();
    Ok(guarda::guardar_rascunho(&pasta(&app)?, &p.caminho, &p.marca, conteudo, p.so_cifrado)?)
}

/// Vazio quando não há.
#[tauri::command]
pub async fn achar_rascunho(app: AppHandle, caminho: String, marca: String) -> Result<Response, Falha> {
    let pasta = pasta(&app)?;
    let achado = em_outra_linha(move || Ok(guarda::achar_rascunho(&pasta, &caminho, &marca))).await?;
    Ok(Response::new(achado.unwrap_or_default()))
}

#[tauri::command]
pub async fn apagar_rascunho(app: AppHandle, caminho: String) -> Result<(), Falha> {
    let pasta = pasta(&app)?;
    em_outra_linha(move || Ok(guarda::apagar_rascunho(&pasta, &caminho)?)).await
}

/// Para avisar já na primeira marcação que o PDF não aceita mudanças, sem mudar nada nele.
#[tauri::command]
pub async fn aceita_mudancas(caminho: String) -> Result<(), Falha> {
    let caminho = e_um_pdf(caminho)?;
    em_outra_linha(move || Ok(guarda::aceita_mudancas(&caminho)?)).await
}
