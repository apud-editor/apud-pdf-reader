//! Pôr o texto reconhecido num PDF escaneado (src/ponte/reconhecido.ts), num processo só para isto, que se fecha no fim.

use crate::diminuir::Trabalhos;
use leitor_oficina::{envelope, Falha, Motivo, PaginaLida};
use std::sync::LazyLock;
use tauri::ipc::{InvokeBody, Request, Response};

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

#[derive(serde::Deserialize)]
struct Pedido {
    id: String,
    senha: String,
    paginas: Vec<PaginaLida>,
}

/// O pedido e o PDF em que se leu vêm num [`envelope`]. Volta o PDF novo.
#[tauri::command(async)]
pub fn por_texto(request: Request<'_>) -> Result<Response, Falha> {
    let errado = || Falha::nova(Motivo::PedidoErrado, "a carta não se entende");
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (p, pdf): (Pedido, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let t = TRABALHOS.abrir(&p.id);
    let feito = t.oficina.por_texto(pdf, &p.senha, p.paginas, &t.parar);
    TRABALHOS.largar(&p.id);
    feito.map(Response::new)
}

#[tauri::command]
pub async fn cancelar_texto(id: String) {
    TRABALHOS.largar(&id);
}
