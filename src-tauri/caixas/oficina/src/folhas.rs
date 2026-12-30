//! Folhas em PDF: a interface monta cada página, no tamanho certo (src/conversor/word), e aqui elas se imprimem com o
//! navegador que já vem no Windows, o mesmo que desenha o programa (WebView2), sem janela. O documento da pessoa vem
//! inteiro no pedido e se serve da memória: a página não tem rede nem roda nada.

use crate::falha::{Falha, Motivo};
use crate::pdfium::motor;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[cfg(windows)]
mod navegador;

/// Uma parte da página: ela mesma (a primeira, sem nome), uma figura ou uma letra.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Parte {
    pub nome: String,
    /// "text/html", "image/png"…
    pub tipo: String,
    /// Quantos bytes, na ordem em que vêm no anexo.
    pub tamanho: usize,
}

/// `pasta`: vazia e só desta oficina; quem a criou a apaga. `paginas`: quantas têm de sair.
pub(crate) fn imprimir(pasta: &Path, paginas: usize, partes: Vec<Parte>, anexo: &[u8]) -> Result<Vec<u8>, Falha> {
    let mut resto = anexo;
    let mut prontas = Vec::with_capacity(partes.len());
    for p in partes {
        let Some((bytes, depois)) = resto.split_at_checked(p.tamanho) else {
            return Err(Falha::nova(Motivo::PedidoErrado, "faltam bytes nas partes"));
        };
        // O nome e o tipo entram num cabeçalho.
        if [&p.nome, &p.tipo].iter().any(|t| t.chars().any(|c| c.is_control())) {
            return Err(Falha::nova(Motivo::PedidoErrado, "o nome de uma parte não serve"));
        }
        prontas.push((p.nome, p.tipo, bytes));
        resto = depois;
    }
    let pdf = no_navegador(pasta, &prontas)?;
    let quantas = motor()?.abrir(&pdf, None)?.paginas();
    if quantas != paginas {
        return Err(Falha::nova(Motivo::Outro, format!("saíram {quantas} páginas, e eram {paginas}")));
    }
    Ok(pdf)
}

#[cfg(windows)]
fn no_navegador(pasta: &Path, partes: &[(String, String, &[u8])]) -> Result<Vec<u8>, Falha> {
    navegador::imprimir(pasta, partes).map_err(|e| Falha::nova(Motivo::Outro, format!("o navegador não imprimiu: {e}")))
}

#[cfg(not(windows))]
fn no_navegador(_: &Path, _: &[(String, String, &[u8])]) -> Result<Vec<u8>, Falha> {
    Err(Falha::nova(Motivo::Outro, "só se imprime no Windows"))
}
