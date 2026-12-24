//! O lado de cá: sobe a oficina, manda os pedidos e aguenta quando ela cai.

use crate::falha::{Falha, Motivo};
use crate::mensagens::{escrever, receber};
use crate::pedidos::{Lido, Pedido, Perdidas};
use crate::processo::Numerado;
use crate::Mudanca;
use leitor_guarda::Marca;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::Mutex;
use std::time::Duration;

/// Um PDF comum leva bem menos de um segundo; quem passa disto está preso.
const TEMPO: Duration = Duration::from_secs(60);

/// O que se sabe de um PDF ao abri-lo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Aberto {
    /// Identifica o conteúdo do arquivo. Quem grava a devolve, para não passar por cima do que outro programa mudou.
    pub marca: String,
    #[serde(flatten)]
    pub lido: Lido,
}

pub struct Remontado {
    pub pdf: Vec<u8>,
    /// As páginas que se perderam e estão em branco, a partir de 1.
    pub perdidas: Vec<u32>,
}

pub struct Oficina {
    programa: PathBuf,
    tempo: Duration,
    viva: Mutex<Option<Viva>>,
}

struct Viva {
    filho: Child,
    entrada: ChildStdin,
    respostas: Receiver<Resposta>,
    ultimo: u64,
}

type Resposta = (Numerado<Result<Value, Falha>>, Vec<u8>);

impl Oficina {
    /// `programa` atende a `--oficina` chamando [`crate::servir`]. Ele só sobe no primeiro pedido.
    pub fn nova(programa: PathBuf) -> Self {
        Self::com_tempo(programa, TEMPO)
    }

    pub fn com_tempo(programa: PathBuf, tempo: Duration) -> Self {
        Self { programa, tempo, viva: Mutex::new(None) }
    }

    pub fn ler(&self, caminho: &Path, senha: &str) -> Result<Aberto, Falha> {
        self.pedir(Pedido::Ler { caminho: caminho.into(), senha: senha.into() }).map(|(aberto, _)| aberto)
    }

    /// Grava as mudanças no arquivo e devolve a marca dele como ficou. Ou entram todas, ou o arquivo fica como estava.
    pub fn gravar(&self, caminho: &Path, senha: &str, marca: &str, mudancas: Vec<Mudanca>) -> Result<String, Falha> {
        let aberto: Marca = marca.parse().map_err(|_| Falha::nova(Motivo::PedidoErrado, "a marca não é uma marca"))?;
        let pedido = Pedido::Anotar { caminho: caminho.into(), senha: senha.into(), marca: marca.into(), mudancas };
        let (Value::Null, final_novo) = self.pedir(pedido)? else {
            return Err(Falha::nova(Motivo::Outro, "a oficina respondeu outra coisa"));
        };
        if final_novo.is_empty() {
            return Ok(marca.into());
        }
        Ok(leitor_guarda::acrescentar(caminho, &aberto, &final_novo)?.to_string())
    }

    /// Um PDF que abre inteiro, só na memória.
    pub fn remontar(&self, caminho: &Path, senha: &str) -> Result<Remontado, Falha> {
        let (Perdidas { perdidas }, pdf) = self.pedir(Pedido::Remontar { caminho: caminho.into(), senha: senha.into() })?;
        Ok(Remontado { pdf, perdidas })
    }

    /// Um pedido de cada vez. Se a oficina cair ou se prender, este volta com erro e o próximo sobe outra.
    fn pedir<T: DeserializeOwned>(&self, pedido: Pedido) -> Result<(T, Vec<u8>), Falha> {
        let mut vaga = self.viva.lock().unwrap_or_else(|e| e.into_inner());
        // Se ela morreu à toa, entre dois pedidos, ninguém precisa saber.
        if vaga.as_mut().is_some_and(|v| !matches!(v.filho.try_wait(), Ok(None))) {
            *vaga = None;
        }
        let viva = match &mut *vaga {
            Some(v) => v,
            vazia => vazia.insert(Viva::subir(&self.programa)?),
        };
        match viva.perguntar(pedido, self.tempo) {
            Ok((conteudo, anexo)) => {
                let carta = serde_json::from_value(conteudo?).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
                Ok((carta, anexo))
            }
            Err(falha) => {
                *vaga = None;
                Err(falha)
            }
        }
    }
}

impl Viva {
    fn subir(programa: &Path) -> Result<Self, Falha> {
        let mut comando = Command::new(programa);
        comando.arg("--oficina").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            comando.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
        }
        let nao_subiu = |o_que: String| Falha::nova(Motivo::Caiu, format!("a oficina não subiu: {o_que}"));
        let mut filho = comando.spawn().map_err(|e| nao_subiu(e.to_string()))?;
        let (Some(entrada), Some(saida)) = (filho.stdin.take(), filho.stdout.take()) else {
            return Err(nao_subiu("sem entrada ou saída".into()));
        };
        let (chegou, respostas) = mpsc::channel();
        std::thread::spawn(move || {
            let mut saida = BufReader::new(saida);
            while let Ok(resposta) = receber(&mut saida) {
                if chegou.send(resposta).is_err() {
                    break;
                }
            }
        });
        Ok(Self { filho, entrada, respostas, ultimo: 0 })
    }

    /// `Err` quando esta oficina não serve mais.
    fn perguntar(&mut self, pedido: Pedido, tempo: Duration) -> Result<(Result<Value, Falha>, Vec<u8>), Falha> {
        self.ultimo += 1;
        let caiu = |o_que: &str| Falha::nova(Motivo::Caiu, o_que);
        escrever(&mut self.entrada, &Numerado { numero: self.ultimo, conteudo: pedido }, &[]).map_err(|e| caiu(&e.to_string()))?;
        match self.respostas.recv_timeout(tempo) {
            Ok((Numerado { numero, conteudo }, anexo)) if numero == self.ultimo => Ok((conteudo, anexo)),
            Ok(_) => Err(caiu("respondeu a outro pedido")),
            Err(RecvTimeoutError::Timeout) => Err(Falha::nova(Motivo::Demorou, "a oficina não respondeu a tempo")),
            Err(RecvTimeoutError::Disconnected) => Err(caiu("a oficina caiu no meio do pedido")),
        }
    }
}

impl Drop for Viva {
    fn drop(&mut self) {
        let _ = self.filho.kill();
        let _ = self.filho.wait();
    }
}
