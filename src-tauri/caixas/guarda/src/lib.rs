//! A gravação segura. Todo arquivo da pessoa que o leitor grava passa por aqui, e só por aqui.
//! Feita na parte 1c. As promessas, na ordem de importância:
//!
//! 1. Nunca sobra meio arquivo: grava num temporário na mesma pasta, confere, e só então troca.
//! 2. Nunca passa por cima do que outro programa mudou depois que o leitor abriu.
//! 3. Quando não dá para gravar, diz o motivo; nunca finge que gravou.

use std::fmt;

/// Por que não gravou. A tela decide o que dizer (documentos/consulta/decisoes.md, "PDF que não aceita mudanças").
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NaoGravou {
    /// O arquivo é só para leitura, ou a pasta não deixa gravar.
    SoLeitura,
    /// Outro programa está com o arquivo aberto e trancado.
    Trancado,
    /// O arquivo mudou no disco desde que foi aberto.
    MudouNoDisco,
    /// O arquivo não está mais lá.
    Sumiu,
    /// Falta espaço no disco.
    SemEspaco,
    Outro(String),
}

impl fmt::Display for NaoGravou {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for NaoGravou {}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn o_motivo_se_le() {
        assert_eq!(NaoGravou::SoLeitura.to_string(), "SoLeitura");
    }
}
