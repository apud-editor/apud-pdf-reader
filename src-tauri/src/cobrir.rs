//! Cobrir dados (src/ponte/cobrir.ts). Cada PDF tem um processo só para ele, como em Diminuir: a pessoa escolhe o que
//! cobrir com o arquivo já aberto nele, e a oficina que grava as anotações não espera.

use crate::diminuir::Trabalhos;
use crate::oficina::em_outra_linha;
use leitor_oficina::cobrir::Trecho;
use leitor_oficina::{envelope, Falha, Motivo};
use std::sync::LazyLock;
use tauri::ipc::{Channel, InvokeBody, Request, Response};

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

#[derive(serde::Deserialize)]
struct Abrir {
    id: String,
    senha: String,
}

/// O pedido e o PDF que a pessoa vê vêm num [`envelope`]. Devolve quantas páginas tem. Os outros comandos usam o mesmo `id`.
#[tauri::command(async)]
pub fn abrir_para_cobrir(request: Request<'_>) -> Result<usize, Falha> {
    let errado = || Falha::nova(Motivo::PedidoErrado, "a carta não se entende");
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (a, pdf): (Abrir, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let t = TRABALHOS.abrir(&a.id);
    t.oficina.abrir_para_cobrir(pdf, &a.senha, &t.parar)
}

/// A primeira página que faltou (4 bytes) e as letras das que vieram, na forma de `leitor_oficina::cobrir::letras`.
#[tauri::command]
pub async fn letras_para_cobrir(id: String, de: usize) -> Result<Response, Falha> {
    let t = TRABALHOS.achar(&id)?;
    let (ate, letras) = em_outra_linha(move || t.oficina.letras_para_cobrir(de, &t.parar)).await?;
    Ok(Response::new([&(ate as u32).to_le_bytes()[..], &letras].concat()))
}

/// Devolve bytes, para o PDF não passar por JSON: o tamanho do resumo (4 bytes), o resumo em JSON e o PDF.
#[tauri::command]
pub async fn cobrir_pdf(id: String, trechos: Vec<Trecho>, ao_andar: Channel<f64>) -> Result<Response, Falha> {
    let t = TRABALHOS.achar(&id)?;
    let (resumo, pdf) = em_outra_linha(move || t.oficina.cobrir(trechos, &t.parar, |foi| drop(ao_andar.send(foi)))).await?;
    let resumo = serde_json::to_vec(&resumo).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    Ok(Response::new([&(resumo.len() as u32).to_le_bytes()[..], &resumo, &pdf].concat()))
}

/// Para o que estiver andando e devolve a memória.
#[tauri::command]
pub async fn largar_cobrir(id: String) {
    TRABALHOS.largar(&id);
}
