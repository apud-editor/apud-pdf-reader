//! O programa se atualiza: procurar, baixar e instalar, pelo plugin oficial (tauri-plugin-updater).
//!
//! É a única conversa do programa com a internet, e é só com o GitHub (as regras e os endereços estão em
//! caixas/atualizacao). A interface diz a versão que a pessoa aceitou, e nunca um canal nem um endereço. Ela também não
//! fala com o plugin: ele não aparece em capabilities/.

use crate::abrir::Fila;
use crate::salvar::Criados;
use leitor_atualizacao::trabalhos::{Andando, Trabalhos};
use leitor_atualizacao::{conferir_assinatura, e_mais_nova, instalador_e_daqui, instalando, Canal, Recusa};
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// O que já se achou e o que já se baixou, à espera do próximo passo.
#[derive(Default)]
pub struct Atualizacao {
    achada: Mutex<Option<Update>>,
    baixada: Mutex<Option<(Update, Vec<u8>)>>,
}

fn segurar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Sem resposta por este tempo, a procura (ou o download, entre um pedaço e outro) desiste.
const ESPERA: Duration = Duration::from_secs(30);

/// O canal deste computador, olhado de novo a cada vez.
fn canal_daqui(app: &AppHandle) -> Canal {
    Canal::da_pasta(app.path().app_config_dir().ok().as_deref())
}

#[tauri::command]
pub async fn recebe_versoes_de_teste(app: AppHandle) -> bool {
    canal_daqui(&app) == Canal::Teste
}

/// Há uma versão mais nova? Devolve o número dela, ou nada.
#[tauri::command]
pub async fn procurar_atualizacao(app: AppHandle) -> Result<Option<String>, String> {
    let canal = canal_daqui(&app);
    let endereco = canal.endereco().parse().map_err(|_| "endereço inválido")?;
    let procura = app
        .updater_builder()
        .endpoints(vec![endereco])
        .map_err(|e| e.to_string())?
        .timeout(ESPERA)
        .configure_client(|c| c.connect_timeout(ESPERA).read_timeout(ESPERA))
        .version_comparator(|instalada, anunciada| e_mais_nova(&instalada.to_string(), &anunciada.version.to_string()))
        // O plugin reabriria o programa com o PDF com que ele foi aberto desta vez. Aqui ele reabre sem nada ("/R" é do
        // instalador), e quem devolve os PDFs é a chave "Reabrir os PDFs da última vez".
        .restart_after_install(false)
        .installer_arg("/R")
        .build()
        .map_err(|e| e.to_string())?;
    let achada = match procura.check().await {
        Ok(achada) => achada,
        // O plugin não diz qual foi a resposta. Antes da primeira versão lançada é 404: "sem novidade", e não uma falha.
        Err(Error::ReleaseNotFound) if canal == Canal::Normal && nada_publicado(canal).await => None,
        Err(e) => return Err(e.to_string()),
    };
    if achada.as_ref().is_some_and(|a| !instalador_e_daqui(a.download_url.as_str())) {
        return Err("o instalador anunciado não é deste programa".into());
    }
    let versao = achada.as_ref().map(|a| a.version.clone());
    *segurar(&app.state::<Atualizacao>().achada) = achada;
    Ok(versao)
}

async fn nada_publicado(canal: Canal) -> bool {
    let Ok(cliente) = reqwest::Client::builder().timeout(ESPERA).user_agent("tauri-plugin-updater").build() else { return false };
    cliente.get(canal.endereco()).send().await.is_ok_and(|r| r.status() == reqwest::StatusCode::NOT_FOUND)
}

const NAO_CONFERE: &str = "o arquivo que veio não passou na conferência de segurança";
const OUTRA_VERSAO: &str = "o arquivo que veio é de outra versão";

/// Baixa o instalador da versão que a pessoa aceitou e confere a assinatura. Nada se instala aqui.
#[tauri::command]
pub async fn baixar_atualizacao(app: AppHandle, versao: String, ao_andar: Channel<u8>) -> Result<(), String> {
    let e = app.state::<Atualizacao>();
    if segurar(&e.baixada).as_ref().is_some_and(|(a, _)| a.version == versao) {
        return Ok(()); // já está aqui: a instalação de antes não pôde começar
    }
    let achada = segurar(&e.achada).clone().filter(|a| a.version == versao).ok_or("ela não está mais disponível")?;
    let (mut veio, mut dito) = (0u64, 0u8);
    let bytes = achada
        .download(
            |pedaco, total| {
                veio += pedaco as u64;
                let porcento = total.filter(|t| *t > 0).map_or(0, |t| (veio * 100 / t).min(100) as u8);
                if porcento > dito {
                    dito = porcento;
                    let _ = ao_andar.send(porcento);
                }
            },
            || {},
        )
        .await
        .map_err(|e| match e {
            Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => NAO_CONFERE,
            Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => OUTRA_VERSAO,
            _ => "a internet falhou no meio do caminho",
        })?;
    // De novo, à parte do plugin: um descuido na configuração dele não abre a porta.
    let chave = app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str()).unwrap_or_default();
    conferir_assinatura(&bytes, &achada.signature, chave, &versao).map_err(|r| match r {
        Recusa::AssinaturaNaoConfere => NAO_CONFERE,
        Recusa::OutraVersao => OUTRA_VERSAO,
    })?;
    *segurar(&e.baixada) = Some((achada, bytes));
    Ok(())
}

static TRABALHOS: Trabalhos = Trabalhos::novo();

/// Todo trabalho que não pode ser cortado no meio (gravar, criar um arquivo, imprimir) passa por aqui.
pub fn trabalho() -> Andando<'static> {
    TRABALHOS.comecar()
}

/// Instala o que foi baixado. No Windows, o plugin abre o instalador e encerra o programa na hora: a interface já gravou
/// tudo antes de chamar (src/atualizacao/), e aqui se confere que nada ficou no meio.
#[tauri::command]
pub async fn instalar_atualizacao(app: AppHandle, versao: String) -> Result<(), String> {
    let instalou = tauri::async_runtime::spawn_blocking(move || instalar(&app, &versao)).await;
    instalou.map_err(|e| e.to_string())?.map_err(String::from)
}

fn instalar(app: &AppHandle, versao: &str) -> Result<(), &'static str> {
    const AINDA: &str = "um trabalho ainda não terminou";
    let _parados = TRABALHOS.parar(Duration::from_secs(10)).ok_or(AINDA)?;
    if app.state::<Criados>().ha_aberto() {
        return Err(AINDA);
    }
    let e = app.state::<Atualizacao>();
    let baixada = segurar(&e.baixada);
    let (achada, bytes) = baixada.as_ref().filter(|(a, _)| a.version == versao).ok_or("ela não foi baixada")?;
    let pasta = pasta(&app.config().identifier);
    let fila = app.state::<Fila>();
    if let Some(p) = &pasta {
        anotar(instalando::vai_comecar(p, versao));
        // Um PDF que o Windows mandou abrir agora há pouco, e que a interface ainda não buscou.
        anotar(instalando::abrir_depois(p, &fila.tirar()));
    }
    let abriu = achada.install(bytes);
    // Daqui para baixo, só se o instalador não abriu.
    if let Some(p) = &pasta {
        instalando::acabou(p);
        if fila.por(instalando::o_que_ficou(p)) {
            let _ = app.emit("abrir", ());
        }
    }
    abriu.map_err(|e| {
        eprintln!("instalar: {e}");
        "o Windows não deixou o instalador abrir"
    })
}

fn anotar(r: std::io::Result<()>) {
    if let Err(e) = r {
        eprintln!("instalar: {e}");
    }
}

/// A pasta de configuração do programa, a mesma do Tauri, para quem ainda não o abriu.
fn pasta(identificador: &str) -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "APPDATA" } else { "XDG_CONFIG_HOME" }).map(|p| PathBuf::from(p).join(identificador))
}

/// Abriram o programa no meio da troca (dois cliques num PDF)? Então ele anota o PDF e não abre: aberto, prenderia o
/// arquivo que o instalador está trocando. O programa novo abre o que ficou anotado.
pub fn no_meio_da_troca(identificador: &str) -> bool {
    let Some(pasta) = pasta(identificador).filter(|p| instalando::no_meio(p, env!("CARGO_PKG_VERSION"))) else { return false };
    anotar(instalando::abrir_depois(&pasta, &crate::abrir::da_linha_de_comando()));
    true
}

/// Os PDFs que chegaram no meio da troca, para o programa novo abrir.
pub fn chegaram_na_troca(identificador: &str) -> Vec<PathBuf> {
    let Some(pasta) = pasta(identificador) else { return Vec::new() };
    instalando::acabou(&pasta);
    instalando::o_que_ficou(&pasta)
}
