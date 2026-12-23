//! Por que um pedido não deu certo, do jeito que a interface entende.

use serde::{Deserialize, Serialize};
use std::fmt;

/// Os mesmos nomes estão em src/ponte/oficina.ts; o teste `os_motivos_sao_os_mesmos_da_interface` confere.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Motivo {
    // Do PDF.
    PedeSenha,
    SenhaErrada,
    /// Não abre de jeito nenhum.
    Estragado,
    /// Abre, mas está montado de um jeito que não dá para acrescentar com segurança.
    Estrutura,
    /// Tem uma assinatura que uma anotação poria em dúvida.
    Assinado,
    /// Quem fez o PDF não deixa anotar.
    Protegido,
    GrandeDemais,
    // Do disco.
    SoLeitura,
    Trancado,
    MudouNoDisco,
    Sumiu,
    SemEspaco,
    // Da oficina.
    /// O processo que mexe no PDF caiu no meio do pedido. Ele sobe de novo no próximo.
    Caiu,
    Demorou,
    PedidoErrado,
    Outro,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Falha {
    pub motivo: Motivo,
    /// Para quem programa; não é texto de tela.
    pub detalhe: String,
}

impl Falha {
    pub fn nova(motivo: Motivo, detalhe: impl Into<String>) -> Self {
        Self { motivo, detalhe: detalhe.into() }
    }
}

impl fmt::Display for Falha {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}: {}", self.motivo, self.detalhe)
    }
}

impl std::error::Error for Falha {}
