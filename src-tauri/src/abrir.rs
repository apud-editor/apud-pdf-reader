//! Abrir de fora: os PDFs que o Windows manda abrir (dois cliques, "Abrir com", arrastar para o ícone), tanto ao
//! abrir o programa quanto com ele já aberto.
//!
//! Os caminhos esperam numa fila até a interface buscar (src/ponte/abrir.ts). O aviso `abrir` só diz que há algo na
//! fila: se a interface ainda não carregou e o aviso se perde, o caminho continua lá.

mod linha_de_comando;

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(serde::Serialize)]
pub struct Arquivo {
    caminho: String,
    nome: String,
}

impl From<PathBuf> for Arquivo {
    fn from(c: PathBuf) -> Self {
        let nome = c.file_name().unwrap_or(c.as_os_str()).to_string_lossy().into_owned();
        Arquivo { caminho: c.to_string_lossy().into_owned(), nome }
    }
}

#[derive(Default)]
pub struct Fila(Mutex<Vec<Arquivo>>);

impl Fila {
    /// Já com o que veio na linha de comando desta vez.
    pub fn da_abertura() -> Self {
        let fila = Fila::default();
        let pasta = std::env::current_dir().unwrap_or_default();
        fila.juntar(std::env::args_os().skip(1), &pasta);
        fila
    }

    fn juntar<A: Into<OsString>>(&self, args: impl IntoIterator<Item = A>, pasta: &Path) -> bool {
        let novos = linha_de_comando::arquivos(args, pasta);
        let chegou = !novos.is_empty();
        self.abrir().extend(novos.into_iter().map(Arquivo::from));
        chegou
    }

    fn abrir(&self) -> MutexGuard<'_, Vec<Arquivo>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Chamaram o programa com ele já aberto. `args` começa pelo nome do programa.
pub fn chegou(app: &AppHandle, args: Vec<String>, pasta: String) {
    if app.state::<Fila>().juntar(args.into_iter().skip(1), Path::new(&pasta)) {
        // Sem quem ouça, o caminho fica na fila e sai na primeira busca.
        let _ = app.emit("abrir", ());
    }
}

/// Entrega o que está esperando, e esvazia a fila.
#[tauri::command]
pub fn arquivos_para_abrir(fila: State<'_, Fila>) -> Vec<Arquivo> {
    std::mem::take(&mut *fila.abrir())
}
