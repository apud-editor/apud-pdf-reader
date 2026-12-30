//! A gravação segura. Todo arquivo da pessoa que o leitor grava passa por aqui, e só por aqui.
//! As promessas, na ordem de importância:
//!
//! 1. Nunca sobra meio arquivo: grava num temporário na mesma pasta, confere, e só então troca.
//! 2. Nunca passa por cima do que outro programa mudou depois que o leitor abriu.
//! 3. Quando não dá para gravar, diz o motivo; nunca finge que gravou.
//!
//! O temporário nasce como cópia do original, e a troca é uma só operação do sistema (renomear por cima). Assim, em
//! qualquer instante, o nome do arquivo aponta para o antigo inteiro ou para o novo inteiro, e a data de criação, as
//! permissões e as marcas do Windows vão junto. O nome do temporário termina em `.tmp`, que o OneDrive não envia:
//! ele só vê um arquivo, com o mesmo nome, que mudou.

mod grupos;
mod marca;
mod motivo;
mod novos;
mod rascunhos;
mod sistema;
#[cfg(test)]
mod testes;

pub use grupos::Grupos;
pub use marca::Marca;
pub use motivo::NaoGravou;
pub use novos::{criar_novo, nomes_livres, NaoCriou, Novo};
pub use rascunhos::{achar_rascunho, apagar_rascunho, guardar_rascunho, varrer_rascunhos};

use motivo::Onde;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Quanto se espera, ao todo cerca de 1,5 s, por um arquivo trancado. O antivírus e o OneDrive costumam segurá-lo
/// por um instante logo depois de uma gravação.
const ESPERAS: [Duration; 5] = [
    Duration::from_millis(50),
    Duration::from_millis(100),
    Duration::from_millis(200),
    Duration::from_millis(400),
    Duration::from_millis(800),
];

/// Os momentos em que a energia pode cair. Só os testes param neles.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Passo {
    Conferiu,
    CriouTemporario,
    Copiou,
    Acrescentou,
    ConferiuTemporario,
    VaiTrocar,
    Trocou,
}

type Parada<'a> = &'a mut dyn FnMut(Passo) -> io::Result<()>;

/// Lê o arquivo inteiro, com a mesma paciência de quem grava com um arquivo trancado por um instante.
pub fn ler(caminho: &Path) -> Result<Vec<u8>, NaoGravou> {
    insistindo(|| fs::read(caminho).map_err(|e| Onde::Original.motivo(e)))
}

/// O arquivo aceita mudanças? Pergunta ao sistema sem escrever nada, nem nele nem na pasta: os bytes e a data continuam
/// os mesmos. Um "sim" não promete que a gravação vai dar certo; um [`NaoGravou::SoLeitura`] diz que não vai.
pub fn aceita_mudancas(caminho: &Path) -> Result<(), NaoGravou> {
    let original = fs::canonicalize(caminho).map_err(|e| Onde::Original.motivo(e))?;
    sistema::travar(&original).map_err(|e| Onde::Original.motivo(e))?;
    // Quem grava faz um temporário ao lado e troca. Só o "não" claro vale: há disco de rede que nem responde a isto.
    match original.parent().map(sistema::pasta_deixa_criar) {
        Some(Err(e)) if e.kind() == io::ErrorKind::PermissionDenied => Err(NaoGravou::SoLeitura),
        _ => Ok(()),
    }
}

/// Acrescenta `final_novo` no fim do arquivo. `aberto` é a marca do arquivo quando o leitor o leu: se o que está no
/// disco já não for aquilo, recusa com [`NaoGravou::MudouNoDisco`]. Devolve a marca do arquivo como ficou.
pub fn acrescentar(caminho: &Path, aberto: &Marca, final_novo: &[u8]) -> Result<Marca, NaoGravou> {
    acrescentar_com(caminho, aberto, final_novo, &mut |_| Ok(()))
}

pub(crate) fn acrescentar_com(caminho: &Path, aberto: &Marca, final_novo: &[u8], parada: Parada) -> Result<Marca, NaoGravou> {
    // O arquivo de verdade, se o caminho for um atalho do sistema: trocar o atalho por um arquivo faria dois.
    let original = fs::canonicalize(caminho).map_err(|e| Onde::Original.motivo(e))?;
    let trava = insistindo(|| sistema::travar(&original).map_err(|e| Onde::Original.motivo(e)))?;
    let antes = Retrato::de(&original)?;
    if antes.tamanho != aberto.tamanho {
        return Err(NaoGravou::MudouNoDisco);
    }
    parada(Passo::Conferiu).map_err(|e| Onde::Original.motivo(e))?;

    let na_pasta = |e| Onde::Temporario.motivo(e);
    let temporario = Temporario::novo(&original, &original, Onde::Pasta)?;
    parada(Passo::CriouTemporario).map_err(na_pasta)?;

    insistindo(|| fs::copy(&original, &temporario.caminho).map_err(na_pasta))?;
    parada(Passo::Copiou).map_err(na_pasta)?;

    let mut arquivo = OpenOptions::new().append(true).open(&temporario.caminho).map_err(na_pasta)?;
    arquivo.write_all(final_novo).map_err(na_pasta)?;
    parada(Passo::Acrescentou).map_err(na_pasta)?;
    arquivo.sync_all().map_err(na_pasta)?;
    drop(arquivo);

    // Lê de volta o que foi para o disco. O começo tem de ser, byte a byte, o arquivo que o leitor abriu.
    let (comeco, nova, resto) = marca::ler_de_volta(&temporario.caminho, aberto.tamanho).map_err(na_pasta)?;
    if comeco != *aberto {
        let agora = Marca::do_arquivo(&original).map_err(|e| Onde::Original.motivo(e))?;
        return Err(if agora == *aberto { NaoGravou::Outro("a cópia saiu diferente do original".into()) } else { NaoGravou::MudouNoDisco });
    }
    if resto != final_novo {
        return Err(NaoGravou::Outro("o que foi gravado não é o que se pediu".into()));
    }
    sistema::copiar_datas_e_permissoes(&original, &temporario.caminho).map_err(na_pasta)?;
    parada(Passo::ConferiuTemporario).map_err(na_pasta)?;

    if Retrato::de(&original)? != antes {
        return Err(NaoGravou::MudouNoDisco);
    }
    parada(Passo::VaiTrocar).map_err(|e| Onde::Troca.motivo(e))?;
    trocar(temporario, &original, &antes, trava)?;
    parada(Passo::Trocou).map_err(|e| Onde::Troca.motivo(e))?;
    limpar_sobras(&original);
    Ok(nova)
}

/// Grava um arquivo novo, inteiro ou nada. Se já houver um com esse nome, recusa com [`NaoGravou::JaExiste`]: as
/// ferramentas e o "Salvar uma cópia" nunca passam por cima.
pub fn criar(caminho: &Path, conteudo: &[u8]) -> Result<Marca, NaoGravou> {
    criar_com(caminho, conteudo, &mut |_| Ok(()))
}

pub(crate) fn criar_com(caminho: &Path, conteudo: &[u8], parada: Parada) -> Result<Marca, NaoGravou> {
    let na_pasta = |e| Onde::PastaNova.motivo(e);
    if fs::symlink_metadata(caminho).is_ok() {
        return Err(NaoGravou::JaExiste);
    }
    let temporario = Temporario::novo(caminho, caminho.parent().unwrap_or(Path::new("")), Onde::PastaNova)?;
    parada(Passo::CriouTemporario).map_err(na_pasta)?;
    let mut arquivo = OpenOptions::new().write(true).open(&temporario.caminho).map_err(na_pasta)?;
    arquivo.write_all(conteudo).map_err(na_pasta)?;
    parada(Passo::Acrescentou).map_err(na_pasta)?;
    arquivo.sync_all().map_err(na_pasta)?;
    drop(arquivo);

    let nova = Marca::do_arquivo(&temporario.caminho).map_err(na_pasta)?;
    if nova != Marca::de(conteudo) {
        return Err(NaoGravou::Outro("o que foi gravado não é o que se pediu".into()));
    }
    parada(Passo::VaiTrocar).map_err(na_pasta)?;
    insistindo(|| match sistema::renomear_sem_passar_por_cima(&temporario.caminho, caminho) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Err(NaoGravou::JaExiste),
        outro => outro.map_err(na_pasta),
    })?;
    sistema::firmar_a_pasta(caminho);
    parada(Passo::Trocou).map_err(na_pasta)?;
    Ok(nova)
}

/// Apaga um arquivo que o próprio programa criou para si, com paciência para o antivírus que o segura por um instante.
/// Nunca um da pessoa. Se ele já não está lá, está feito.
pub fn apagar_o_nosso(caminho: &Path) -> Result<(), NaoGravou> {
    insistindo(|| match fs::remove_file(caminho) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(Onde::Temporario.motivo(e)),
        _ => Ok(()),
    })
}

/// Renomeia por cima do original. No Windows a trava, que impede os outros de escrever, fica até o fim; onde o disco
/// não aceita trocar um arquivo travado, ela sai, e o original é conferido mais uma vez.
fn trocar(mut temporario: Temporario, original: &Path, antes: &Retrato, trava: sistema::Trava) -> Result<(), NaoGravou> {
    if fs::rename(&temporario.caminho, original).is_err() {
        drop(trava);
        insistindo(|| {
            if Retrato::de(original)? != *antes {
                return Err(NaoGravou::MudouNoDisco);
            }
            fs::rename(&temporario.caminho, original).map_err(|e| sistema::motivo_da_troca(original, e))
        })?;
    }
    temporario.virou_o_arquivo = true;
    sistema::firmar_a_pasta(original);
    Ok(())
}

fn insistindo<T>(mut tentar: impl FnMut() -> Result<T, NaoGravou>) -> Result<T, NaoGravou> {
    for espera in ESPERAS {
        match tentar() {
            Err(NaoGravou::Trancado) => std::thread::sleep(espera),
            outro => return outro,
        }
    }
    tentar()
}

/// O que muda quando alguém mexe no arquivo, sem precisar ler tudo de novo.
#[derive(Debug, PartialEq)]
struct Retrato {
    tamanho: u64,
    mudado: Option<std::time::SystemTime>,
}

impl Retrato {
    fn de(caminho: &Path) -> Result<Self, NaoGravou> {
        let m = fs::metadata(caminho).map_err(|e| Onde::Original.motivo(e))?;
        if !m.is_file() {
            return Err(NaoGravou::Outro("não é um arquivo".into()));
        }
        Ok(Self { tamanho: m.len(), mudado: m.modified().ok() })
    }
}

/// O arquivo em que se grava antes da troca. Se algo der errado, some sozinho.
struct Temporario {
    caminho: PathBuf,
    /// Enquanto isto não existir, o temporário pode ser o único exemplar, e não se apaga.
    protege: PathBuf,
    virou_o_arquivo: bool,
}

impl Temporario {
    fn novo(destino: &Path, protege: &Path, onde: Onde) -> Result<Self, NaoGravou> {
        let pasta = destino.parent().ok_or(NaoGravou::Sumiu)?;
        for tentativa in 0..100u32 {
            let caminho = pasta.join(format!("{}{:08x}.tmp", comeco_do_temporario(destino), sorteio(tentativa)));
            match File::create_new(&caminho) {
                Ok(_) => return Ok(Self { caminho, protege: protege.into(), virou_o_arquivo: false }),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(onde.motivo(e)),
            }
        }
        Err(NaoGravou::Outro("não achei um nome livre para o temporário".into()))
    }
}

impl Drop for Temporario {
    fn drop(&mut self) {
        if !self.virou_o_arquivo && (self.protege.as_os_str().is_empty() || self.protege.exists()) {
            let _ = fs::remove_file(&self.caminho);
        }
    }
}

/// Curto, para caber onde o nome do arquivo já é longo, e diferente para cada arquivo da pasta.
fn comeco_do_temporario(destino: &Path) -> String {
    let nome = destino.file_name().unwrap_or_default().to_string_lossy();
    format!("~leitor-{}-", &Marca::de(nome.as_bytes()).em_letras()[..8])
}

fn sorteio(tentativa: u32) -> u32 {
    use std::hash::{BuildHasher, Hasher};
    // O sorteio que o Rust já faz para as suas tabelas: basta para um nome não se repetir.
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u32(tentativa);
    h.finish() as u32
}

/// Apaga o que uma queda antiga deixou para trás, só deste arquivo, e só depois de ele estar gravado e inteiro.
fn limpar_sobras(original: &Path) {
    let comeco = comeco_do_temporario(original);
    let Some(entradas) = original.parent().and_then(|p| fs::read_dir(p).ok()) else { return };
    for entrada in entradas.flatten() {
        let nome = entrada.file_name().to_string_lossy().into_owned();
        let meio = nome.strip_prefix(&comeco).and_then(|r| r.strip_suffix(".tmp"));
        if meio.is_some_and(|m| m.len() == 8 && m.bytes().all(|b| b.is_ascii_hexdigit())) {
            let _ = fs::remove_file(entrada.path());
        }
    }
}
