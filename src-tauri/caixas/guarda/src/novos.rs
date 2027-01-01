//! Os arquivos novos que as ferramentas fazem. Nascem ao lado dos da pessoa, sempre pela [`criar`](crate::criar), que
//! nunca passa por cima: se o nome já existe, o novo vira "Horta em vasos (2).docx".

use crate::{criar_com, limpar_sobras, Marca, NaoGravou, Parada};
use std::fs;
use std::path::{Path, PathBuf};

/// Os tipos que as ferramentas fazem, e como cada um começa. A interface não cria nenhum outro.
const TIPOS: [(&str, &[u8]); 6] = [
    ("pdf", b"%PDF-"),
    ("docx", b"PK\x03\x04"),
    ("xlsx", b"PK\x03\x04"),
    ("png", b"\x89PNG\r\n\x1a\n"),
    ("jpg", b"\xff\xd8\xff"),
    // As anotações: o nome do PDF vem sempre no alto, como título.
    ("md", b"# "),
];

/// O que o Windows aguenta, contado como ele conta (em UTF-16). Um caminho maior até se grava, mas o Word e o Explorador
/// não o abrem.
const MAIOR_NOME: usize = 255;
const MAIOR_CAMINHO: usize = 259;

/// Por que um arquivo novo não foi criado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NaoCriou {
    /// O Windows não aceita este nome.
    NomeProibido,
    /// O nome, ou a pasta e o nome juntos, passam do que o Windows aguenta.
    CaminhoLongo,
    /// Não é um dos tipos que as ferramentas fazem, ou o conteúdo não é do tipo que o nome diz.
    TipoErrado,
    Gravacao(NaoGravou),
}

impl NaoCriou {
    /// A palavra que a interface conhece (`MOTIVOS_DE_SALVAR`, em src/ponte/salvar.ts; um teste confere).
    pub fn palavra(&self) -> &'static str {
        match self {
            Self::NomeProibido => "nome-proibido",
            Self::CaminhoLongo => "caminho-longo",
            Self::TipoErrado => "tipo-errado",
            Self::Gravacao(NaoGravou::SoLeitura) => "so-leitura",
            Self::Gravacao(NaoGravou::Trancado) => "trancado",
            Self::Gravacao(NaoGravou::Sumiu) => "sumiu",
            Self::Gravacao(NaoGravou::SemEspaco) => "sem-espaco",
            Self::Gravacao(NaoGravou::JaExiste | NaoGravou::MudouNoDisco | NaoGravou::Outro(_)) => "outro",
        }
    }
}

impl From<NaoGravou> for NaoCriou {
    fn from(n: NaoGravou) -> Self {
        Self::Gravacao(n)
    }
}

/// Um arquivo que acabou de ser criado aqui.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Novo {
    pub caminho: PathBuf,
    marca: Marca,
}

impl Novo {
    /// Apaga o arquivo, mas só se ele ainda é, byte a byte, o que foi criado. Serve para desfazer um grupo que não se
    /// completou.
    pub fn desfazer(self) {
        if Marca::do_arquivo(&self.caminho).is_ok_and(|agora| agora == self.marca) {
            let _ = fs::remove_file(&self.caminho);
        }
    }
}

/// Cria o arquivo na pasta, com este nome ou, se ele já existe, com o primeiro número livre.
pub fn criar_novo(pasta: &Path, nome: &str, conteudo: &[u8]) -> Result<Novo, NaoCriou> {
    criar_novo_com(pasta, nome, conteudo, &mut |_| Ok(()))
}

pub(crate) fn criar_novo_com(pasta: &Path, nome: &str, conteudo: &[u8], parada: Parada) -> Result<Novo, NaoCriou> {
    let comeco = tipo_de(nome).ok_or(NaoCriou::TipoErrado)?;
    if !conteudo.starts_with(comeco) {
        return Err(NaoCriou::TipoErrado);
    }
    loop {
        let livre = nome_livre(nome, |n| existe(&pasta.join(n)));
        conferir_nome(pasta, &livre)?;
        let caminho = pasta.join(livre);
        match criar_com(&caminho, conteudo, parada) {
            Ok(marca) => {
                limpar_sobras(&caminho);
                return Ok(Novo { caminho, marca });
            }
            // Alguém criou um com esse nome neste instante: o próximo número serve.
            Err(NaoGravou::JaExiste) if existe(&caminho) => continue,
            Err(e) => return Err(e.into()),
        }
    }
}

/// Como os arquivos se chamariam se fossem criados agora, para a tela já mostrar o nome certo. Dois do mesmo grupo não
/// recebem o mesmo nome.
pub fn nomes_livres(pasta: &Path, nomes: &[String]) -> Vec<String> {
    let mut dados: Vec<String> = Vec::with_capacity(nomes.len());
    for nome in nomes {
        // O Windows não separa maiúsculas de minúsculas.
        let livre = nome_livre(nome, |n| existe(&pasta.join(n)) || dados.iter().any(|d| d.to_lowercase() == n.to_lowercase()));
        dados.push(livre);
    }
    dados
}

fn existe(caminho: &Path) -> bool {
    fs::symlink_metadata(caminho).is_ok()
}

fn nome_livre(nome: &str, ocupado: impl Fn(&str) -> bool) -> String {
    if !ocupado(nome) {
        return nome.into();
    }
    let (base, final_) = nome.rsplit_once('.').map_or((nome, String::new()), |(b, f)| (b, format!(".{f}")));
    (2u32..).map(|n| format!("{base} ({n}){final_}")).find(|n| !ocupado(n)).unwrap_or_else(|| nome.into())
}

/// Como começa um arquivo do tipo que o nome diz, se for um dos nossos.
fn tipo_de(nome: &str) -> Option<&'static [u8]> {
    let (_, final_) = nome.rsplit_once('.')?;
    TIPOS.iter().find(|(tipo, _)| final_.eq_ignore_ascii_case(tipo)).map(|(_, comeco)| *comeco)
}

fn conferir_nome(pasta: &Path, nome: &str) -> Result<(), NaoCriou> {
    let letra_proibida = |c: char| c < ' ' || r#"<>:"/\|?*"#.contains(c);
    // "CON", "COM1" e outros são aparelhos para o Windows, com qualquer final.
    let base = nome.split('.').next().unwrap_or("").trim_end().to_uppercase();
    let aparelho = matches!(base.as_str(), "" | "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || ["COM", "LPT"].iter().any(|a| {
            base.strip_prefix(a).is_some_and(|n| n.chars().count() == 1 && n.contains(|c: char| c.is_ascii_digit() || "¹²³".contains(c)))
        });
    if aparelho || nome.contains(letra_proibida) || nome.ends_with(['.', ' ']) {
        return Err(NaoCriou::NomeProibido);
    }
    let conta = |t: &str| t.encode_utf16().count();
    if conta(nome) > MAIOR_NOME || conta(&pasta.to_string_lossy()) + 1 + conta(nome) > MAIOR_CAMINHO {
        return Err(NaoCriou::CaminhoLongo);
    }
    Ok(())
}
