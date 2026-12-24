//! O que se pode pedir à oficina. Cada pedido diz qual é o PDF e devolve uma carta (JSON) e um anexo (bytes).
//!
//! Para acrescentar um: um caso em [`Pedido`], uma linha em [`atender`], a função que faz o trabalho (com o PDFium em
//! `pdfium.rs`, se precisar) e um método na `Oficina` (`cliente.rs`).

use crate::anotar::{self, Mudanca};
use crate::diminuir;
use crate::documento::Documento;
use crate::cliente::Aberto;
use crate::falha::{Falha, Motivo};
use crate::impressora;
use crate::imprimir::{self, Lado, Trabalho};
use crate::pdfium::{motor, Pdf};
pub use crate::pdfium::Jeito;
use crate::recusa::recusa;
use crate::remontar;
use crate::senha;
use crate::{ler, Anotacao, Quadro};
use crate::processo::Atendido;
use leitor_guarda::Marca;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

/// Os motores leem o arquivo inteiro para a memória, e ela pode faltar.
pub const MAIOR_PDF: usize = 1 << 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "pedido", rename_all = "kebab-case")]
pub enum Pedido {
    Ler { caminho: PathBuf, senha: String },
    Anotar { caminho: PathBuf, senha: String, marca: String, mudancas: Vec<Mudanca> },
    Remontar { caminho: PathBuf, senha: String },
    ParaImprimir { caminho: PathBuf, senha: String },
    Previa { caminho: PathBuf, senha: String, numero: u32, largura: u32, altura: u32, jeito: Jeito },
    Impressoras,
    OQueFaz { impressora: String },
    /// O trabalho vem sem os lados: cada um chega no seu `ImprimirLado`.
    ComecarImpressao { caminho: PathBuf, senha: String, trabalho: Trabalho },
    ImprimirLado { lado: Lado },
    AcabarImpressao,
    LargarImpressao,
    ColocarSenha { caminho: PathBuf, senha: String, nova: String },
    TirarSenha { caminho: PathBuf, senha: String },
    /// Diminuir vai em passos, sobre o PDF que este deixa aberto: andar até 1, escolher, andar até 1, acabar.
    ComecarDiminuir { caminho: PathBuf, senha: String },
    AndarDiminuir,
    EscolherTamanho { limite: usize },
    AcabarDiminuir { limite: usize },
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Perdidas {
    pub perdidas: Vec<u32>,
}

pub fn atender(pedido: Pedido) -> Atendido {
    match pedido {
        Pedido::Ler { caminho, senha } => {
            let bytes = abrir(&caminho)?;
            let lido = ler(&bytes, &senha)?;
            Ok((json!(Aberto { marca: Marca::de(&bytes).to_string(), lido }), Vec::new()))
        }
        Pedido::Anotar { caminho, senha, marca, mudancas } => {
            let bytes = abrir(&caminho)?;
            if Marca::de(&bytes).to_string() != marca {
                return Err(Falha::nova(Motivo::MudouNoDisco, "o arquivo não é mais o que o leitor abriu"));
            }
            Ok((Value::Null, anotar(&bytes, &senha, &mudancas)?))
        }
        Pedido::Remontar { caminho, senha } => {
            let remontar::Remontado { pdf, perdidas } = remontar(&abrir(&caminho)?, &senha)?;
            Ok((json!(Perdidas { perdidas }), pdf))
        }
        Pedido::ParaImprimir { caminho, senha } => sem_anexo(imprimir::para_imprimir(&lembrado(&caminho)?, &senha)?),
        Pedido::Previa { caminho, senha, numero, largura, altura, jeito } => {
            let imagem = imprimir::previa(&lembrado(&caminho)?, &senha, numero, largura, altura, jeito)?;
            Ok((json!(imagem.is_some()), imagem.unwrap_or_default()))
        }
        Pedido::Impressoras => sem_anexo(impressora::listar()?),
        Pedido::OQueFaz { impressora } => sem_anexo(impressora::o_que_faz(&impressora)?),
        Pedido::ComecarImpressao { caminho, senha, trabalho } => sem_anexo(imprimir::comecar(abrir(&caminho)?, senha, &trabalho)?),
        Pedido::ImprimirLado { lado } => sem_anexo(imprimir::imprimir_lado(&lado)?),
        Pedido::AcabarImpressao => sem_anexo(imprimir::acabar()?),
        Pedido::LargarImpressao => {
            imprimir::largar();
            sem_anexo(())
        }
        Pedido::ColocarSenha { caminho, senha, nova } => so_o_anexo(senha::colocar(&abrir(&caminho)?, &senha, &nova)?),
        Pedido::TirarSenha { caminho, senha } => so_o_anexo(senha::tirar(&abrir(&caminho)?, &senha)?),
        Pedido::ComecarDiminuir { caminho, senha } => sem_anexo(diminuir::comecar(abrir(&caminho)?, &senha)?),
        Pedido::AndarDiminuir => sem_anexo(diminuir::com_o_aberto(|d| d.andar())?),
        Pedido::EscolherTamanho { limite } => sem_anexo(diminuir::com_o_aberto(|d| d.escolher(limite))?),
        Pedido::AcabarDiminuir { limite } => {
            let (resumo, pdf) = diminuir::com_o_aberto(|d| d.acabar(limite))?.unzip();
            Ok((json!(resumo), pdf.unwrap_or_default()))
        }
    }
}

fn sem_anexo(carta: impl Serialize) -> Atendido {
    Ok((json!(carta), Vec::new()))
}

fn so_o_anexo(pdf: Vec<u8>) -> Atendido {
    Ok((Value::Null, pdf))
}

fn lembrado(caminho: &Path) -> Result<Rc<Vec<u8>>, Falha> {
    imprimir::ler_ou_lembrar(caminho, abrir)
}

fn abrir(caminho: &Path) -> Result<Vec<u8>, Falha> {
    if std::fs::metadata(caminho).is_ok_and(|m| m.len() > MAIOR_PDF as u64) {
        return Err(Falha::nova(Motivo::GrandeDemais, "o arquivo passa de 1 GB"));
    }
    Ok(leitor_guarda::ler(caminho)?)
}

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
    let mut achadas = ler::ler(&doc);
    // Vêm em ordem de página: abre cada uma só uma vez.
    for da_pagina in achadas.chunk_by_mut(|a, b| a.indice == b.indice) {
        let indice = da_pagina[0].indice;
        let sem_trecho: Vec<(&mut String, &[Quadro])> = da_pagina.iter_mut().filter_map(|a| trecho_que_falta(&mut a.anotacao)).collect();
        if sem_trecho.is_empty() {
            continue;
        }
        let quadros: Vec<_> = sem_trecho.iter().map(|(_, q)| *q).collect();
        let textos = pdf.pagina(indice).map(|p| p.textos_em(&quadros)).unwrap_or_default();
        for ((trecho, _), texto) in sem_trecho.into_iter().zip(textos) {
            *trecho = texto;
        }
    }
    let no_pdf_js = achadas.iter().filter_map(|a| {
        let (n, g) = a.objeto?;
        Some((a.anotacao.comum().id.to_string(), if g == 0 { format!("{n}R") } else { format!("{n}R{g}") }))
    });
    let no_pdf_js = no_pdf_js.collect();
    let anotacoes = achadas.into_iter().map(|a| a.anotacao).collect();
    Ok(Lido { paginas, anotacoes, recusa: recusa(&doc, &pdf), no_pdf_js })
}

/// O trecho das que outro programa fez não está escrito nelas: é o que há na página, embaixo da marca.
fn trecho_que_falta(a: &mut Anotacao) -> Option<(&mut String, &[Quadro])> {
    match a {
        Anotacao::Grifo { quadros, trecho, .. } | Anotacao::Sublinhado { quadros, trecho, .. } if trecho.is_empty() => Some((trecho, quadros)),
        _ => None,
    }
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
