//! A oficina de verdade, com defeitos de propósito para alguns nomes de arquivo.

use leitor_oficina::pedidos::{atender, Pedido};
use std::time::Duration;

fn main() {
    leitor_oficina::servir(|pedido| {
        let (Pedido::Ler { caminho, .. } | Pedido::Anotar { caminho, .. } | Pedido::Remontar { caminho, .. }) = &pedido;
        match caminho.file_name().and_then(|n| n.to_str()) {
            Some("derruba.pdf") => std::process::abort(),
            Some("prende.pdf") => loop {
                std::thread::park();
            },
            Some("suja.pdf") => println!("isto não é uma resposta, e é comprido o bastante para atrapalhar"),
            // Cai num instante qualquer: antes, durante ou depois do pedido.
            Some("azar.pdf") => {
                let sorte = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().subsec_micros() % 40;
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(sorte as u64));
                    std::process::abort();
                });
            }
            _ => {}
        }
        atender(pedido)
    })
}
