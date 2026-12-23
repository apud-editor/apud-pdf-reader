//! A oficina: o que mexe no arquivo PDF. Usa o PDFium e roda num processo separado (parte 1c): se um PDF estragado
//! derrubar a oficina, o leitor continua aberto e a chama de novo.
//!
//! As anotações têm a mesma forma que na interface (src/contratos/anotacoes.ts). O exemplo em
//! testes/contratos/anotacoes.json é lido pelos dois lados.

mod anotar;
mod aparencia;
mod cores;
mod datas;
mod documento;
mod falha;
mod folha;
mod ler;
pub mod pedidos;
mod pdfium;
mod recusa;
mod remontar;

pub use anotar::Mudanca;
pub use falha::{Falha, Motivo};
use serde::{Deserialize, Serialize};

/// Em pontos do PDF, com a origem embaixo, à esquerda, na página sem giro.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Quadro {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Cor {
    Amarelo,
    Laranja,
    Rosa,
    Lilas,
    Azul,
    Verde,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "tipo", rename_all = "lowercase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum Anotacao {
    Grifo { id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: u32, cor: Option<Cor>, quadros: Vec<Quadro>, trecho: String, comentario: String },
    Sublinhado { id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: u32, quadros: Vec<Quadro>, trecho: String, comentario: String },
    Area { id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: u32, cor: Option<Cor>, quadro: Quadro, comentario: String },
    Texto { id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: u32, quadro: Quadro, texto: String },
    Nota { id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: Option<u32>, texto: String },
}

/// O que toda anotação tem.
pub(crate) struct Comum<'a> {
    pub id: &'a str,
    pub autor: &'a str,
    pub criada_em: &'a str,
    pub mudada_em: &'a str,
    pub de_fora: bool,
    /// `None` só na nota do PDF todo.
    pub pagina: Option<u32>,
}

impl Anotacao {
    pub(crate) fn comum(&self) -> Comum<'_> {
        let (id, autor, criada_em, mudada_em, de_fora, pagina) = match self {
            Self::Grifo { id, autor, criada_em, mudada_em, de_fora, pagina, .. }
            | Self::Sublinhado { id, autor, criada_em, mudada_em, de_fora, pagina, .. }
            | Self::Area { id, autor, criada_em, mudada_em, de_fora, pagina, .. }
            | Self::Texto { id, autor, criada_em, mudada_em, de_fora, pagina, .. } => {
                (id, autor, criada_em, mudada_em, de_fora, Some(*pagina))
            }
            Self::Nota { id, autor, criada_em, mudada_em, de_fora, pagina, .. } => (id, autor, criada_em, mudada_em, de_fora, *pagina),
        };
        Comum { id, autor, criada_em, mudada_em, de_fora: *de_fora, pagina }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    const EXEMPLO: &str = include_str!("../../../../testes/contratos/anotacoes.json");

    #[test]
    fn le_e_devolve_o_exemplo_sem_perder_nada() {
        let lista: Vec<Anotacao> = serde_json::from_str(EXEMPLO).expect("o contrato mudou só de um lado?");
        assert_eq!(lista.len(), 6);
        let ida: serde_json::Value = serde_json::from_str(EXEMPLO).unwrap();
        let volta = serde_json::to_value(&lista).unwrap();
        // 640 e 640.0 são o mesmo número: compara depois de passar os dois pelo mesmo caminho.
        let de_novo: Vec<Anotacao> = serde_json::from_value(volta.clone()).unwrap();
        assert_eq!(lista, de_novo);
        for (a, b) in ida.as_array().unwrap().iter().zip(volta.as_array().unwrap()) {
            let (a, b) = (a.as_object().unwrap(), b.as_object().unwrap());
            assert_eq!(a.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>());
        }
    }
}
