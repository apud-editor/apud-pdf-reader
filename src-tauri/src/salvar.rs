//! Os arquivos novos das ferramentas. Quem cria é a caixa `guarda`, que nunca passa por cima de um que existe e confere
//! o nome e o tipo; aqui ficam só os comandos da interface (src/ponte/salvar.ts).

use leitor_guarda::{criar_novo, nomes_livres, NaoCriou, Novo};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State, Window, WindowEvent};
use tauri_plugin_opener::OpenerExt;

/// O que se criou desde que o programa abriu. "Abrir" só vale para o que está aqui.
#[derive(Default)]
pub struct Criados(Mutex<Vec<(String, Novo)>>, Mutex<HashSet<String>>);

impl Criados {
    fn lista(&self) -> MutexGuard<'_, Vec<(String, Novo)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Os grupos que ainda estão sendo entregues, um arquivo de cada vez.
    fn abertos(&self) -> MutexGuard<'_, HashSet<String>> {
        self.1.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn desfazer(&self, grupo: &str) {
        let deste: Vec<Novo> = {
            let mut lista = self.lista();
            let (deste, resto): (Vec<_>, Vec<_>) = lista.drain(..).partition(|(g, _)| g == grupo);
            *lista = resto;
            deste.into_iter().map(|(_, novo)| novo).collect()
        };
        deste.into_iter().for_each(Novo::desfazer);
    }
}

/// A janela fechou no meio de um trabalho: um grupo pela metade não fica na pasta da pessoa.
pub fn ao_fechar(janela: &Window, evento: &WindowEvent) {
    if matches!(evento, WindowEvent::Destroyed) {
        let criados = janela.state::<Criados>();
        let abertos: Vec<String> = criados.abertos().drain().collect();
        abertos.iter().for_each(|grupo| criados.desfazer(grupo));
    }
}

/// Um grupo que vai chegar aos poucos (PDF em imagens). Até `concluir_grupo`, fechar o programa o desfaz.
#[tauri::command]
pub fn abrir_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.abertos().insert(grupo);
}

#[tauri::command]
pub fn concluir_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.abertos().remove(&grupo);
}

/// Vai no cabeçalho, em JSON, para os bytes do arquivo não passarem por ele.
#[derive(serde::Deserialize)]
struct Pedido {
    /// Os arquivos que se fazem juntos têm o mesmo grupo.
    grupo: String,
    pasta: PathBuf,
    nome: String,
}

fn ler_pedido(pedido: &Request<'_>) -> Option<Pedido> {
    let p: Pedido = serde_json::from_slice(pedido.headers().get("pedido")?.as_bytes()).ok()?;
    p.pasta.is_absolute().then_some(p)
}

/// Cria um arquivo e devolve o caminho dele: o nome pode ter ganhado um número.
#[tauri::command(async)]
pub fn salvar_arquivo(request: Request<'_>, criados: State<'_, Criados>) -> Result<PathBuf, &'static str> {
    let (Some(Pedido { grupo, pasta, nome }), InvokeBody::Raw(conteudo)) = (ler_pedido(&request), request.body()) else {
        return Err("outro");
    };
    let novo = criar_novo(&pasta, &nome, conteudo).map_err(|e| {
        if let NaoCriou::Gravacao(g) = &e {
            eprintln!("salvar: {g}");
        }
        e.palavra()
    })?;
    let caminho = novo.caminho.clone();
    criados.lista().push((grupo, novo));
    Ok(caminho)
}

/// Tira os arquivos de um grupo que não se completou. O que a pessoa já tiver mudado fica.
#[tauri::command(async)]
pub fn desfazer_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.abertos().remove(&grupo);
    criados.desfazer(&grupo);
}

/// Como os arquivos se chamariam se fossem criados agora.
#[tauri::command(async)]
pub fn prever_nomes(pasta: PathBuf, nomes: Vec<String>) -> Vec<String> {
    nomes_livres(&pasta, &nomes)
}

/// O número que o Windows dá quando nenhum programa abre aquele tipo (ERROR_NO_ASSOCIATION).
const SEM_PROGRAMA: i32 = 1155;

/// Abre no programa que o Windows escolheu para aquele tipo.
#[tauri::command(async)]
pub fn abrir_criado(app: AppHandle, caminho: PathBuf, criados: State<'_, Criados>) -> Result<(), &'static str> {
    if !criados.lista().iter().any(|(_, n)| n.caminho == caminho) {
        return Err("outro");
    }
    if !Path::new(&caminho).is_file() {
        return Err("sumiu");
    }
    app.opener().open_path(caminho.to_string_lossy(), None::<&str>).map_err(|e| {
        eprintln!("abrir: {e}");
        match e {
            tauri_plugin_opener::Error::Io(e) if e.raw_os_error() == Some(SEM_PROGRAMA) => "sem-programa",
            _ => "outro",
        }
    })
}
