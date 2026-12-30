//! As anotações no PDF. O trabalho é da caixa `oficina`, em outro processo; aqui ficam só os comandos da interface
//! (src/ponte/oficina.ts).

use leitor_oficina::{Aberto, Falha, Motivo, Mudanca, Oficina, Verificado};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::ipc::Response;

/// O outro processo é este mesmo programa, chamado de um jeito que não abre janela (main.rs).
fn oficina() -> &'static Oficina {
    static OFICINA: OnceLock<Oficina> = OnceLock::new();
    OFICINA.get_or_init(uma_oficina)
}

/// Outra, só para um pedido: o que demora ou pode cair não segura a das anotações. O processo se fecha com ela.
pub(crate) fn uma_oficina() -> Oficina {
    Oficina::nova(std::env::current_exe().unwrap_or_default())
}

/// A interface não pode pedir qualquer arquivo do computador.
pub(crate) fn e_um_pdf(caminho: String) -> Result<PathBuf, Falha> {
    let caminho = PathBuf::from(caminho);
    if !caminho.is_absolute() || !caminho.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
        return Err(Falha::nova(Motivo::PedidoErrado, "não é um PDF"));
    }
    Ok(caminho)
}

/// Fora da linha principal, que não pode parar enquanto o disco trabalha.
pub(crate) async fn em_outra_linha<T: Send + 'static>(trabalho: impl FnOnce() -> Result<T, Falha> + Send + 'static) -> Result<T, Falha> {
    let trabalho = move || {
        let _andando = crate::atualizacao::trabalho();
        trabalho()
    };
    tauri::async_runtime::spawn_blocking(trabalho).await.unwrap_or_else(|e| Err(Falha::nova(Motivo::Outro, e.to_string())))
}

async fn com_a_oficina<T: Send + 'static>(
    caminho: String,
    pedido: impl FnOnce(&Oficina, &Path) -> Result<T, Falha> + Send + 'static,
) -> Result<T, Falha> {
    let caminho = e_um_pdf(caminho)?;
    em_outra_linha(move || pedido(oficina(), &caminho)).await
}

#[tauri::command]
pub async fn gravar_anotacoes(caminho: String, senha: String, marca: String, mudancas: Vec<Mudanca>) -> Result<String, Falha> {
    com_a_oficina(caminho, move |o, c| o.gravar(c, &senha, &marca, mudancas)).await
}

#[tauri::command]
pub async fn ler_anotacoes(caminho: String, senha: String) -> Result<Aberto, Falha> {
    com_a_oficina(caminho, move |o, c| o.ler(c, &senha)).await
}

/// Devolve bytes, para o PDF não passar por JSON: quantas páginas se perderam, o número de cada uma (4 bytes cada) e,
/// daí em diante, o PDF.
#[tauri::command]
pub async fn remontar_pdf(caminho: String, senha: String) -> Result<Response, Falha> {
    let r = com_a_oficina(caminho, move |o, c| o.remontar(c, &senha)).await?;
    let numeros = std::iter::once(r.perdidas.len() as u32).chain(r.perdidas).flat_map(u32::to_le_bytes);
    Ok(Response::new(numeros.chain(r.pdf).collect::<Vec<u8>>()))
}

/// Quem assinou o PDF, e se ele mudou depois. Sem internet, e sem mexer nele.
#[tauri::command]
pub async fn verificar_assinaturas(caminho: String, senha: String) -> Result<Verificado, Falha> {
    com_a_oficina(caminho, move |_, c| uma_oficina().verificar(c, &senha)).await
}
