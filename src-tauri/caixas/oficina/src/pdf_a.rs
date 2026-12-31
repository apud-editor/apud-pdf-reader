//! PDF/A: uma cópia do PDF feita para guardar por muitos anos, com tudo o que precisa para abrir igual lá dentro. Sai o
//! PDF/A-2b, e só depois de conferido: pelas regras (`conferir`), e página por página, com o original ao lado.

mod anexos;
mod anotacoes;
mod arrumar;
pub mod conferir;
mod cores;
mod desenho;
mod ficha;
mod imagem;
mod letra;
mod trabalho;

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub use trabalho::Convertendo;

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
    #[serde(flatten)]
    pub ficou: Ficou,
}

/// O PDF diz que é um PDF/A-2, e a conferência confirma.
fn ja_e(bytes: &[u8]) -> bool {
    bytes.starts_with(b"%PDF") && conferir::conferir(bytes).is_empty()
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Converte os arquivos da variável CONVERTER, um por linha, para a pasta SAIDA: para levar ao veraPDF.
    #[test]
    #[ignore = "à mão"]
    fn converter_estes() {
        let lista = std::fs::read_to_string(std::env::var("CONVERTER").unwrap()).unwrap();
        let saida = std::path::PathBuf::from(std::env::var("SAIDA").unwrap());
        for (n, caminho) in lista.lines().enumerate() {
            let bytes = std::fs::read(caminho).unwrap();
            let antes = bytes.len();
            let comeco = std::time::Instant::now();
            let nome = std::path::Path::new(caminho).file_name().unwrap().to_string_lossy().into_owned();
            let senha = std::env::var("SENHA").unwrap_or_default();
            let mut c = Convertendo::nova(bytes, &senha).sem_as_do_computador();
            let feito = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| loop {
                match c.andar() {
                    Ok(1.0) => break c.acabar(),
                    Ok(_) => {}
                    Err(f) => break Err(f),
                }
            }));
            let dito = match feito {
                Ok(Ok((r, Some(b)))) => {
                    std::fs::write(saida.join(format!("{n:03}-{nome}")), &b).unwrap();
                    format!("ok\t{antes}\t{}\t{:?}\t{:?}\t{:?}", b.len(), c.porques(), r.parecidas, r.ficou)
                }
                Ok(Ok((_, None))) => "ja era".into(),
                Ok(Err(f)) => format!("FALHA\t{:?}\t{}", f.motivo, f.detalhe),
                Err(_) => "CAIU".into(),
            };
            println!("{n:03}-{nome}\t{}ms\t{dito}", comeco.elapsed().as_millis());
        }
    }
}
