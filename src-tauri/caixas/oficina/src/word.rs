//! O Word da pessoa, escondido, faz o PDF de um arquivo dela (src-tauri/src/word_em_pdf.rs): é o único jeito de sair
//! igual ao que ele mostra. Ele nunca abre o arquivo dela: abre uma cópia sem o que buscaria fora.
//!
//! Quem fala com ele (`automacao.rs`) é um processo só para isto. O Word não é filho dele nem nosso: se um dos dois
//! travar, o outro lado fecha o Word que nós abrimos, e só esse.

mod antigo;
#[cfg(windows)]
mod automacao;
mod limpar;

use crate::cliente::Viva;
use crate::falha::{Falha, Motivo};
use crate::pasta::Pasta;
use crate::pedidos::Pedido;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

/// O nome pelo qual o Windows acha o Word.
pub const WORD: &str = "Word.Application";
/// O Word leva alguns segundos para subir. Se passar disto, está perguntando alguma coisa a ninguém.
const SUBIR: Duration = Duration::from_secs(60);
/// Quanto se espera, por trás, para o Word parar direito depois que a pessoa desistiu; e depois que ele travou.
const DESPEDIDA: Duration = Duration::from_secs(60);
const TRAVADO: Duration = Duration::from_secs(3);
const PARAR: &str = "parar";

/// Se este computador tem o Word. `nome` é sempre [`WORD`], menos nos testes.
pub fn instalado(nome: &str) -> bool {
    #[cfg(windows)]
    return automacao::instalado(nome);
    #[cfg(not(windows))]
    {
        let _ = nome;
        false
    }
}

/// Antes de o outro processo acabar: o Word que ele abriu não fica para trás.
pub(crate) fn ao_sumir() {
    #[cfg(windows)]
    automacao::ao_sumir();
}

#[derive(Debug, PartialEq)]
pub struct DoWord {
    pub pdf: Vec<u8>,
    /// O arquivo pedia uma figura ou um pedaço de fora, que não se buscou.
    pub cortou: bool,
}

/// Um Word escondido, para um ou mais arquivos. Ao largar isto, ele se fecha, por trás.
pub struct WordEscondido {
    programa: PathBuf,
    nome: String,
    aberto: Option<(Viva, Pasta)>,
    feitos: u32,
}

impl WordEscondido {
    /// `programa`: o mesmo de [`crate::Oficina::nova`]. O Word só sobe no primeiro arquivo.
    pub fn novo(programa: PathBuf, nome: &str) -> Self {
        Self { programa, nome: nome.into(), aberto: None, feitos: 0 }
    }

    /// `arquivo`: o conteúdo de um .docx ou de um .doc. `prazo`: passou dele, o Word se dá por travado.
    pub fn converter(&mut self, arquivo: &[u8], prazo: Duration, parar: &AtomicBool) -> Result<DoWord, Falha> {
        let (copia, final_do_nome, cortou) = preparar(arquivo)?;
        if self.aberto.is_none() {
            let pasta = Pasta::nova().map_err(|e| nao_deu(format!("a pasta temporária: {e}")))?;
            let pedido = Pedido::AbrirWord { word: self.nome.clone(), pasta: pasta.caminho().into() };
            self.aberto = Some((Viva::subir(&self.programa)?, pasta));
            self.pedir(pedido, SUBIR.min(prazo), parar)?;
        }
        self.feitos += 1;
        let copia_em = self.aberto.as_ref().unwrap().1.caminho().join(format!("documento-{}.{final_do_nome}", self.feitos));
        std::fs::write(&copia_em, copia).map_err(|e| nao_deu(format!("a cópia: {e}")))?;
        self.pedir(Pedido::ConverterNoWord { copia: copia_em }, prazo, parar).map(|pdf| DoWord { pdf, cortou })
    }

    /// Se não deu, o Word pode ter ficado mal: o arquivo seguinte sobe outro.
    fn pedir(&mut self, pedido: Pedido, prazo: Duration, parar: &AtomicBool) -> Result<Vec<u8>, Falha> {
        let respondeu = self.aberto.as_mut().unwrap().0.perguntar(pedido, &[], prazo, Some(parar));
        let espera = match &respondeu {
            Ok(_) => None,
            Err(f) if f.motivo == Motivo::Cancelou => Some(DESPEDIDA),
            Err(_) => Some(TRAVADO),
        };
        let feito = respondeu.and_then(|(conteudo, pdf)| conteudo.map(|_| pdf));
        if feito.is_err() {
            self.largar(espera);
        }
        feito
    }

    /// `no_meio`: ele ainda está fazendo alguma coisa, e quanto se espera por ela.
    fn largar(&mut self, no_meio: Option<Duration>) {
        let Some((mut viva, pasta)) = self.aberto.take() else { return };
        if no_meio.is_some() {
            let _ = std::fs::write(pasta.caminho().join(PARAR), "");
        }
        std::thread::spawn(move || {
            viva.despedir(Pedido::FecharWord, no_meio.unwrap_or(DESPEDIDA));
            // Aqui o outro processo acaba, de um jeito ou de outro, e o Word que sobrou também.
            drop(viva);
            #[cfg(windows)]
            automacao::matar_o_da(pasta.caminho());
            drop(pasta);
        });
    }
}

impl Drop for WordEscondido {
    fn drop(&mut self) {
        self.largar(None);
    }
}

fn nao_deu(o_que: impl Into<String>) -> Falha {
    Falha::nova(Motivo::Outro, o_que)
}

/// A cópia que o Word vai abrir, o final do nome dela e se faltou algo que só existia fora.
fn preparar(arquivo: &[u8]) -> Result<(Vec<u8>, &'static str, bool), Falha> {
    if arquivo.starts_with(b"PK") {
        let l = limpar::docx(arquivo).ok_or_else(|| nao_deu("não dá para saber o que este arquivo busca fora"))?;
        return Ok((l.bytes, "docx", l.cortou));
    }
    match antigo::doc(arquivo) {
        antigo::Antigo::Limpo(bytes) => Ok((bytes, "doc", false)),
        antigo::Antigo::ComSenha => Err(Falha::nova(Motivo::PedeSenha, "o arquivo do Word tem senha")),
        antigo::Antigo::NaoSeEntende => Err(nao_deu("não é um arquivo do Word que se entenda")),
    }
}

/// Do lado de lá: o Word aberto fica guardado para o arquivo seguinte.
#[cfg(windows)]
mod do_lado_de_la {
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        static ABERTO: RefCell<Option<(automacao::Word, PathBuf)>> = const { RefCell::new(None) };
    }

    pub fn abrir(word: &str, pasta: PathBuf) -> Result<(), Falha> {
        let aberto = automacao::Word::abrir(word, &pasta).map_err(nao_deu)?;
        ABERTO.set(Some((aberto, pasta)));
        Ok(())
    }

    pub fn converter(copia: &Path) -> Result<Vec<u8>, Falha> {
        let pdf = copia.with_extension("pdf");
        let feito = ABERTO.with_borrow(|aberto| {
            let (word, pasta) = aberto.as_ref().ok_or("o Word não está aberto")?;
            word.exportar(copia, &pdf, || pasta.join(PARAR).exists())
        });
        let bytes = feito.map_err(nao_deu).and_then(|()| std::fs::read(&pdf).map_err(|e| nao_deu(format!("o PDF do Word: {e}"))));
        let _ = std::fs::remove_file(copia);
        let _ = std::fs::remove_file(&pdf);
        let bytes = bytes?;
        if crate::pdfium::motor()?.abrir(&bytes, None)?.paginas() == 0 {
            return Err(nao_deu("o PDF do Word veio sem páginas"));
        }
        Ok(bytes)
    }

    pub fn fechar() {
        ABERTO.take();
    }
}

#[cfg(windows)]
pub(crate) use do_lado_de_la::{abrir, converter, fechar};

#[cfg(not(windows))]
pub(crate) fn abrir(_: &str, _: PathBuf) -> Result<(), Falha> {
    Err(nao_deu("só há Word no Windows"))
}

#[cfg(not(windows))]
pub(crate) fn converter(_: &Path) -> Result<Vec<u8>, Falha> {
    Err(nao_deu("só há Word no Windows"))
}

#[cfg(not(windows))]
pub(crate) fn fechar() {}
