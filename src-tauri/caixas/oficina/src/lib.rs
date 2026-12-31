//! A oficina: o que mexe no arquivo PDF. Usa o PDFium e roda num processo separado: se um PDF estragado derrubar a
//! oficina, o leitor continua aberto e a chama de novo.
//!
//! O caminho de um pedido: a interface chama a ponte (src/ponte/oficina.ts), que chama o comando do programa
//! (src-tauri/src/oficina.rs), que chama a [`Oficina`] (`cliente.rs`). Ela manda o pedido (`mensagens.rs`) ao outro
//! processo (`processo.rs`), que o atende (`pedidos.rs`). A oficina só lê e calcula; quem grava é o cliente, pela caixa
//! `guarda`.
//!
//! As anotações têm a mesma forma que na interface (src/contratos/anotacoes.ts). O exemplo em
//! testes/contratos/anotacoes.json é lido pelos dois lados.

mod anotar;
mod assinado;
mod aparencia;
mod cliente;
pub mod cobrir;
mod conferir;
pub mod consertar;
mod copia;
mod cores;
mod datas;
pub mod diminuir;
mod documento;
pub mod envelope;
mod falha;
mod folha;
mod folhas;
mod formulario;
mod fotos;
mod imagens_em_pdf;
mod impressora;
mod imprimir;
mod inteiro;
mod ler;
mod letra;
mod mensagens;
mod montar;
mod onde;
pub mod pedidos;
mod pasta;
pub mod pdf_a;
mod pdfium;
mod processo;
pub mod reconhecido;
mod recusa;
mod remontar;
pub mod senha;
#[cfg(windows)]
pub mod teto;
mod verificar;
mod word;

pub use anotar::Mudanca;
pub use assinado::{Espera, Veredito};
pub use cliente::{Aberto, Fonte, Oficina, Remontado};
pub use copia::Levar;
pub use falha::{Falha, Motivo};
pub use folhas::Parte;
pub use formulario::{Alinhar, Campo, LugarDoCampo, Opcao, TipoDeCampo};
pub use imagens_em_pdf::{FolhaDeImagem, Retangulo};
pub use impressora::{Impressora, OQueFaz, Papel, Situacao, Util};
pub use imprimir::{Lado, NoPapel, ParaImprimir, Trabalho};
pub use montar::{Aviso, Desenho, Imagem, Lugar, Marca, Montagem, Numero, Origem, Pagina};
pub use pedidos::Copiado;
pub use processo::servir;
pub use reconhecido::PaginaLida;
pub use verificar::{Assinatura, Porque, Quem, Verificado};
pub use word::{instalado as word_instalado, DoWord, WordEscondido, WORD};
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
    Texto {
        id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: u32, quadro: Quadro, texto: String,
        /// O giro da página em que ele se lê em pé, se não for o de hoje: a página foi girada depois de escrita.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        giro: Option<i64>,
    },
    Nota {
        id: String, autor: String, criada_em: String, mudada_em: String, de_fora: bool, pagina: Option<u32>, texto: String,
        /// Numa resposta: o id da anotação que começou a conversa.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        responde_a: Option<String>,
    },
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

    /// O id da anotação a que esta responde. Só uma nota responde.
    pub(crate) fn responde_a(&self) -> Option<&str> {
        match self {
            Self::Nota { responde_a, .. } => responde_a.as_deref(),
            _ => None,
        }
    }

    pub(crate) fn responder_a(&mut self, quem: Option<String>) {
        if let Self::Nota { responde_a, .. } = self {
            *responde_a = quem;
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    const EXEMPLO: &str = include_str!("../../../../testes/contratos/anotacoes.json");

    #[test]
    fn le_e_devolve_o_exemplo_sem_perder_nada() {
        let lista: Vec<Anotacao> = serde_json::from_str(EXEMPLO).expect("o contrato mudou só de um lado?");
        assert_eq!(lista.len(), 7);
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
