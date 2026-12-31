//! Cobrir dados: uma cópia em que o que foi coberto não existe mais, em lugar nenhum do arquivo.

#[cfg(test)]
mod ataque;
mod conferencia;
mod dado;
pub(crate) mod desenho;
mod enxuto;
mod faxina;
pub(crate) mod fechar;
pub(crate) mod figuras;
pub(crate) mod fontes;
pub(crate) mod foto;
pub(crate) mod geometria;
mod leitura;
pub(crate) mod letra;
pub(crate) mod limpo;
mod linhas;
pub(crate) mod mapa;
pub(crate) mod pagina;
#[cfg(test)]
mod provas;
mod recortes;
pub(crate) mod tipo1;
mod trabalho;
mod tracos;

pub use trabalho::{Coberto, Continua, Onde, Trecho};

use crate::falha::{Falha, Motivo};
use std::cell::RefCell;
use trabalho::Cobrindo;

thread_local! {
    /// O PDF aberto. Entre um pedido e outro ele fica aqui: ler e limpar de novo a cada um demoraria.
    static ABERTO: RefCell<Option<Cobrindo>> = const { RefCell::new(None) };
}

/// Abre o PDF e devolve quantas páginas tem.
pub fn comecar(original: Vec<u8>, senha: &str) -> Result<usize, Falha> {
    ABERTO.with_borrow_mut(|a| {
        *a = None;
        Ok(a.insert(Cobrindo::nova(original, senha)?).paginas())
    })
}

fn com_o_aberto<T>(fazer: impl FnOnce(&mut Cobrindo) -> Result<T, Falha>) -> Result<T, Falha> {
    ABERTO.with_borrow_mut(|a| fazer(a.as_mut().ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "nenhum PDF aberto para cobrir"))?))
}

/// As letras de algumas páginas a partir de `de`, e a primeira que ficou de fora. De cada página, quantas letras tem
/// (4 bytes) e, de cada uma, o código Unicode (4 bytes; o primeiro bit ligado se ela não está escrita no PDF, como um fim
/// de linha) e o quadro na página (quatro números de 4 bytes).
pub fn letras(de: usize) -> Result<(usize, Vec<u8>), Falha> {
    com_o_aberto(|c| {
        let (ate, paginas) = c.letras(de)?;
        let mut saida = Vec::new();
        for letras in paginas {
            saida.extend_from_slice(&(letras.len() as u32).to_le_bytes());
            for l in letras {
                saida.extend_from_slice(&(u32::from(l.sinal) | u32::from(l.suposta) << 31).to_le_bytes());
                for n in [l.quadro.x1, l.quadro.y1, l.quadro.x2, l.quadro.y2] {
                    saida.extend_from_slice(&(n as f32).to_le_bytes());
                }
            }
        }
        Ok((ate, saida))
    })
}

pub fn escolher(trechos: Vec<Trecho>) -> Result<(), Falha> {
    com_o_aberto(|c| c.cobrir(trechos))
}

pub fn andar() -> Result<f64, Falha> {
    com_o_aberto(Cobrindo::andar)
}

pub fn acabar() -> Result<(Coberto, Vec<u8>), Falha> {
    com_o_aberto(Cobrindo::acabar)
}
