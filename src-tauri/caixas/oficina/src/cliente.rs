//! O lado de cá: sobe a oficina, manda os pedidos e aguenta quando ela cai.

use crate::cobrir::{Coberto, Trecho};
use crate::consertar::Conserto;
use crate::diminuir::Diminuido;
use crate::falha::{Falha, Motivo};
use crate::folhas::Parte;
use crate::imagens_em_pdf::FolhaDeImagem;
use crate::mensagens::{escrever, receber};
use crate::impressora::{Impressora, OQueFaz, Situacao};
use crate::imprimir::{ParaImprimir, Trabalho};
use crate::copia::Levar;
use crate::montar::{Aviso, Montagem};
use crate::pasta::Pasta;
use crate::pdf_a::Convertido;
use crate::pedidos::{Copiado, Jeito, Lido, Pedido, Perdidas};
use crate::processo::Numerado;
use crate::reconhecido::PaginaLida;
use crate::verificar::Verificado;
use crate::Mudanca;
use leitor_guarda::Marca;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Um PDF comum leva bem menos de um segundo; quem passa disto está preso.
const TEMPO: Duration = Duration::from_secs(60);
/// Ao imprimir, quem demora é a impressora, ou a pessoa numa janela dela. Para isso há o "Cancelar".
const SEM_PRESSA: Duration = Duration::from_secs(600);
/// Um arquivo estragado de 1,4 GB leva uns 40 segundos. O malfeito de propósito pode não acabar nunca.
const TEMPO_DO_CONSERTO: u32 = 3;
/// De quanto em quanto tempo se olha se a pessoa mandou parar, e quanto se espera, depois disso, por quem não responde.
const PASSO: Duration = Duration::from_millis(100);
const DESISTE: Duration = Duration::from_secs(3);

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

/// De onde sai uma cópia.
pub enum Fonte<'a> {
    /// `marca`: a do arquivo como o leitor o conhece. Se ele já é outro, volta `MudouNoDisco`.
    Disco { caminho: &'a Path, marca: Option<&'a str> },
    /// O que o leitor abriu, quando o do disco sumiu ou mudou.
    Memoria(&'a [u8]),
}

pub struct Oficina {
    programa: PathBuf,
    tempo: Duration,
    viva: Mutex<Option<Viva>>,
    /// Depois da `viva`: só se apaga quando ela já largou o que usava.
    pasta: Mutex<Option<Pasta>>,
}

pub(crate) struct Viva {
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
        Self { programa, tempo, viva: Mutex::new(None), pasta: Mutex::new(None) }
    }

    pub fn ler(&self, caminho: &Path, senha: &str) -> Result<Aberto, Falha> {
        self.pedir(Pedido::Ler { caminho: caminho.into(), senha: senha.into() }).map(|(aberto, _)| aberto)
    }

    /// As assinaturas digitais do PDF, na ordem em que foram feitas. Não precisa da internet, e nada se grava.
    pub fn verificar(&self, caminho: &Path, senha: &str) -> Result<Verificado, Falha> {
        self.carta(Pedido::Verificar { caminho: caminho.into(), senha: senha.into() })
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

    /// Um PDF são com tudo o que se recuperou de um estragado, e o que faltou nele. Só na memória. `parar` desiste.
    ///
    /// Use uma oficina só para isto: um arquivo malfeito pode prendê-la, e ela cai sozinha no fim do tempo.
    pub fn consertar(&self, caminho: &Path, senha: &str, vistas: Option<u32>, parar: &AtomicBool) -> Result<(Conserto, Vec<u8>), Falha> {
        self.com_anexo_em(self.tempo * TEMPO_DO_CONSERTO, Pedido::Consertar { caminho: caminho.into(), senha: senha.into(), vistas }, parar)
    }

    /// O mesmo que [`Self::ler`], de um PDF remontado, que só existe na memória. Ele não tem marca.
    pub fn ler_da_memoria(&self, pdf: &[u8], senha: &str) -> Result<Aberto, Falha> {
        self.pedir_ate(Pedido::LerDaMemoria { senha: senha.into() }, pdf, self.tempo, None).map(|(aberto, _)| aberto)
    }

    /// O PDF novo de "Salvar uma cópia…", já conferido, na memória. O arquivo da pessoa só é lido. `parar` desiste.
    ///
    /// Use uma oficina só para isto: um PDF grande demora, e esta fica ocupada até o fim.
    pub fn copiar(&self, de: Fonte, senha: &str, levar: Levar, faltam: Vec<Mudanca>, parar: &AtomicBool) -> Result<(Copiado, Vec<u8>), Falha> {
        let (caminho, marca, anexo) = match de {
            Fonte::Disco { caminho, marca } => (Some(caminho.into()), marca.map(Into::into), &[][..]),
            Fonte::Memoria(pdf) => (None, None, pdf),
        };
        self.pedir_ate(Pedido::Copiar { caminho, senha: senha.into(), marca, levar, faltam }, anexo, SEM_PRESSA, Some(parar))
    }

    pub fn para_imprimir(&self, caminho: &Path, senha: &str) -> Result<ParaImprimir, Falha> {
        self.carta(Pedido::ParaImprimir { caminho: caminho.into(), senha: senha.into() })
    }

    /// A página como vai sair no papel, em RGBA, nas medidas pedidas. `None` quando ela não abre.
    pub fn previa(&self, caminho: &Path, senha: &str, numero: u32, (largura, altura): (u32, u32), jeito: Jeito) -> Result<Option<Vec<u8>>, Falha> {
        let pedido = Pedido::Previa { caminho: caminho.into(), senha: senha.into(), numero, largura, altura, jeito };
        self.pedir(pedido).map(|(abriu, imagem): (bool, _)| abriu.then_some(imagem))
    }

    pub fn impressoras(&self) -> Result<Vec<Impressora>, Falha> {
        self.carta(Pedido::Impressoras)
    }

    pub fn o_que_faz(&self, impressora: &str) -> Result<OQueFaz, Falha> {
        self.carta(Pedido::OQueFaz { impressora: impressora.into() })
    }

    /// Imprime o trabalho inteiro e só volta quando o Windows o aceitou, com o que a impressora diz de si. Chama
    /// `ao_andar` depois de cada lado, com quantos já foram. `parar` desiste no meio, e a fila fica sem ele.
    ///
    /// Use uma oficina só para isto: esta fica ocupada até o fim.
    pub fn imprimir(&self, caminho: &Path, senha: &str, mut trabalho: Trabalho, parar: &AtomicBool, mut ao_andar: impl FnMut(usize)) -> Result<Option<Situacao>, Falha> {
        let lados = std::mem::take(&mut trabalho.lados);
        let resultado = (|| {
            // Aqui o driver pode abrir uma janela dele e esperar a pessoa.
            self.sem_pressa::<()>(Pedido::ComecarImpressao { caminho: caminho.into(), senha: senha.into(), trabalho }, parar)?;
            for (i, lado) in lados.into_iter().enumerate() {
                self.sem_pressa::<()>(Pedido::ImprimirLado { lado }, parar)?;
                ao_andar(i + 1);
            }
            self.sem_pressa(Pedido::AcabarImpressao, parar)
        })();
        // Uma impressão que falhou já se desfez do lado de lá; a que a pessoa parou entre dois lados, ainda não.
        if resultado.as_ref().is_err_and(|f| f.motivo == Motivo::Cancelou) && self.esta_viva() {
            let _ = self.carta::<()>(Pedido::LargarImpressao);
        }
        resultado
    }

    /// Monta um PDF novo, só na memória, e diz o que ele deixou para trás. Chama `ao_andar` com quantos dos PDFs já
    /// entraram. `parar` desiste no meio.
    ///
    /// Use uma oficina só para isto. Montar várias vezes a partir do mesmo PDF não o lê de novo.
    pub fn montar(&self, montagem: &Montagem, parar: &AtomicBool, mut ao_andar: impl FnMut(usize)) -> Result<(Vec<Aviso>, Vec<u8>), Falha> {
        let passos = montagem.em_passos()?;
        self.sem_pressa::<()>(Pedido::LargarMontagem, parar)?;
        for (i, passo) in passos.into_iter().enumerate() {
            self.sem_pressa::<()>(Pedido::Montar { passo }, parar)?;
            ao_andar(i + 1);
        }
        let Montagem { numeros, imagens, desenhos, marca, .. } = montagem.clone();
        self.sem_pressa_com_anexo(Pedido::AcabarMontagem { numeros, imagens, desenhos, marca }, parar)
    }

    /// Um PDF com uma página por imagem, já conferido. `ao_andar` recebe quantas já entraram, e a que falhar é a
    /// seguinte. `parar` desiste no meio.
    ///
    /// Use uma oficina só para isto: esta fica ocupada até o fim.
    pub fn imagens_em_pdf(&self, folhas: Vec<FolhaDeImagem>, parar: &AtomicBool, mut ao_andar: impl FnMut(usize)) -> Result<Vec<u8>, Falha> {
        let parou = || parar.load(Ordering::Relaxed).then(|| Falha::nova(Motivo::Cancelou, "a pessoa parou"));
        let passo = |pedido| {
            if let Some(falha) = parou() {
                return Err(falha);
            }
            self.pedir_ate::<Value>(pedido, &[], self.tempo, Some(parar))
        };
        passo(Pedido::ComecarImagens)?;
        for (i, folha) in folhas.into_iter().enumerate() {
            passo(Pedido::PorImagem { folha })?;
            ao_andar(i + 1);
        }
        passo(Pedido::AcabarImagens).map(|(_, pdf)| pdf)
    }

    /// Imprime em PDF as páginas que a interface montou. `bytes`: as partes, na ordem, uma atrás da outra.
    ///
    /// Use uma oficina só para isto: o navegador fica aberto nela, com uma pasta temporária, até ela se fechar.
    pub fn imprimir_folhas(&self, paginas: usize, partes: Vec<Parte>, bytes: &[u8], parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        let pasta = self.pasta()?;
        self.pedir_ate(Pedido::ImprimirFolhas { pasta, paginas, partes }, bytes, SEM_PRESSA.max(self.tempo), Some(parar)).map(|((), pdf)| pdf)
    }

    /// A pasta temporária desta oficina, criada na primeira vez.
    fn pasta(&self) -> Result<PathBuf, Falha> {
        let mut vaga = self.pasta.lock().unwrap_or_else(|e| e.into_inner());
        let pasta = match &mut *vaga {
            Some(p) => p,
            vazia => vazia.insert(Pasta::nova().map_err(|e| Falha::nova(Motivo::Outro, format!("a pasta temporária: {e}")))?),
        };
        Ok(pasta.caminho().into())
    }

    /// Uma cópia que só abre com a senha `nova`. Num PDF grande demora: use uma oficina só para isto, e `parar` desiste.
    pub fn colocar_senha(&self, caminho: &Path, senha: &str, nova: &str, parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        self.arquivo_novo(Pedido::ColocarSenha { caminho: caminho.into(), senha: senha.into(), nova: nova.into() }, parar)
    }

    /// Uma cópia que abre sem senha e em que tudo pode.
    pub fn tirar_senha(&self, caminho: &Path, senha: &str, parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        self.arquivo_novo(Pedido::TirarSenha { caminho: caminho.into(), senha: senha.into() }, parar)
    }

    /// Uma cópia com o texto reconhecido por trás das imagens. `pdf`: os bytes em que se leu, para nada sair do lugar.
    pub fn por_texto(&self, pdf: &[u8], senha: &str, paginas: Vec<PaginaLida>, parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        let pedido = Pedido::PorTexto { senha: senha.into(), paginas };
        self.pedir_ate(pedido, pdf, SEM_PRESSA.max(self.tempo), Some(parar)).map(|((), novo)| novo)
    }

    /// Abre o PDF e mede quanto cada foto pode encolher. Depois, `diminuir` faz a cópia do tamanho que se quiser. Chama
    /// `ao_andar` com quanto já foi, de 0 a 1.
    ///
    /// Use uma oficina só para isto: o PDF fica aberto nela até ela descansar.
    pub fn medir_fotos(&self, caminho: &Path, senha: &str, parar: &AtomicBool, ao_andar: impl FnMut(f64)) -> Result<(), Falha> {
        self.sem_pressa::<()>(Pedido::ComecarDiminuir { caminho: caminho.into(), senha: senha.into() }, parar)?;
        self.andar_ate_o_fim(Pedido::AndarDiminuir, parar, ao_andar)
    }

    /// Uma cópia com até `limite` bytes, ou o mais perto disso. Vem vazia quando não sairia menor que o original.
    pub fn diminuir(&self, limite: usize, parar: &AtomicBool, mut ao_andar: impl FnMut(f64)) -> Result<(Diminuido, Vec<u8>), Falha> {
        self.sem_pressa::<()>(Pedido::EscolherTamanho { limite }, parar)?;
        loop {
            self.andar_ate_o_fim(Pedido::AndarDiminuir, parar, &mut ao_andar)?;
            let fim = Pedido::AcabarDiminuir { limite };
            if let (Some(resumo), pdf) = self.pedir_ate(fim, &[], SEM_PRESSA.max(self.tempo), Some(parar))? {
                return Ok((resumo, pdf));
            }
        }
    }

    /// Uma cópia em PDF/A, já conferida, e o que ela não tem mais. Vem vazia quando o PDF já era um PDF/A. Chama `ao_andar`
    /// com quanto já foi, de 0 a 1.
    ///
    /// Use uma oficina só para isto: o PDF fica aberto nela até ela descansar.
    pub fn em_pdf_a(&self, caminho: &Path, senha: &str, parar: &AtomicBool, ao_andar: impl FnMut(f64)) -> Result<(Convertido, Vec<u8>), Falha> {
        self.sem_pressa::<()>(Pedido::ComecarPdfA { caminho: caminho.into(), senha: senha.into() }, parar)?;
        self.andar_ate_o_fim(Pedido::AndarPdfA, parar, ao_andar)?;
        self.sem_pressa_com_anexo(Pedido::AcabarPdfA, parar)
    }

    /// Abre o PDF para cobrir dados nele, e devolve quantas páginas tem.
    ///
    /// Use uma oficina só para isto: o PDF fica aberto nela até ela descansar.
    pub fn abrir_para_cobrir(&self, pdf: &[u8], senha: &str, parar: &AtomicBool) -> Result<usize, Falha> {
        self.pedir_ate(Pedido::ComecarCobrir { senha: senha.into() }, pdf, SEM_PRESSA.max(self.tempo), Some(parar)).map(|(paginas, _)| paginas)
    }

    /// As letras de algumas páginas a partir de `de`, e a primeira página que faltou. A forma está em
    /// [`crate::cobrir::letras`].
    pub fn letras_para_cobrir(&self, de: usize, parar: &AtomicBool) -> Result<(usize, Vec<u8>), Falha> {
        self.sem_pressa_com_anexo(Pedido::LetrasParaCobrir { de }, parar)
    }

    /// Uma cópia sem o que está nos trechos, já conferida. Chama `ao_andar` com quanto já foi, de 0 a 1.
    pub fn cobrir(&self, trechos: Vec<Trecho>, parar: &AtomicBool, ao_andar: impl FnMut(f64)) -> Result<(Coberto, Vec<u8>), Falha> {
        self.sem_pressa::<()>(Pedido::Cobrir { trechos }, parar)?;
        self.andar_ate_o_fim(Pedido::AndarCobrir, parar, ao_andar)?;
        self.sem_pressa_com_anexo(Pedido::AcabarCobrir, parar)
    }

    fn andar_ate_o_fim(&self, passo: Pedido, parar: &AtomicBool, mut ao_andar: impl FnMut(f64)) -> Result<(), Falha> {
        loop {
            let foi: f64 = self.sem_pressa(passo.clone(), parar)?;
            ao_andar(foi);
            if foi >= 1.0 {
                return Ok(());
            }
        }
    }

    fn arquivo_novo(&self, pedido: Pedido, parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        self.pedir_ate(pedido, &[], SEM_PRESSA.max(self.tempo), Some(parar)).map(|((), pdf)| pdf)
    }

    /// Fecha o outro processo e devolve a memória dele. O próximo pedido sobe outro.
    pub fn descansar(&self) {
        *self.viva.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    fn esta_viva(&self) -> bool {
        self.viva.lock().unwrap_or_else(|e| e.into_inner()).is_some()
    }

    fn carta<T: DeserializeOwned>(&self, pedido: Pedido) -> Result<T, Falha> {
        self.pedir(pedido).map(|(carta, _)| carta)
    }

    fn sem_pressa<T: DeserializeOwned>(&self, pedido: Pedido, parar: &AtomicBool) -> Result<T, Falha> {
        self.sem_pressa_com_anexo(pedido, parar).map(|(carta, _)| carta)
    }

    fn sem_pressa_com_anexo<T: DeserializeOwned>(&self, pedido: Pedido, parar: &AtomicBool) -> Result<(T, Vec<u8>), Falha> {
        self.com_anexo_em(SEM_PRESSA.max(self.tempo), pedido, parar)
    }

    fn com_anexo_em<T: DeserializeOwned>(&self, tempo: Duration, pedido: Pedido, parar: &AtomicBool) -> Result<(T, Vec<u8>), Falha> {
        if parar.load(Ordering::Relaxed) {
            return Err(Falha::nova(Motivo::Cancelou, "a pessoa parou"));
        }
        self.pedir_ate(pedido, &[], tempo, Some(parar))
    }

    fn pedir<T: DeserializeOwned>(&self, pedido: Pedido) -> Result<(T, Vec<u8>), Falha> {
        self.pedir_ate(pedido, &[], self.tempo, None)
    }

    /// Um pedido de cada vez. Se a oficina cair ou se prender, este volta com erro e o próximo sobe outra.
    fn pedir_ate<T: DeserializeOwned>(&self, pedido: Pedido, anexo: &[u8], tempo: Duration, parar: Option<&AtomicBool>) -> Result<(T, Vec<u8>), Falha> {
        let mut vaga = self.viva.lock().unwrap_or_else(|e| e.into_inner());
        // Se ela morreu à toa, entre dois pedidos, ninguém precisa saber.
        if vaga.as_mut().is_some_and(|v| !matches!(v.filho.try_wait(), Ok(None))) {
            *vaga = None;
        }
        let viva = match &mut *vaga {
            Some(v) => v,
            vazia => vazia.insert(Viva::subir(&self.programa)?),
        };
        match viva.perguntar(pedido, anexo, tempo, parar) {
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
    pub(crate) fn subir(programa: &Path) -> Result<Self, Falha> {
        let mut comando = Command::new(programa);
        comando.arg("--oficina").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            comando.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
        }
        let nao_subiu = |o_que: String| Falha::nova(Motivo::Caiu, format!("a oficina não subiu: {o_que}"));
        let mut filho = comando.spawn().map_err(|e| nao_subiu(e.to_string()))?;
        #[cfg(windows)]
        crate::teto::por(&filho);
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

    /// `Err` quando esta oficina não serve mais. Se a pessoa mandar parar, espera só mais um pouco pela resposta.
    pub(crate) fn perguntar(&mut self, pedido: Pedido, anexo: &[u8], tempo: Duration, parar: Option<&AtomicBool>) -> Result<(Result<Value, Falha>, Vec<u8>), Falha> {
        self.ultimo += 1;
        let caiu = |o_que: &str| Falha::nova(Motivo::Caiu, o_que);
        // Consertar, montar ou converter um PDF não deixa nada pela metade fora deste processo: pode acabar na hora. O Word se fecha por trás.
        let monta = matches!(pedido, Pedido::Consertar { .. } | Pedido::ComecarPdfA { .. } | Pedido::AndarPdfA | Pedido::AcabarPdfA | Pedido::LargarMontagem | Pedido::Montar { .. } | Pedido::AcabarMontagem { .. } | Pedido::ImprimirFolhas { .. } | Pedido::AbrirWord { .. } | Pedido::ConverterNoWord { .. });
        let desiste = if monta { Duration::ZERO } else { DESISTE };
        escrever(&mut self.entrada, &Numerado { numero: self.ultimo, conteudo: pedido }, anexo).map_err(|e| caiu(&e.to_string()))?;
        let (inicio, mut parou) = (Instant::now(), None);
        let resposta = loop {
            let falta = tempo.saturating_sub(inicio.elapsed());
            let resposta = self.respostas.recv_timeout(if parar.is_some() { falta.min(PASSO) } else { falta });
            if !matches!(resposta, Err(RecvTimeoutError::Timeout)) || inicio.elapsed() >= tempo {
                break resposta;
            }
            if parar.is_some_and(|p| p.load(Ordering::Relaxed)) && parou.get_or_insert_with(Instant::now).elapsed() >= desiste {
                return Err(Falha::nova(Motivo::Cancelou, "a pessoa parou no meio do pedido"));
            }
        };
        match resposta {
            Ok((Numerado { numero, conteudo }, anexo)) if numero == self.ultimo => Ok((conteudo, anexo)),
            Ok(_) => Err(caiu("respondeu a outro pedido")),
            Err(RecvTimeoutError::Timeout) => Err(Falha::nova(Motivo::Demorou, "a oficina não respondeu a tempo")),
            Err(RecvTimeoutError::Disconnected) => Err(caiu("a oficina caiu no meio do pedido")),
        }
    }
}

impl Viva {
    /// O último pedido: espera por ele, mesmo que ela ainda esteja respondendo a outro.
    pub(crate) fn despedir(&mut self, pedido: Pedido, tempo: Duration) {
        self.ultimo += 1;
        let inicio = Instant::now();
        if escrever(&mut self.entrada, &Numerado { numero: self.ultimo, conteudo: pedido }, &[]).is_ok() {
            while self.respostas.recv_timeout(tempo.saturating_sub(inicio.elapsed())).is_ok_and(|(r, _)| r.numero != self.ultimo) {}
        }
    }
}

impl Drop for Viva {
    fn drop(&mut self) {
        let _ = self.filho.kill();
        let _ = self.filho.wait();
    }
}
