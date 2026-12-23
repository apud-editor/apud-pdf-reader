//! O que se pode pedir à oficina. Cada pedido recebe os bytes do PDF e devolve o resultado; quem grava é o programa,
//! pela caixa `guarda`.

use crate::anotar::{self, Mudanca};
use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::pdfium::{motor, Pdf};
use crate::recusa::recusa;
use crate::remontar;
use crate::{ler, Anotacao};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lido {
    pub paginas: u32,
    pub anotacoes: Vec<Anotacao>,
    /// Por que não dá para anotar neste PDF, se não der.
    pub recusa: Option<Motivo>,
    /// Do id da anotação para o nome que o PDF.js dá a ela, para a tela não a desenhar duas vezes.
    pub no_pdf_js: BTreeMap<String, String>,
}

pub fn ler(bytes: &[u8], senha: &str) -> Result<Lido, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let paginas = pdf.paginas() as u32;
    let Ok(doc) = estrutura(bytes, senha, &pdf) else {
        return Ok(Lido { paginas, anotacoes: Vec::new(), recusa: Some(Motivo::Estrutura), no_pdf_js: BTreeMap::new() });
    };
    let mut anotacoes = Vec::new();
    let mut no_pdf_js = BTreeMap::new();
    for achada in ler::ler(&doc) {
        let mut a = achada.anotacao;
        if let Some((n, g)) = achada.objeto {
            no_pdf_js.insert(a.comum().id.to_string(), if g == 0 { format!("{n}R") } else { format!("{n}R{g}") });
        }
        if let Anotacao::Grifo { quadros, trecho, .. } | Anotacao::Sublinhado { quadros, trecho, .. } = &mut a {
            if trecho.is_empty() {
                *trecho = pdf.pagina(achada.indice).map(|p| p.texto_em(quadros)).unwrap_or_default();
            }
        }
        anotacoes.push(a);
    }
    Ok(Lido { paginas, anotacoes, recusa: recusa(&doc, &pdf), no_pdf_js })
}

/// O que acrescentar no fim do arquivo para as mudanças valerem. Vazio, se não muda nada.
pub fn anotar(bytes: &[u8], senha: &str, mudancas: &[Mudanca]) -> Result<Vec<u8>, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let doc = estrutura(bytes, senha, &pdf)?;
    if let Some(motivo) = recusa(&doc, &pdf) {
        return Err(Falha::nova(motivo, "este PDF não aceita anotações"));
    }
    anotar::anotar(&motor, &pdf, &doc, senha, mudancas)
}

pub fn remontar(bytes: &[u8], senha: &str) -> Result<remontar::Remontado, Falha> {
    remontar::remontar(&*motor()?, bytes, senha)
}

/// Os dois motores têm de ver o mesmo número de páginas. Se não veem, o índice do arquivo não é de confiança.
fn estrutura<'a>(bytes: &'a [u8], senha: &str, pdf: &Pdf) -> Result<Documento<'a>, Falha> {
    let como_o_pdfium = |doc: Documento<'a>| {
        let igual = doc.paginas().len() == pdf.paginas();
        igual.then_some(doc).ok_or_else(|| Falha::nova(Motivo::Estrutura, "os dois motores veem números de páginas diferentes"))
    };
    Documento::abrir(bytes, senha, false)
        .and_then(como_o_pdfium)
        .or_else(|_| Documento::abrir(bytes, senha, true).and_then(como_o_pdfium))
}
