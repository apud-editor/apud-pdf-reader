//! Do erro do sistema ao motivo que a tela entende.

use std::fmt;
use std::io::{self, ErrorKind};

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
    /// Só ao criar: já há um arquivo com esse nome.
    JaExiste,
    Outro(String),
}

impl fmt::Display for NaoGravou {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for NaoGravou {}

/// O mesmo erro do sistema quer dizer coisas diferentes conforme o que se fazia.
#[derive(Clone, Copy)]
pub(crate) enum Onde {
    /// Ao abrir ou olhar o arquivo da pessoa.
    Original,
    /// Ao criar o temporário ao lado de um arquivo que existe.
    Pasta,
    /// Ao criar um arquivo novo.
    PastaNova,
    /// Ao escrever ou ler o temporário.
    Temporario,
    Troca,
}

impl Onde {
    pub(crate) fn motivo(self, e: io::Error) -> NaoGravou {
        if let Some(m) = pelo_numero(e.raw_os_error()) {
            return m;
        }
        match (e.kind(), self) {
            (ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem, _) => NaoGravou::SoLeitura,
            (ErrorKind::StorageFull | ErrorKind::QuotaExceeded | ErrorKind::FileTooLarge, _) => NaoGravou::SemEspaco,
            (ErrorKind::ResourceBusy | ErrorKind::ExecutableFileBusy, _) => NaoGravou::Trancado,
            // A proteção de pastas do Windows (contra sequestro de arquivos) responde "não existe" a quem tenta criar.
            (ErrorKind::NotFound, Onde::Pasta) => NaoGravou::SoLeitura,
            (ErrorKind::NotFound | ErrorKind::NotADirectory, Onde::Original | Onde::PastaNova | Onde::Troca) => NaoGravou::Sumiu,
            _ => NaoGravou::Outro(e.to_string()),
        }
    }
}

/// Os números do Windows que o Rust não separa dos outros.
#[cfg(windows)]
fn pelo_numero(numero: Option<i32>) -> Option<NaoGravou> {
    use windows_sys::Win32::Foundation::*;
    Some(match numero? as u32 {
        ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION | ERROR_USER_MAPPED_FILE => NaoGravou::Trancado,
        ERROR_WRITE_PROTECT => NaoGravou::SoLeitura,
        ERROR_HANDLE_DISK_FULL | ERROR_DISK_FULL | ERROR_DISK_QUOTA_EXCEEDED => NaoGravou::SemEspaco,
        _ => return None,
    })
}

#[cfg(not(windows))]
fn pelo_numero(_: Option<i32>) -> Option<NaoGravou> {
    None
}
