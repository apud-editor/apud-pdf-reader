//! Diminuir o tamanho (src/ponte/diminuir.ts). Cada PDF tem um processo só para ele: medir as fotos demora, e a oficina
//! que grava as anotações não pode esperar por isso.

use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::{Falha, Motivo, Oficina};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{Channel, Response};

/// Um trabalho demorado, e o aviso de parar dele.
pub(crate) struct Trabalhando {
    pub oficina: Oficina,
    pub parar: AtomicBool,
}

/// Os trabalhos em andamento, pelo número que a interface deu a cada um.
#[derive(Default)]
pub(crate) struct Trabalhos(Mutex<HashMap<String, Arc<Trabalhando>>>);

impl Trabalhos {
    fn lista(&self) -> MutexGuard<'_, HashMap<String, Arc<Trabalhando>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn abrir(&self, id: &str) -> Arc<Trabalhando> {
        let oficina = Oficina::nova(std::env::current_exe().unwrap_or_default());
        let novo = Arc::new(Trabalhando { oficina, parar: AtomicBool::new(false) });
        self.lista().insert(id.into(), novo.clone());
        novo
    }

    pub fn achar(&self, id: &str) -> Result<Arc<Trabalhando>, Falha> {
        self.lista().get(id).cloned().ok_or_else(|| Falha::nova(Motivo::Cancelou, "o trabalho já se encerrou"))
    }

    /// Para, se ainda estiver andando. O processo se fecha, com a memória dele, quando ninguém mais o usa.
    pub fn largar(&self, id: &str) {
        if let Some(t) = self.lista().remove(id) {
            t.parar.store(true, Ordering::Relaxed);
        }
    }
}

static TRABALHOS: LazyLock<Trabalhos> = LazyLock::new(Trabalhos::default);

/// Abre o PDF e mede as fotos. `ao_andar` recebe quanto já foi, de 0 a 1. Depois, `diminuir_pdf` usa o mesmo `id`.
#[tauri::command]
pub async fn medir_fotos(id: String, caminho: String, senha: String, ao_andar: Channel<f64>) -> Result<(), Falha> {
    let caminho = e_um_pdf(caminho)?;
    let t = TRABALHOS.abrir(&id);
    em_outra_linha(move || t.oficina.medir_fotos(&caminho, &senha, &t.parar, |foi| drop(ao_andar.send(foi)))).await
}

/// Devolve bytes, para o PDF não passar por JSON: o tamanho do resumo (4 bytes), o resumo em JSON e o PDF.
#[tauri::command]
pub async fn diminuir_pdf(id: String, limite: usize, ao_andar: Channel<f64>) -> Result<Response, Falha> {
    let t = TRABALHOS.achar(&id)?;
    let (resumo, pdf) = em_outra_linha(move || t.oficina.diminuir(limite, &t.parar, |foi| drop(ao_andar.send(foi)))).await?;
    let resumo = serde_json::to_vec(&resumo).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    Ok(Response::new([&(resumo.len() as u32).to_le_bytes()[..], &resumo, &pdf].concat()))
}

/// Para o que estiver andando e devolve a memória.
#[tauri::command]
pub async fn largar_diminuir(id: String) {
    TRABALHOS.largar(&id);
}
