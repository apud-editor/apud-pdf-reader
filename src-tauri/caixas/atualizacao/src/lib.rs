//! As regras da atualização do programa: os dois endereços, o que é uma versão mais nova e o que é recusado.
//!
//! Quem procura, baixa e instala é o plugin oficial do Tauri (src-tauri/src/atualizacao.rs). As regras ficam à parte,
//! sem o Tauri, para terem testes. A assinatura é conferida duas vezes: pelo plugin e aqui.

pub mod instalando;
pub mod trabalhos;

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use std::path::Path;

/// De onde vêm as versões: as que o Francisco liberou para todos, ou cada uma que está em teste.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Canal {
    Normal,
    Teste,
}

/// O arquivo vazio que liga o canal de teste, na pasta de configuração do programa (documentos/consulta/atualizacoes.md).
/// O programa só o lê: nunca o cria, e nenhuma tela fala dele.
const ARQUIVO_DOS_TESTES: &str = "receber-testes";

impl Canal {
    /// O canal deste computador. Sem o arquivo, ou se ele não puder ser lido, vale o das pessoas.
    pub fn da_pasta(configuracao: Option<&Path>) -> Canal {
        let arquivo = configuracao.and_then(|p| std::fs::File::open(p.join(ARQUIVO_DOS_TESTES)).ok()).and_then(|a| a.metadata().ok());
        match arquivo {
            Some(a) if a.is_file() && a.len() == 0 => Canal::Teste,
            _ => Canal::Normal,
        }
    }

    pub fn endereco(self) -> &'static str {
        match self {
            Canal::Normal => "https://github.com/apud-editor/apud-pdf-reader/releases/latest/download/latest.json",
            Canal::Teste => "https://github.com/apud-editor/apud-pdf-reader/releases/download/canal-de-teste/latest.json",
        }
    }
}

/// A versão anunciada é maior que a instalada? Igual, menor ou ilegível: não.
pub fn e_mais_nova(instalada: &str, anunciada: &str) -> bool {
    match (Version::parse(instalada), Version::parse(anunciada)) {
        (Ok(i), Ok(a)) => a > i,
        _ => false,
    }
}

const ONDE_FICAM_OS_INSTALADORES: &str = "https://github.com/apud-editor/apud-pdf-reader/releases/download/";

/// O endereço do instalador é de uma versão publicada neste repositório? (O latest.json não é assinado.)
pub fn instalador_e_daqui(endereco: &str) -> bool {
    endereco
        .strip_prefix(ONDE_FICAM_OS_INSTALADORES)
        .is_some_and(|resto| !resto.contains("..") && resto.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c)))
}

/// Por que um instalador baixado foi recusado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recusa {
    /// O arquivo mudou no caminho, ou foi assinado com outra chave.
    AssinaturaNaoConfere,
    /// O arquivo é nosso, mas de outra versão (ou a assinatura não diz de qual).
    OutraVersao,
}

fn de_base64(texto: &str) -> Option<String> {
    String::from_utf8(STANDARD.decode(texto.trim()).ok()?).ok()
}

/// O instalador foi assinado com a nossa chave, e para a versão que o latest.json anunciou?
pub fn conferir_assinatura(instalador: &[u8], assinatura: &str, chave_publica: &str, versao: &str) -> Result<(), Recusa> {
    let lidas = || {
        let chave = PublicKey::decode(&de_base64(chave_publica)?).ok()?;
        let assinatura = Signature::decode(&de_base64(assinatura)?).ok()?;
        Some((chave, assinatura))
    };
    let (chave, assinatura) = lidas().ok_or(Recusa::AssinaturaNaoConfere)?;
    chave.verify(instalador, &assinatura, false).map_err(|_| Recusa::AssinaturaNaoConfere)?;
    // Só agora o comentário vale: ele também é assinado, e é o `verify` que confere isso.
    let assinada = assinatura.trusted_comment().split('\t').find_map(|p| p.strip_prefix("version:"));
    if assinada == Some(versao) {
        Ok(())
    } else {
        Err(Recusa::OutraVersao)
    }
}

#[cfg(test)]
mod testes;
