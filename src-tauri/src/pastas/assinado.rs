//! A espera pelo PDF que a pessoa assina no site do gov.br (src/ponte/assinaturas.ts). Quem reconhece o arquivo é a caixa
//! `oficina` (`assinado.rs`); aqui se diz em que pastas olhar, uma vez por segundo, até achar ou até ela desistir.
//!
//! Olha o programa, e não a tela: com o navegador na frente, o Windows deixa a janela do leitor quase parada.

use super::disco;
use crate::oficina::{e_um_pdf, em_outra_linha, uma_oficina};
use leitor_oficina::{Assinatura, Espera, Falha, Motivo, Veredito};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

const DE_QUANTO_EM_QUANTO: Duration = Duration::from_secs(1);

struct Esperando {
    senha: String,
    espera: Mutex<Espera>,
}

impl Esperando {
    fn espera(&self) -> MutexGuard<'_, Espera> {
        self.espera.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn verifica(&self) -> impl Fn(&Path) -> Result<Vec<Assinatura>, Falha> + '_ {
        |caminho| verificar(caminho, &self.senha)
    }
}

fn verificar(caminho: &Path, senha: &str) -> Result<Vec<Assinatura>, Falha> {
    uma_oficina().verificar(caminho, senha).map(|v| v.assinaturas)
}

static ESPERAS: LazyLock<Mutex<HashMap<String, Arc<Esperando>>>> = LazyLock::new(Mutex::default);

fn esperas() -> MutexGuard<'static, HashMap<String, Arc<Esperando>>> {
    ESPERAS.lock().unwrap_or_else(PoisonError::into_inner)
}

fn achar(id: &str) -> Result<Arc<Esperando>, Falha> {
    esperas().get(id).cloned().ok_or_else(|| Falha::nova(Motivo::Cancelou, "a espera já se encerrou"))
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Achado {
    caminho: PathBuf,
    nome: String,
    /// Está na pasta do original, e não em Downloads.
    junto_do_original: bool,
}

/// Volta quando já está olhando. `ao_achar` recebe cada PDF que chegar assinado, até `parar_espera`.
#[tauri::command]
pub async fn esperar_assinado(app: AppHandle, id: String, caminho: String, senha: String, ao_achar: Channel<Achado>) -> Result<(), Falha> {
    let caminho = e_um_pdf(caminho)?;
    let pasta = caminho.parent().unwrap_or(&caminho).to_owned();
    // Vai para onde a pessoa tiver mudado a pasta Downloads. Os navegadores usam a mesma, se ela não escolheu outra.
    let pastas: Vec<_> = app.path().download_dir().ok().into_iter().chain([pasta.clone()]).collect();
    let esperando = em_outra_linha(move || {
        let verifica = |c: &Path| verificar(c, &senha);
        let espera = Espera::comecar(&caminho, &pastas, disco::esta_so_na_nuvem, &verifica)?;
        Ok(Arc::new(Esperando { espera: Mutex::new(espera), senha }))
    })
    .await?;
    esperas().insert(id.clone(), esperando.clone());
    std::thread::spawn(move || loop {
        std::thread::sleep(DE_QUANTO_EM_QUANTO);
        if !esperas().get(&id).is_some_and(|e| Arc::ptr_eq(e, &esperando)) {
            return;
        }
        let chegaram = esperando.espera().olhar(&esperando.verifica());
        for caminho in chegaram {
            let nome = caminho.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let junto_do_original = caminho.parent() == Some(&pasta);
            let _ = ao_achar.send(Achado { caminho, nome, junto_do_original });
        }
    });
    Ok(())
}

/// Se o PDF que a pessoa soltou, escolheu ou abriu com dois cliques é o que se espera.
#[tauri::command]
pub async fn conferir_assinado(id: String, caminho: String) -> Result<Veredito, Falha> {
    let (caminho, esperando) = (e_um_pdf(caminho)?, achar(&id)?);
    em_outra_linha(move || esperando.espera().conferir(&caminho, &esperando.verifica())).await
}

#[tauri::command]
pub async fn parar_espera(id: String) {
    esperas().remove(&id);
}
