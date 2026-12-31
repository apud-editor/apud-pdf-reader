//! O programa. Cada assunto mora no seu arquivo, e aqui só se registra o comando: uma linha por comando, em ordem
//! alfabética, para duas partes feitas ao mesmo tempo se juntarem sem briga.

mod abrir;
mod arquivos;
mod atualizacao;
mod cobrir;
mod consertar;
mod copia;
mod diminuir;
mod imagens;
mod imagens_em_pdf;
mod imprimir;
mod informacoes;
mod janela;
mod leitor_padrao;
mod montar;
mod mudou_de_pasta;
mod oficina;
mod pastas;
mod pdf_a;
mod rascunho;
mod reconhecido;
mod salvar;
mod senhas;
mod word_em_pdf;

use tauri::Manager;

pub fn run() {
    let contexto = tauri::generate_context!();
    let identificador = contexto.config().identifier.clone();
    if atualizacao::no_meio_da_troca(&identificador) {
        return;
    }
    let mut para_abrir = atualizacao::chegaram_na_troca(&identificador);
    para_abrir.extend(abrir::da_linha_de_comando());
    tauri::Builder::default()
        .manage(abrir::Fila::com(para_abrir))
        .manage(atualizacao::Atualizacao::default())
        .manage(salvar::Criados::default())
        // Abrir de novo traz para a frente a janela que já existe. Tem de ser o primeiro plugin.
        .plugin(tauri_plugin_single_instance::init(|app, args, pasta| {
            abrir::chegou(app, args, pasta);
            if let Some(janela) = app.get_webview_window("main") {
                let _ = janela.unminimize();
                let _ = janela.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            if let Some(principal) = app.get_webview_window("main") {
                janela::cabe_na_tela(&principal)?;
            }
            copia::varrer_passagem(app.handle());
            rascunho::varrer(app.handle());
            Ok(())
        })
        .on_window_event(salvar::ao_fechar)
        .invoke_handler(tauri::generate_handler![
            abrir::arquivos_para_abrir,
            arquivos::ler_arquivo,
            atualizacao::baixar_atualizacao,
            atualizacao::instalar_atualizacao,
            atualizacao::procurar_atualizacao,
            atualizacao::recebe_versoes_de_teste,
            cobrir::abrir_para_cobrir,
            cobrir::cobrir_pdf,
            cobrir::largar_cobrir,
            cobrir::letras_para_cobrir,
            consertar::cancelar_conserto,
            consertar::consertar_pdf,
            copia::cancelar_copia,
            copia::copia_de_passagem,
            copia::largar_passagem,
            copia::ler_da_memoria,
            copia::montar_copia,
            diminuir::diminuir_pdf,
            diminuir::largar_diminuir,
            diminuir::medir_fotos,
            imagens::ler_imagem,
            imagens_em_pdf::cancelar_imagens_em_pdf,
            imagens_em_pdf::imagens_em_pdf,
            imprimir::cancelar_impressao,
            imprimir::detalhes_da_impressora,
            imprimir::fechar_impressao,
            imprimir::impressoras,
            imprimir::imprimir,
            imprimir::pdf_para_imprimir,
            imprimir::previa_da_pagina,
            informacoes::dados_do_arquivo,
            janela::trazer_a_janela,
            leitor_padrao::escolher_leitor_padrao,
            leitor_padrao::leitor_padrao,
            montar::largar_montagem,
            montar::montar_pdf,
            mudou_de_pasta::procurar_pdf,
            oficina::gravar_anotacoes,
            oficina::ler_anotacoes,
            oficina::remontar_pdf,
            oficina::verificar_assinaturas,
            pastas::assinado::conferir_assinado,
            pastas::assinado::esperar_assinado,
            pastas::assinado::parar_espera,
            pastas::escolher_pasta,
            pastas::ficha_do_pdf,
            pastas::ler_pdf_sem_baixar,
            pastas::listar_pasta,
            pastas::pastas_escolhidas,
            pastas::tirar_pasta,
            pdf_a::cancelar_pdf_a,
            pdf_a::converter_em_pdf_a,
            rascunho::aceita_mudancas,
            rascunho::achar_rascunho,
            rascunho::apagar_rascunho,
            rascunho::guardar_rascunho,
            reconhecido::cancelar_texto,
            reconhecido::por_texto,
            salvar::abrir_criado,
            salvar::abrir_grupo,
            salvar::concluir_grupo,
            salvar::desfazer_grupo,
            salvar::pasta_existe,
            salvar::prever_nomes,
            salvar::salvar_arquivo,
            senhas::cancelar_senha,
            senhas::colocar_senha,
            senhas::tirar_senha,
            word_em_pdf::abrir_word_em_pdf,
            word_em_pdf::imprimir_folhas,
            word_em_pdf::largar_word_em_pdf,
            word_em_pdf::ler_word,
            word_em_pdf::pdf_pelo_word,
            word_em_pdf::tem_word,
        ])
        .run(contexto)
        .expect("o programa não abriu");
}
