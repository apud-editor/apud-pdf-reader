//! O lado de lá: o mesmo programa, chamado com `--oficina`, sem janela, atendendo um pedido de cada vez.

use crate::falha::Falha;
use crate::mensagens::{escrever, receber};
use crate::pedidos::Pedido;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{stdin, stdout};
use std::sync::mpsc;

#[derive(Debug, Serialize, Deserialize)]
pub struct Numerado<T> {
    pub numero: u64,
    pub conteudo: T,
}

pub type Atendido = Result<(Value, Vec<u8>), Falha>;

/// Atende até o leitor fechar, e nunca volta.
pub fn servir(atender: impl Fn(Pedido, Vec<u8>) -> Atendido) -> ! {
    let (chegou, pedidos) = mpsc::channel::<(Numerado<Pedido>, Vec<u8>)>();
    // Quem escuta é outra linha de trabalho: se o leitor sumir no meio de um pedido demorado, a oficina some junto.
    std::thread::spawn(move || {
        let mut entrada = stdin().lock();
        while let Ok(pedido) = receber(&mut entrada) {
            if chegou.send(pedido).is_err() {
                break;
            }
        }
        sumir()
    });
    for (Numerado { numero, conteudo }, anexo) in pedidos {
        let (carta, anexo) = match atender(conteudo, anexo) {
            Ok((carta, anexo)) => (Ok(carta), anexo),
            Err(falha) => (Err(falha), Vec::new()),
        };
        if escrever(&mut stdout().lock(), &Numerado { numero, conteudo: carta }, &anexo).is_err() {
            break;
        }
    }
    sumir()
}

/// Sem despedidas: sair do jeito comum espera o PDFium, que pode estar preso num PDF estragado.
fn sumir() -> ! {
    crate::word::ao_sumir();
    #[cfg(windows)]
    // SAFETY: encerra só este processo.
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        TerminateProcess(GetCurrentProcess(), 0);
    }
    std::process::abort()
}
