//! Por que um pedido não deu certo, do jeito que a interface entende.

use leitor_guarda::NaoGravou;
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
    /// Não se conseguiu fazer dele um PDF/A.
    NaoViraPdfA,
    /// Tem uma folha com mais de cinco metros, que um PDF/A não aceita.
    FolhaEnorme,
    /// Era para tirar a senha, e ele não tem.
    SemSenha,
    /// A senha nova tem um sinal que nem todo leitor entende, ou é comprida demais.
    SenhaNaoServe,
    // Do disco.
    SoLeitura,
    Trancado,
    MudouNoDisco,
    Sumiu,
    SemEspaco,
    /// Só ao criar um arquivo: já há um com esse nome.
    JaExiste,
    // De imprimir.
    /// Quem fez o PDF não deixa imprimir.
    NaoDeixaImprimir,
    /// A pessoa desistiu.
    Cancelou,
    /// A impressora escolhida não existe mais, ou não se chega a ela.
    ImpressoraSumiu,
    /// O serviço de impressão do Windows não está rodando.
    SemServico,
    /// Trocaram o papel ou as margens da impressora depois que a tela mostrou a folha.
    ImpressoraMudou,
    /// Outro problema da impressora. O detalhe traz as palavras do Windows, que são para a pessoa.
    ImpressoraFalhou,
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

impl From<NaoGravou> for Falha {
    fn from(n: NaoGravou) -> Self {
        let motivo = match n {
            NaoGravou::SoLeitura => Motivo::SoLeitura,
            NaoGravou::Trancado => Motivo::Trancado,
            NaoGravou::MudouNoDisco => Motivo::MudouNoDisco,
            NaoGravou::Sumiu => Motivo::Sumiu,
            NaoGravou::SemEspaco => Motivo::SemEspaco,
            NaoGravou::JaExiste => Motivo::JaExiste,
            NaoGravou::Outro(_) => Motivo::Outro,
        };
        Self::nova(motivo, n.to_string())
    }
}

impl fmt::Display for Falha {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}: {}", self.motivo, self.detalhe)
    }
}

impl std::error::Error for Falha {}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn os_motivos_sao_os_mesmos_da_interface() {
        let ts = include_str!("../../../../src/ponte/oficina.ts");
        let lista = ts.split_once("export const MOTIVOS = [").unwrap().1.split_once(']').unwrap().0;
        let nomes: Vec<&str> = lista.split('"').skip(1).step_by(2).collect();
        // Cada nome da interface existe aqui, na mesma ordem, e não falta nenhum: o último é o "outro".
        let motivos: Vec<Motivo> = nomes.iter().map(|n| serde_json::from_value((*n).into()).unwrap()).collect();
        assert_eq!(motivos.iter().map(|m| *m as usize).collect::<Vec<_>>(), (0..motivos.len()).collect::<Vec<_>>());
        assert_eq!(motivos.last(), Some(&Motivo::Outro));
    }
}
