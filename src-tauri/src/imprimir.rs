//! Imprimir (src/ponte/imprimir.ts). O trabalho é da caixa `oficina`, mas em processos só para isto: a oficina que grava
//! as anotações atende um pedido de cada vez, e ficaria esperando um PDF comprido acabar de sair.

use crate::oficina::{e_um_pdf, em_outra_linha};
use leitor_oficina::pedidos::Jeito;
use leitor_oficina::{Falha, Impressora, Motivo, OQueFaz, Oficina, ParaImprimir, Situacao, Trabalho};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tauri::ipc::{Channel, Response};

fn uma_oficina() -> Oficina {
    Oficina::nova(std::env::current_exe().unwrap_or_default())
}

/// A que mostra: a lista das impressoras e as prévias. Fica de pé enquanto a tela está aberta.
static VITRINE: LazyLock<Oficina> = LazyLock::new(uma_oficina);

/// Os trabalhos em andamento, e o aviso de parar de cada um. Cada trabalho tem a sua oficina.
static ANDANDO: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

fn andando() -> MutexGuard<'static, HashMap<String, Arc<AtomicBool>>> {
    ANDANDO.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
pub async fn cancelar_impressao(id: String) {
    if let Some(parar) = andando().get(&id) {
        parar.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn detalhes_da_impressora(nome: String) -> Result<OQueFaz, Falha> {
    em_outra_linha(move || VITRINE.o_que_faz(&nome)).await
}

/// A tela fechou: a memória das prévias volta para o computador.
#[tauri::command]
pub async fn fechar_impressao() -> Result<(), Falha> {
    em_outra_linha(|| {
        VITRINE.descansar();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn impressoras() -> Result<Vec<Impressora>, Falha> {
    em_outra_linha(|| VITRINE.impressoras()).await
}

/// Só volta sem erro quando o Windows aceitou o trabalho. `ao_andar` recebe quantos lados já foram.
#[tauri::command]
pub async fn imprimir(id: String, caminho: String, senha: String, trabalho: Trabalho, ao_andar: Channel<usize>) -> Result<Option<Situacao>, Falha> {
    let caminho = e_um_pdf(caminho)?;
    // O arquivo novo é escolhido na janela de salvar do Windows; aqui se confere que é mesmo um arquivo de impressão.
    let final_certo = |a: &std::path::PathBuf| a.is_absolute() && a.extension().is_some_and(|e| ["pdf", "oxps", "xps", "prn"].iter().any(|f| e.eq_ignore_ascii_case(f)));
    if trabalho.arquivo.as_ref().is_some_and(|a| !final_certo(a)) {
        return Err(Falha::nova(Motivo::PedidoErrado, "não é um arquivo de impressão"));
    }
    let parar = Arc::new(AtomicBool::new(false));
    andando().insert(id.clone(), parar.clone());
    let resultado = em_outra_linha(move || {
        uma_oficina().imprimir(&caminho, &senha, trabalho, &parar, |n| {
            // Se a tela sumiu, a impressão segue.
            let _ = ao_andar.send(n);
        })
    })
    .await;
    andando().remove(&id);
    resultado
}

#[tauri::command]
pub async fn pdf_para_imprimir(caminho: String, senha: String) -> Result<ParaImprimir, Falha> {
    let caminho = e_um_pdf(caminho)?;
    em_outra_linha(move || VITRINE.para_imprimir(&caminho, &senha)).await
}

/// A página em RGBA, sem passar por JSON. Vazia quando ela não abre.
#[tauri::command]
pub async fn previa_da_pagina(caminho: String, senha: String, numero: u32, largura: u32, altura: u32, jeito: Jeito) -> Result<Response, Falha> {
    let caminho = e_um_pdf(caminho)?;
    let imagem = em_outra_linha(move || VITRINE.previa(&caminho, &senha, numero, (largura, altura), jeito)).await?;
    Ok(Response::new(imagem.unwrap_or_default()))
}
