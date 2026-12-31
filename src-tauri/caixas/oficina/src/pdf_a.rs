//! PDF/A: uma cópia do PDF feita para guardar por muitos anos, com tudo o que precisa para abrir igual lá dentro. Sai o
//! PDF/A-2b, e só depois de conferido: pelas regras (`conferir`), e página por página, com o original ao lado.

mod anexos;
pub mod anotacoes;
mod arrumar;
pub mod conferir;
mod cores;
mod desenho;
mod ficha;
mod imagem;
mod letra;
pub mod marca;
mod tamanho;
mod trabalho;

use crate::falha::{Falha, Motivo};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::BTreeSet;

pub use trabalho::Convertendo;

thread_local! {
    /// O PDF em que se está trabalhando neste processo.
    static ABERTO: RefCell<Option<Convertendo>> = const { RefCell::new(None) };
}

pub fn comecar(bytes: Vec<u8>, senha: &str) {
    ABERTO.with_borrow_mut(|a| *a = Some(Convertendo::nova(bytes, senha)));
}

pub fn com_o_aberto<T>(fazer: impl FnOnce(&mut Convertendo) -> Result<T, Falha>) -> Result<T, Falha> {
    ABERTO.with_borrow_mut(|a| fazer(a.as_mut().ok_or_else(|| Falha::nova(Motivo::Caiu, "o PDF não está mais aberto"))?))
}

/// O que a pessoa tinha e a cópia não leva, ou leva de outro jeito.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ficou {
    /// A assinatura digital não vale num arquivo diferente.
    pub assinatura: bool,
    /// O original pedia senha, ou proibia alguma coisa.
    pub senha: bool,
    /// As contas e os botões do formulário.
    pub contas: bool,
    /// As páginas em que havia som ou vídeo.
    pub midia: BTreeSet<usize>,
    /// De cada link que não faz mais nada (abria um programa, rodava JavaScript), a página dele. Os do sumário: 0.
    pub links: Vec<usize>,
    /// Alguma coisa só aparecia no papel, ou só na tela.
    pub papel: bool,
    /// As páginas em que havia uma anotação escondida, com algo escrito ou desenhado. Num PDF/A nada se esconde.
    pub escondidas: BTreeSet<usize>,
    /// As páginas em que havia um campo escondido e preenchido.
    pub campos_escondidos: BTreeSet<usize>,
    /// O que o PDF mandava fazer sozinho, ao abrir ou ao virar a página.
    pub comandos: bool,
    /// Os anexos que não são PDF/A.
    pub anexos: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Convertido {
    /// O PDF já era um PDF/A, conferido, e nada se gravou.
    pub ja_era: bool,
    /// As páginas que viraram imagem, contadas a partir de 1.
    pub imagens: Vec<usize>,
    /// As que ganharam uma letra parecida com a que faltava.
    pub parecidas: Vec<usize>,
    /// As que já não se liam no original.
    pub em_branco: Vec<usize>,
    /// Das que viraram imagem, as em que um texto não se desenhou: nem o PDF nem o computador têm a letra dele.
    pub sem_letra: Vec<usize>,
    #[serde(flatten)]
    pub ficou: Ficou,
}

/// O PDF diz que é um PDF/A-2, e a conferência confirma.
fn ja_e(bytes: &[u8]) -> bool {
    bytes.starts_with(b"%PDF") && conferir::conferir(bytes).is_empty()
}

#[cfg(test)]
mod testes;
