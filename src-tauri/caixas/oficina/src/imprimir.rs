//! Imprimir. Quem decide que página vai em que folha, onde e de que tamanho é a tela (src/imprimir/conta.ts), a mesma
//! conta que desenha a prévia; aqui só se cumpre. A prévia e o papel saem do mesmo desenho, [`Pdf::estampar`].
//!
//! Um trabalho vai em passos: começar, um pedido por lado de folha, acabar. Assim dá para parar no meio, a tela sabe em
//! que folha está, e a memória é a de um lado só. O trabalho em andamento mora em [`ANDANDO`].

use crate::falha::{Falha, Motivo};
use crate::impressora::{Impressao, Papel, Situacao};
use crate::pdfium::{motor, Imagem, Jeito, Lugar, Pdf};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::SystemTime;

/// Uma página no papel: em pontos, a partir do canto de cima, à esquerda, do papel em pé.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NoPapel {
    /// A partir de 1.
    pub numero: u32,
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
    /// Quantos quartos de volta, no sentido do relógio.
    pub giro: u8,
}

/// Um lado de uma folha. Sem página nenhuma, sai em branco.
pub type Lado = Vec<NoPapel>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trabalho {
    pub impressora: String,
    /// Como aparece na fila da impressora.
    pub nome: String,
    /// O papel que a tela mostrou. Se a impressora mudou de lá para cá, não se imprime.
    pub papel: Papel,
    pub cor: bool,
    pub frente_e_verso: bool,
    pub grifos: bool,
    /// Só nas impressoras que gravam um arquivo ("Microsoft Print to PDF").
    pub arquivo: Option<PathBuf>,
    /// Já com as cópias, na ordem em que saem.
    pub lados: Vec<Lado>,
}

/// O que a tela precisa saber do PDF.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParaImprimir {
    /// Quem fez o PDF deixa imprimir.
    pub deixa: bool,
    /// Largura e altura de cada página, em pontos, já girada como a pessoa a vê. Zero na que não abre.
    pub paginas: Vec<(f64, f64)>,
}

struct Andando {
    impressao: Impressao,
    bytes: Vec<u8>,
    senha: String,
    jeito: Jeito,
    /// Quem fez o PDF só deixa imprimir em baixa qualidade.
    borrado: bool,
}

thread_local! {
    static ANDANDO: RefCell<Option<Andando>> = const { RefCell::new(None) };
    static ULTIMO: RefCell<Option<Lido>> = const { RefCell::new(None) };
}

/// O PDF das prévias fica na memória: são muitos pedidos seguidos do mesmo.
struct Lido {
    caminho: PathBuf,
    mudou: Option<SystemTime>,
    bytes: Rc<Vec<u8>>,
}

pub fn ler_ou_lembrar(caminho: &Path, abrir: impl FnOnce(&Path) -> Result<Vec<u8>, Falha>) -> Result<Rc<Vec<u8>>, Falha> {
    let mudou = std::fs::metadata(caminho).and_then(|m| m.modified()).ok();
    ULTIMO.with_borrow_mut(|ultimo| {
        if let Some(l) = ultimo.as_ref().filter(|l| l.caminho == caminho && mudou.is_some() && l.mudou == mudou) {
            return Ok(l.bytes.clone());
        }
        // Solta o outro antes de ler este: dois PDFs grandes juntos pesariam.
        *ultimo = None;
        let bytes = Rc::new(abrir(caminho)?);
        *ultimo = Some(Lido { caminho: caminho.into(), mudou, bytes: bytes.clone() });
        Ok(bytes)
    })
}

pub fn para_imprimir(bytes: &[u8], senha: &str) -> Result<ParaImprimir, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    Ok(ParaImprimir { deixa: pdf.deixa_imprimir(), paginas: (0..pdf.paginas()).map(|i| pdf.tamanho(i)).collect() })
}

/// A página como vai sair no papel, em RGBA. `None` quando ela não abre.
pub fn previa(bytes: &[u8], senha: &str, numero: u32, largura: u32, altura: u32, jeito: Jeito) -> Result<Option<Vec<u8>>, Falha> {
    // Uma folha numa tela enorme não passa disto; um pedido maior é defeito.
    if numero == 0 || !(1..=8192).contains(&largura) || !(1..=8192).contains(&altura) {
        return Err(Falha::nova(Motivo::PedidoErrado, "prévia fora de medida"));
    }
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    if !pdf.deixa_imprimir() {
        return Err(Falha::nova(Motivo::NaoDeixaImprimir, ""));
    }
    drop(pdf);
    let imagem = em_imagem(|| motor.abrir(bytes, Some(senha)), numero, largura, altura, 0, jeito, &motor)?;
    Ok(imagem.map(|i| i.em_rgba()))
}

fn em_imagem<'a>(
    abrir: impl Fn() -> Result<Pdf<'a>, Falha>,
    numero: u32,
    largura: u32,
    altura: u32,
    giro: u8,
    jeito: Jeito,
    motor: &'a crate::pdfium::Motor,
) -> Result<Option<Imagem<'a>>, Falha> {
    let imagem = motor.imagem(largura as i32, altura as i32)?;
    let lugar = Lugar { x: 0, y: 0, largura: largura as i32, altura: altura as i32, giro };
    Ok(Pdf::estampar(abrir, numero as usize - 1, &imagem, lugar, jeito)?.then_some(imagem))
}

pub fn comecar(bytes: Vec<u8>, senha: String, trabalho: &Trabalho) -> Result<(), Falha> {
    largar();
    let borrado = {
        let motor = motor()?;
        let pdf = motor.abrir(&bytes, Some(&senha))?;
        if !pdf.deixa_imprimir() {
            return Err(Falha::nova(Motivo::NaoDeixaImprimir, "o PDF não permite imprimir"));
        }
        !pdf.deixa_imprimir_nitido()
    };
    let impressao = Impressao::comecar(trabalho)?;
    let jeito = Jeito { grifos: trabalho.grifos, cor: trabalho.cor };
    ANDANDO.set(Some(Andando { impressao, bytes, senha, jeito, borrado }));
    Ok(())
}

/// Se um lado falha, o trabalho inteiro é desfeito: a impressora não fica com um pedaço dele.
pub fn imprimir_lado(lado: &Lado) -> Result<(), Falha> {
    let mut andando = ANDANDO.take().ok_or_else(sem_trabalho)?;
    estampar_lado(&mut andando, lado)?;
    ANDANDO.set(Some(andando));
    Ok(())
}

fn sem_trabalho() -> Falha {
    Falha::nova(Motivo::Caiu, "não há impressão começada")
}

/// Os pontos por polegada do "só em baixa qualidade", os mesmos dos outros leitores.
const BORRADO: f64 = 150.0;

fn estampar_lado(a: &mut Andando, lado: &Lado) -> Result<(), Falha> {
    if lado.iter().any(|p| p.numero == 0 || p.giro > 3 || ![p.x, p.y, p.largura, p.altura].iter().all(|n| n.is_finite() && n.abs() < 1e5)) {
        return Err(Falha::nova(Motivo::PedidoErrado, "página fora do papel"));
    }
    let folha = a.impressao.folha()?;
    let motor = motor()?;
    let abrir = || motor.abrir(&a.bytes, Some(&a.senha));
    for p in lado {
        let lugar = folha.lugar(p);
        if a.borrado {
            let ponto = |n: f64| (n * BORRADO / 72.0).round().max(1.0) as u32;
            if let Some(i) = em_imagem(abrir, p.numero, ponto(p.largura), ponto(p.altura), p.giro, a.jeito, &motor)? {
                folha.colar(&i, lugar)?;
            }
        } else {
            // A que não abre fica em branco, como a prévia mostrou.
            Pdf::estampar(abrir, p.numero as usize - 1, &folha, lugar, a.jeito)?;
        }
    }
    folha.virar()
}

/// Só volta sem erro quando o Windows aceitou o trabalho inteiro.
pub fn acabar() -> Result<Option<Situacao>, Falha> {
    ANDANDO.take().ok_or_else(sem_trabalho)?.impressao.acabar()
}

/// Desiste: o que já tinha ido para a fila sai dela.
pub fn largar() {
    ANDANDO.set(None);
}
