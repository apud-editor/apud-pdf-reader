//! Word em PDF (src/ponte/word-em-pdf.ts). Dois caminhos, os dois em processos separados: o Word da pessoa, escondido
//! (caixas/oficina/src/word.rs), e o navegador do Windows, que imprime as páginas que a interface montou
//! (caixas/oficina/src/folhas.rs). O programa não grava nada aqui: o PDF volta para a tela, que o salva como o de
//! qualquer ferramenta.

use crate::oficina::em_outra_linha;
use leitor_oficina::{envelope, word_instalado, Falha, Motivo, Oficina, Parte, WordEscondido, WORD};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::time::Duration;
use tauri::ipc::{InvokeBody, Request, Response};

/// Os mesmos de `WORDS`, em src/ponte/escolher.ts.
const TIPOS: [&str; 3] = ["docx", "docm", "doc"];
/// Um arquivo comum leva segundos. Passou do prazo, o Word travou, ou pergunta alguma coisa a ninguém.
fn prazo_do_word(bytes: usize) -> Duration {
    Duration::from_secs((90 + 10 * (bytes as u64 >> 20)).min(300))
}

fn e_do_word(caminho: &Path) -> bool {
    caminho.is_absolute() && caminho.extension().is_some_and(|e| TIPOS.iter().any(|t| e.eq_ignore_ascii_case(t)))
}

/// Devolve os bytes. Só lê arquivo do Word: a interface não pode pedir qualquer arquivo do computador.
#[tauri::command]
pub async fn ler_word(caminho: String) -> Result<Response, String> {
    if !e_do_word(Path::new(&caminho)) {
        return Err("nao-e-word".into());
    }
    match std::fs::read(&caminho) {
        Ok(bytes) => Ok(Response::new(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err("sumiu".into()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub async fn tem_word() -> bool {
    word_instalado(WORD)
}

/// Uma ida à ferramenta: o Word e o navegador que ela abriu servem a todos os arquivos dela, e se fecham no fim.
struct Trabalho {
    word: Mutex<WordEscondido>,
    navegador: Oficina,
    parar: AtomicBool,
}

static ANDANDO: LazyLock<Mutex<HashMap<String, Arc<Trabalho>>>> = LazyLock::new(Mutex::default);

fn andando() -> MutexGuard<'static, HashMap<String, Arc<Trabalho>>> {
    ANDANDO.lock().unwrap_or_else(|e| e.into_inner())
}

fn trabalho(id: &str) -> Result<Arc<Trabalho>, Falha> {
    andando().get(id).cloned().ok_or_else(|| Falha::nova(Motivo::Cancelou, "o trabalho já se encerrou"))
}

#[tauri::command]
pub async fn abrir_word_em_pdf(id: String) {
    let programa = std::env::current_exe().unwrap_or_default();
    let novo = Trabalho { word: Mutex::new(WordEscondido::novo(programa.clone(), WORD)), navegador: Oficina::nova(programa), parar: AtomicBool::new(false) };
    andando().insert(id, Arc::new(novo));
}

/// Para o que estiver andando e fecha o que se abriu.
#[tauri::command]
pub async fn largar_word_em_pdf(id: String) {
    let saiu = andando().remove(&id);
    if let Some(t) = saiu {
        t.parar.store(true, Ordering::Relaxed);
    }
}

#[derive(serde::Serialize)]
struct DoWord {
    /// Faltou algo que só existia fora do arquivo.
    cortou: bool,
}

/// O PDF feito pelo Word, com a carta na frente.
#[tauri::command]
pub async fn pdf_pelo_word(id: String, caminho: String) -> Result<Response, Falha> {
    if !e_do_word(Path::new(&caminho)) {
        return Err(Falha::nova(Motivo::PedidoErrado, "não é um arquivo do Word"));
    }
    let t = trabalho(&id)?;
    em_outra_linha(move || {
        let arquivo = std::fs::read(&caminho).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => Falha::nova(Motivo::Sumiu, "o arquivo sumiu"),
            _ => Falha::nova(Motivo::Outro, e.to_string()),
        })?;
        let mut word = t.word.lock().unwrap_or_else(|e| e.into_inner());
        let feito = word.converter(&arquivo, prazo_do_word(arquivo.len()), &t.parar)?;
        Ok(Response::new(envelope::fechar(&DoWord { cortou: feito.cortou }, &feito.pdf)))
    })
    .await
}

#[derive(serde::Deserialize)]
struct ParaImprimir {
    id: String,
    paginas: usize,
    partes: Vec<Parte>,
}

/// O pedido vem num [`envelope`], com as partes no lugar do PDF, uma atrás da outra.
#[tauri::command(async)]
pub fn imprimir_folhas(request: Request<'_>) -> Result<Response, Falha> {
    let errado = || Falha::nova(Motivo::PedidoErrado, "a carta não se entende");
    let InvokeBody::Raw(corpo) = request.body() else { return Err(errado()) };
    let (p, bytes): (ParaImprimir, _) = envelope::abrir(corpo).ok_or_else(errado)?;
    let t = trabalho(&p.id)?;
    let _andando = crate::atualizacao::trabalho();
    t.navegador.imprimir_folhas(p.paginas, p.partes, bytes, &t.parar).map(Response::new)
}
