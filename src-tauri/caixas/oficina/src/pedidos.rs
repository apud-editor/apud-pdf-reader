//! O que se pode pedir à oficina. Cada pedido diz qual é o PDF e devolve uma carta (JSON) e um anexo (bytes).
//!
//! Para acrescentar um: um caso em [`Pedido`], uma linha em [`atender`], a função que faz o trabalho (com o PDFium em
//! `pdfium.rs`, se precisar) e um método na `Oficina` (`cliente.rs`).

use crate::anotar::{self, Mudanca};
use crate::cobrir;
use crate::consertar;
use crate::diminuir;
use crate::documento::Documento;
use crate::cliente::Aberto;
use crate::copia::{self, Levar};
use crate::falha::{Falha, Motivo};
use crate::folhas;
use crate::formulario::{self, Campo};
use crate::imagens_em_pdf::{self, FolhaDeImagem};
use crate::impressora;
use crate::imprimir::{self, Lado, Trabalho};
use crate::montar;
use crate::pdf_a;
use crate::pdfium::{motor, Pdf};
pub use crate::pdfium::Jeito;
use crate::reconhecido::{self, PaginaLida};
use crate::recusa::{assinaturas, recusa, recusa_a, recusa_ao_preencher};
use crate::remontar;
use crate::senha;
use crate::verificar::{self, Verificado};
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
    /// Quem assinou o PDF, e se ele mudou depois.
    Verificar { caminho: PathBuf, senha: String },
    Anotar { caminho: PathBuf, senha: String, marca: String, mudancas: Vec<Mudanca> },
    Remontar { caminho: PathBuf, senha: String },
    /// O PDF são vem no anexo, se saiu um.
    Consertar { caminho: PathBuf, senha: String, vistas: Option<u32> },
    /// O PDF vem no anexo do pedido.
    LerDaMemoria { senha: String },
    /// O PDF é o do disco, se ainda for o da `marca`, ou, sem caminho, o do anexo do pedido.
    Copiar { caminho: Option<PathBuf>, senha: String, marca: Option<String>, levar: Levar, faltam: Vec<Mudanca> },
    ParaImprimir { caminho: PathBuf, senha: String },
    Previa { caminho: PathBuf, senha: String, numero: u32, largura: u32, altura: u32, jeito: Jeito },
    Impressoras,
    OQueFaz { impressora: String },
    /// O trabalho vem sem os lados: cada um chega no seu `ImprimirLado`.
    ComecarImpressao { caminho: PathBuf, senha: String, trabalho: Trabalho },
    ImprimirLado { lado: Lado },
    AcabarImpressao,
    LargarImpressao,
    /// Um por PDF de que se usam páginas.
    Montar { passo: montar::Passo },
    AcabarMontagem { numeros: Vec<montar::Numero>, imagens: Vec<montar::Imagem>, desenhos: Vec<montar::Desenho>, marca: Option<montar::Marca> },
    LargarMontagem,
    /// Imagens em PDF: começar, uma imagem por pedido, acabar (o PDF vem no anexo).
    ComecarImagens,
    PorImagem { folha: FolhaDeImagem },
    AcabarImagens,
    /// Páginas já montadas pela interface, que vêm no anexo. O PDF delas volta no anexo.
    ImprimirFolhas { pasta: PathBuf, paginas: usize, partes: Vec<folhas::Parte> },
    /// Sobe um Word escondido. `pasta`: só dele, e onde se avisa que é para parar.
    AbrirWord { word: String, pasta: PathBuf },
    /// `copia`: já limpa, dentro da `pasta`. O PDF volta no anexo.
    ConverterNoWord { copia: PathBuf },
    FecharWord,
    ColocarSenha { caminho: PathBuf, senha: String, nova: String },
    TirarSenha { caminho: PathBuf, senha: String },
    /// O PDF é o do anexo do pedido.
    PorTexto { senha: String, paginas: Vec<PaginaLida> },
    /// Diminuir vai em passos, sobre o PDF que este deixa aberto: andar até 1, escolher, andar até 1, acabar.
    ComecarDiminuir { caminho: PathBuf, senha: String },
    AndarDiminuir,
    EscolherTamanho { limite: usize },
    AcabarDiminuir { limite: usize },
    /// Converter em PDF/A também: começar, andar até 1, acabar. O PDF vem no anexo, vazio se ele já era um PDF/A.
    ComecarPdfA { caminho: PathBuf, senha: String },
    AndarPdfA,
    AcabarPdfA,
    /// Cobrir também, com o PDF do anexo: começar, ler as letras das páginas, e depois, quantas vezes se quiser, escolher,
    /// andar até 1 e acabar.
    ComecarCobrir { senha: String },
    LetrasParaCobrir { de: usize },
    Cobrir { trechos: Vec<cobrir::Trecho> },
    AndarCobrir,
    AcabarCobrir,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Perdidas {
    pub perdidas: Vec<u32>,
}

/// O que se diz de uma cópia. O PDF dela vai no anexo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Copiado {
    pub paginas: u32,
    /// Os ids das anotações que não couberam: a página delas não existe neste PDF.
    pub ficaram: Vec<String>,
}

/// `anexo`: os bytes que vieram junto do pedido. Só "LerDaMemoria", "Copiar", "PorTexto" e "ImprimirFolhas" os usam.
pub fn atender(pedido: Pedido, anexo: Vec<u8>) -> Atendido {
    match pedido {
        Pedido::Ler { caminho, senha } => {
            let bytes = abrir(&caminho)?;
            let lido = ler(&bytes, &senha)?;
            Ok((json!(Aberto { marca: Marca::de(&bytes).to_string(), lido }), Vec::new()))
        }
        Pedido::Verificar { caminho, senha } => {
            let bytes = abrir(&caminho)?;
            let doc = estrutura(&bytes, &senha, &motor()?.abrir(&bytes, Some(&senha))?)?;
            let assinaturas = verificar::verificar(&bytes, &senha, &doc, verificar::do_governo());
            sem_anexo(Verificado { marca: Marca::de(&bytes).to_string(), assinaturas })
        }
        Pedido::Anotar { caminho, senha, marca, mudancas } => {
            let bytes = abrir_o_mesmo(&caminho, &marca)?;
            Ok((Value::Null, anotar(&bytes, &senha, &mudancas)?))
        }
        Pedido::Remontar { caminho, senha } => {
            let remontar::Remontado { pdf, perdidas } = remontar(&abrir(&caminho)?, &senha)?;
            Ok((json!(Perdidas { perdidas }), pdf))
        }
        Pedido::Consertar { caminho, senha, vistas } => {
            let (mut deu, pdf) = consertar::consertar(&abrir(&caminho)?, &senha, vistas)?;
            let dizia = pdf_a::marca::dita_no(&pdf).is_some();
            let pdf = pdf_a::marca::certa(pdf, true);
            if let consertar::Conserto::Consertado(c) = &mut deu {
                c.sem_pdf_a = dizia && pdf_a::marca::dita_no(&pdf).is_none();
            }
            Ok((json!(deu), pdf))
        }
        Pedido::LerDaMemoria { senha } => sem_anexo(Aberto { marca: String::new(), lido: ler(&anexo, &senha)? }),
        Pedido::Copiar { caminho, senha, marca, levar, faltam } => {
            let bytes = match (caminho, marca) {
                (None, _) => anexo,
                (Some(c), Some(marca)) => abrir_o_mesmo(&c, &marca)?,
                (Some(c), None) => abrir(&c)?,
            };
            let copia::Copia { pdf, paginas, ficaram } = copiar(&bytes, &senha, &levar, &faltam)?;
            Ok((json!(Copiado { paginas, ficaram }), pdf))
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
        Pedido::Montar { passo } => sem_anexo(montar::passo(passo, abrir)?),
        Pedido::AcabarMontagem { numeros, imagens, desenhos, marca } => {
            let (mut avisos, pdf) = montar::acabar(&numeros, &imagens, &desenhos, marca.as_ref())?;
            let (pdf, ainda_e) = pdf_a::marca::ainda_e(pdf);
            if !ainda_e {
                avisos.push(montar::Aviso::SemPdfA { fonte: 0 });
            }
            Ok((json!(avisos), pdf))
        }
        Pedido::LargarMontagem => {
            montar::largar();
            sem_anexo(())
        }
        Pedido::ComecarImagens => {
            imagens_em_pdf::comecar();
            sem_anexo(())
        }
        Pedido::PorImagem { folha } => sem_anexo(imagens_em_pdf::por(&folha)?),
        Pedido::AcabarImagens => Ok((Value::Null, imagens_em_pdf::acabar()?)),
        Pedido::ImprimirFolhas { pasta, paginas, partes } => Ok((Value::Null, folhas::imprimir(&pasta, paginas, partes, &anexo)?)),
        Pedido::AbrirWord { word, pasta } => {
            crate::word::abrir(&word, pasta)?;
            Ok((Value::Null, Vec::new()))
        }
        Pedido::ConverterNoWord { copia } => Ok((Value::Null, crate::word::converter(&copia)?)),
        Pedido::FecharWord => {
            crate::word::fechar();
            Ok((Value::Null, Vec::new()))
        }
        Pedido::ColocarSenha { caminho, senha, nova } => so_o_anexo(senha::colocar(&abrir(&caminho)?, &senha, &nova)?),
        Pedido::TirarSenha { caminho, senha } => so_o_anexo(pdf_a::marca::certa(senha::tirar(&abrir(&caminho)?, &senha)?, false)),
        Pedido::PorTexto { senha, paginas } => so_o_anexo(pdf_a::marca::certa(reconhecido::por_texto(&anexo, &senha, &paginas)?, true)),
        Pedido::ComecarDiminuir { caminho, senha } => sem_anexo(diminuir::comecar(abrir(&caminho)?, &senha)?),
        Pedido::AndarDiminuir => sem_anexo(diminuir::com_o_aberto(|d| d.andar())?),
        Pedido::EscolherTamanho { limite } => sem_anexo(diminuir::com_o_aberto(|d| d.escolher(limite))?),
        Pedido::AcabarDiminuir { limite } => {
            let (resumo, pdf) = diminuir::com_o_aberto(|d| d.acabar(limite))?.unzip();
            Ok((json!(resumo), pdf_a::marca::certa(pdf.unwrap_or_default(), false)))
        }
        Pedido::ComecarPdfA { caminho, senha } => {
            pdf_a::comecar(abrir(&caminho)?, &senha);
            sem_anexo(())
        }
        Pedido::AndarPdfA => sem_anexo(pdf_a::com_o_aberto(|c| c.andar())?),
        Pedido::AcabarPdfA => {
            let (dito, pdf) = pdf_a::com_o_aberto(|c| c.acabar())?;
            Ok((json!(dito), pdf.unwrap_or_default()))
        }
        Pedido::ComecarCobrir { senha } => sem_anexo(cobrir::comecar(anexo, &senha)?),
        Pedido::LetrasParaCobrir { de } => {
            let (ate, letras) = cobrir::letras(de)?;
            Ok((json!(ate), letras))
        }
        Pedido::Cobrir { trechos } => sem_anexo(cobrir::escolher(trechos)?),
        Pedido::AndarCobrir => sem_anexo(cobrir::andar()?),
        Pedido::AcabarCobrir => {
            let (resumo, pdf) = cobrir::acabar()?;
            Ok((json!(resumo), pdf_a::marca::certa(pdf, true)))
        }
    }
}

fn sem_anexo(carta: impl Serialize) -> Atendido {
    Ok((json!(carta), Vec::new()))
}

fn so_o_anexo(pdf: Vec<u8>) -> Atendido {
    Ok((Value::Null, pdf))
}

fn abrir_o_mesmo(caminho: &Path, marca: &str) -> Result<Vec<u8>, Falha> {
    let bytes = abrir(caminho)?;
    if Marca::de(&bytes).to_string() != marca {
        return Err(Falha::nova(Motivo::MudouNoDisco, "o arquivo não é mais o que o leitor abriu"));
    }
    Ok(bytes)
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
    /// Tem uma assinatura digital, que uma cópia escrita de novo perde.
    pub assinado: bool,
    /// Do id da anotação para o nome que o PDF.js dá a ela, para a tela não a desenhar duas vezes.
    pub no_pdf_js: BTreeMap<String, String>,
    pub formulario: FormularioLido,
}

/// O que o PDF tem para preencher.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormularioLido {
    pub campos: Vec<Campo>,
    /// Por que não dá para preencher, se não der. Pode dar para preencher e não para anotar.
    pub recusa: Option<Motivo>,
    /// Faz contas sozinho nos programas que rodam o JavaScript dele. Aqui, nenhum roda.
    pub contas: bool,
    /// Confere ou arruma sozinho o que se escreve, do mesmo jeito.
    pub mascaras: bool,
    /// É do tipo XFA inteiro, da Adobe: a página que se vê só diz isso, e não há campos.
    pub so_no_adobe: bool,
}

pub fn ler(bytes: &[u8], senha: &str) -> Result<Lido, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let paginas = pdf.paginas() as u32;
    let Ok(doc) = estrutura(bytes, senha, &pdf) else {
        return Ok(Lido { paginas, anotacoes: Vec::new(), recusa: Some(Motivo::Estrutura), assinado: false, no_pdf_js: BTreeMap::new(), formulario: FormularioLido::default() });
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
    let assinado = assinaturas(&doc).next().is_some();
    let formulario = o_que_preencher(&doc, &pdf, senha);
    Ok(Lido { paginas, anotacoes, recusa: recusa(&doc, &pdf), assinado, no_pdf_js, formulario })
}

fn o_que_preencher(doc: &Documento, pdf: &Pdf, senha: &str) -> FormularioLido {
    let formulario::Formulario { achados, contas, mascaras, xfa } = formulario::ler(doc);
    let campos: Vec<Campo> = achados.into_iter().map(|a| a.campo).collect();
    let recusa = if campos.is_empty() { None } else { recusa_ao_preencher(doc, pdf) };
    let so_no_adobe = xfa && campos.is_empty();
    // Num formulário que é das duas coisas, as contas podem estar só na parte XFA.
    let contas = contas || xfa && !so_no_adobe && formulario::a_xfa_faz_contas(pdf.bytes, senha);
    FormularioLido { campos, recusa, contas, mascaras, so_no_adobe }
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
    if let Some(motivo) = recusa_a(&doc, &pdf, mudancas) {
        return Err(Falha::nova(motivo, "este PDF não aceita estas mudanças"));
    }
    anotar::anotar(&motor, &pdf, &doc, senha, mudancas)
}

/// Um PDF novo, já conferido, com as anotações que se pedem.
pub fn copiar(bytes: &[u8], senha: &str, levar: &Levar, faltam: &[Mudanca]) -> Result<copia::Copia, Falha> {
    copia::copiar(&*motor()?, bytes, senha, levar, faltam)
}

pub fn remontar(bytes: &[u8], senha: &str) -> Result<remontar::Remontado, Falha> {
    remontar::remontar(&*motor()?, bytes, senha)
}

/// Os dois motores têm de ver o mesmo número de páginas. Se não veem, o índice do arquivo não é de confiança.
pub(crate) fn estrutura<'a>(bytes: &'a [u8], senha: &str, pdf: &Pdf) -> Result<Documento<'a>, Falha> {
    let como_o_pdfium = |doc: Documento<'a>| {
        let igual = doc.paginas().len() == pdf.paginas();
        igual.then_some(doc).ok_or_else(|| Falha::nova(Motivo::Estrutura, "os dois motores veem números de páginas diferentes"))
    };
    Documento::abrir(bytes, senha, false)
        .and_then(como_o_pdfium)
        .or_else(|_| Documento::abrir(bytes, senha, true).and_then(como_o_pdfium))
}
