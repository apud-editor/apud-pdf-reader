//! Os arquivos novos das ferramentas. Quem cria é a caixa `guarda`, que nunca passa por cima de um que existe e confere
//! o nome e o tipo; aqui ficam só os comandos da interface (src/ponte/salvar.ts).

use leitor_guarda::{criar_novo, nomes_livres, Grupos, NaoCriou};
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State, Window, WindowEvent};
use tauri_plugin_opener::OpenerExt;

/// O que se criou desde que o programa abriu. "Abrir" só vale para o que está aqui.
pub type Criados = Grupos;

/// A janela fechou no meio de um trabalho: um grupo pela metade não fica na pasta da pessoa.
pub fn ao_fechar(janela: &Window, evento: &WindowEvent) {
    if matches!(evento, WindowEvent::Destroyed) {
        janela.state::<Criados>().fechar();
        crate::copia::varrer_passagem(janela.app_handle());
    }
}

/// Um grupo que vai chegar aos poucos (PDF em imagens). Até `concluir_grupo`, fechar o programa o desfaz.
#[tauri::command]
pub fn abrir_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.abrir(grupo);
}

#[tauri::command]
pub fn concluir_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.concluir(&grupo);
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
    let _andando = crate::atualizacao::trabalho();
    let novo = criar_novo(&pasta, &nome, conteudo).map_err(|e| {
        if let NaoCriou::Gravacao(g) = &e {
            eprintln!("salvar: {g}");
        }
        e.palavra()
    })?;
    let caminho = novo.caminho.clone();
    criados.guardar(grupo, novo);
    Ok(caminho)
}

/// Tira os arquivos de um grupo que não se completou. O que a pessoa já tiver mudado fica.
#[tauri::command(async)]
pub fn desfazer_grupo(grupo: String, criados: State<'_, Criados>) {
    criados.desfazer(&grupo);
}

/// Como os arquivos se chamariam se fossem criados agora.
#[tauri::command(async)]
pub fn prever_nomes(pasta: PathBuf, nomes: Vec<String>) -> Vec<String> {
    nomes_livres(&pasta, &nomes)
}

/// A pasta do PDF ainda está lá, para se oferecer a cópia nela? Ela pode ter sumido com ele aberto.
#[tauri::command(async)]
pub fn pasta_existe(pasta: PathBuf) -> bool {
    pasta.is_dir()
}

/// O número que o Windows dá quando nenhum programa abre aquele tipo (ERROR_NO_ASSOCIATION).
const SEM_PROGRAMA: i32 = 1155;

/// Abre no programa que o Windows escolheu para aquele tipo.
#[tauri::command(async)]
pub fn abrir_criado(app: AppHandle, caminho: PathBuf, criados: State<'_, Criados>) -> Result<(), &'static str> {
    if !criados.criou(&caminho) {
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
