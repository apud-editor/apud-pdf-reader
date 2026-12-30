//! A marca-d'água (src/ferramentas/marca-dagua): a mesma imagem em cada página, deixando ver o que está embaixo.
//!
//! Vai no desenho da página, por cima do resto: por baixo, sumiria numa página escaneada ou de fundo colorido. Ao contrário
//! da assinatura (debaixo.rs), ela não mexe nos campos do formulário: atravessa a folha, e trancaria todos.

use super::conteudo;
use super::copia::Objetos;
use super::imagens::{self, Imagem};
use crate::falha::{Falha, Motivo};
use lopdf::{dictionary, ObjectId};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Marca {
    pub imagem: Imagem,
    /// Quanto ela cobre o que está embaixo: de 0, nada, a 1, tudo.
    pub forca: f64,
    pub lugares: Vec<Lugar>,
}

/// Onde ela fica numa página: conta da tela, a mesma da prévia (src/ferramentas/marca-dagua/conta.ts).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lugar {
    /// O lugar da página no PDF novo, a partir de 1.
    pub pagina: u32,
    /// A conta que leva o quadrado de 0 a 1 ao lugar da imagem na página, em pontos do PDF.
    pub conta: [f64; 6],
}

impl Marca {
    pub fn conferir(&self, paginas: usize) -> Result<(), Falha> {
        let cabe = |c: &[f64; 6]| c.iter().all(|n| n.is_finite() && n.abs() < 1e6) && (c[0] * c[3] - c[1] * c[2]).abs() > 1e-6;
        let certa = self.imagem.tem_medida() && self.forca > 0.0 && self.forca <= 1.0 && self.lugares.iter().all(|l| (1..=paginas).contains(&(l.pagina as usize)) && cabe(&l.conta));
        certa.then_some(()).ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "marca-d'água fora de medida"))
    }

    /// A imagem entra uma vez só no arquivo.
    pub fn por(&self, novos: &mut Objetos, paginas: &[ObjectId]) -> Result<(), Falha> {
        self.conferir(paginas.len())?;
        let imagem = imagens::por(novos, &self.imagem)?;
        let forca = novos.por_repetivel(dictionary! { "Type" => "ExtGState", "ca" => self.forca });
        for Lugar { pagina, conta } in &self.lugares {
            let conta = conta.map(|n| format!("{n:.4}")).join(" ");
            // Dito assim, o leitor de tela a pula, e ela não se mistura ao texto.
            let por_cima = format!("/Artifact <</Type /Pagination /Subtype /Watermark>> BDC {{1}} gs {conta} cm {{0}} Do EMC");
            conteudo::estampar(novos, paginas[*pagina as usize - 1], &por_cima, &[("XObject", "Marca", imagem), ("ExtGState", "Forca", forca)]);
        }
        Ok(())
    }
}
