//! A oficina de verdade, com defeitos de propósito para alguns nomes de arquivo, e uma impressora de mentira.

use leitor_oficina::pedidos::{atender, Pedido};
use leitor_oficina::{Falha, Motivo};
use std::cell::{Cell, RefCell};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::time::Duration;

fn main() {
    leitor_oficina::servir(|pedido, anexo| {
        let caminho = match &pedido {
            Pedido::Ler { caminho, .. } | Pedido::Anotar { caminho, .. } | Pedido::Remontar { caminho, .. } | Pedido::Copiar { caminho: Some(caminho), .. } => caminho,
            Pedido::ComecarImpressao { trabalho, .. } => {
                PICO.set(trabalho.arquivo.as_ref().map(|a| a.with_extension("memoria")));
                DE_MENTIRA.set(IMPRESSORAS.contains(&&trabalho.impressora[..]));
                return if DE_MENTIRA.get() { de_mentira(pedido) } else { atender(pedido, anexo) };
            }
            Pedido::ImprimirLado { .. } | Pedido::AcabarImpressao | Pedido::LargarImpressao if DE_MENTIRA.get() => return de_mentira(pedido),
            #[cfg(windows)]
            Pedido::AcabarImpressao => {
                let acabou = atender(pedido, anexo);
                std::fs::write(PICO.take().unwrap(), pico_da_memoria().to_string()).unwrap();
                return acabou;
            }
            _ => return atender(pedido, anexo),
        };
        match caminho.file_name().and_then(|n| n.to_str()) {
            Some("derruba.pdf") => std::process::abort(),
            Some("prende.pdf") => presa(),
            // Pede memória até não haver mais, e diz quanto conseguiu.
            #[cfg(windows)]
            Some("enche.pdf") => {
                let mut blocos: Vec<Vec<u8>> = Vec::new();
                while blocos.len() < 256 {
                    let mut bloco = Vec::new();
                    if bloco.try_reserve_exact(256 << 20).is_err() {
                        break;
                    }
                    blocos.push(bloco);
                }
                return Err(Falha { motivo: Motivo::Outro, detalhe: blocos.len().to_string() });
            }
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
        atender(pedido, anexo)
    })
}

fn presa() -> ! {
    loop {
        std::thread::park();
    }
}

/// O nome diz o defeito.
const IMPRESSORAS: [&str; 4] = ["boa", "cai", "prende", "recusa"];

thread_local! {
    static DE_MENTIRA: Cell<bool> = const { Cell::new(false) };
    /// Onde escrever quanta memória o trabalho gastou.
    static PICO: Cell<Option<PathBuf>> = const { Cell::new(None) };
    static PAPEL: RefCell<(String, PathBuf, usize)> = RefCell::default();
}

/// Escreve no arquivo do trabalho o que chegou, uma linha por pedido.
fn de_mentira(pedido: Pedido) -> Result<(serde_json::Value, Vec<u8>), Falha> {
    PAPEL.with_borrow_mut(|(impressora, papel, lados)| {
        let linha = match pedido {
            Pedido::ComecarImpressao { trabalho, .. } => {
                assert!(trabalho.lados.is_empty(), "os lados vão um a um");
                (*impressora, *papel, *lados) = (trabalho.impressora, trabalho.arquivo.unwrap(), 0);
                "começou".to_string()
            }
            Pedido::ImprimirLado { lado } => {
                *lados += 1;
                match (&impressora[..], *lados) {
                    ("cai", 2) => std::process::abort(),
                    ("prende", 2) => presa(),
                    ("recusa", 2) => return Err(Falha::nova(Motivo::ImpressoraFalhou, "A impressora está sem papel.")),
                    _ => format!("lado {:?}", lado.iter().map(|p| p.numero).collect::<Vec<_>>()),
                }
            }
            Pedido::AcabarImpressao => "acabou".into(),
            _ => "largou".into(),
        };
        writeln!(OpenOptions::new().append(true).create(true).open(papel).unwrap(), "{linha}").unwrap();
        Ok((serde_json::Value::Null, Vec::new()))
    })
}

/// O máximo de memória que este processo já usou, em MB.
#[cfg(windows)]
fn pico_da_memoria() -> usize {
    use windows_sys::Win32::System::{ProcessStatus::*, Threading::GetCurrentProcess};
    // SAFETY: a estrutura é só de números, e o tamanho dela vai junto.
    unsafe {
        let mut m: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        GetProcessMemoryInfo(GetCurrentProcess(), &mut m, size_of::<PROCESS_MEMORY_COUNTERS>() as u32);
        m.PeakWorkingSetSize >> 20
    }
}
