//! O que o Início lê do disco: quais pastas a pessoa escolheu e que PDFs há nelas. Só lê; nada é copiado, movido nem
//! aberto. O único arquivo que se grava aqui é a lista das pastas, que é do programa.
//!
//! Só usa a biblioteca padrão, para o teste rodar sozinho, sem montar o programa (ver .github/workflows/testes.yml):
//! `rustc --edition 2021 --test src-tauri/src/pastas/disco.rs`

#[path = "procura.rs"]
pub mod procura;

use std::collections::VecDeque;
use std::fs::{self, File, Metadata};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

/// Até onde se entra. Uma pasta de documentos arrumada raramente passa de cinco níveis; os limites existem para quem
/// escolher o disco inteiro.
#[derive(Clone, Copy)]
pub struct Limites {
    pub niveis: usize,
    pub pdfs: usize,
    pub itens: usize,
}

pub const LIMITES: Limites = Limites { niveis: 8, pdfs: 20_000, itens: 300_000 };

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pdf {
    pub caminho: String,
    pub nome: String,
    pub tamanho: u64,
    /// Milésimos de segundo desde 1970.
    pub mudou: u64,
    /// Está só na nuvem: abrir o arquivo faria o Windows baixá-lo.
    pub na_nuvem: bool,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Lista {
    pub pdfs: Vec<Pdf>,
    /// Um limite parou a procura: há mais do que se vê aqui.
    pub cortada: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recusa {
    /// A pessoa não escolheu esta pasta.
    NaoEscolhida,
    Sumiu,
    SemPermissao,
    NaoEPdf,
    NaNuvem,
    GrandeDemais,
    Outro,
}

impl Recusa {
    /// A palavra que a interface recebe (src/ponte/pastas.ts).
    pub fn palavra(self) -> &'static str {
        match self {
            Recusa::NaoEscolhida => "nao-escolhida",
            Recusa::Sumiu => "sumiu",
            Recusa::SemPermissao => "sem-permissao",
            Recusa::NaoEPdf => "nao-e-pdf",
            Recusa::NaNuvem => "na-nuvem",
            Recusa::GrandeDemais => "grande-demais",
            Recusa::Outro => "outro",
        }
    }
}

impl From<io::Error> for Recusa {
    fn from(e: io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => Recusa::Sumiu,
            io::ErrorKind::PermissionDenied => Recusa::SemPermissao,
            _ => Recusa::Outro,
        }
    }
}

/// As marcas do Windows. Vêm junto com o nome quando se lista a pasta, sem tocar no conteúdo.
#[cfg(windows)]
fn marcas(m: &Metadata) -> u32 {
    std::os::windows::fs::MetadataExt::file_attributes(m)
}
#[cfg(not(windows))]
fn marcas(_: &Metadata) -> u32 {
    0
}

/// OFFLINE, RECALL_ON_OPEN e RECALL_ON_DATA_ACCESS: ler o conteúdo o buscaria em outro lugar.
fn so_na_nuvem(marcas: u32) -> bool {
    marcas & (0x1000 | 0x4_0000 | 0x40_0000) != 0
}

/// O mesmo, para quem espera um download (assinado.rs).
#[allow(dead_code)]
pub fn esta_so_na_nuvem(m: &Metadata) -> bool {
    so_na_nuvem(marcas(m))
}

/// HIDDEN e SYSTEM: as pastas de serviço do Windows e dos programas (a AppData é uma delas).
fn escondido(marcas: u32) -> bool {
    marcas & (0x2 | 0x4) != 0
}

fn e_pdf(caminho: &Path) -> bool {
    caminho.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
}

fn mudou(m: &Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

/// Um nome que não é texto de verdade não chegaria inteiro à interface, e abrir pelo nome torto daria em outro arquivo.
fn como_pdf(caminho: &Path, m: &Metadata) -> Option<Pdf> {
    Some(Pdf {
        caminho: caminho.to_str()?.to_owned(),
        nome: caminho.file_name()?.to_str()?.to_owned(),
        tamanho: m.len(),
        mudou: mudou(m),
        na_nuvem: so_na_nuvem(marcas(m)),
    })
}

/// Os PDFs da pasta e das de dentro, os de fora primeiro. Não segue atalhos do sistema (que podem dar voltas), nem entra
/// no que é escondido. Uma pasta de dentro que não se deixa ler fica de fora; a de cima, não: quem pediu fica sabendo.
pub fn listar(raiz: &Path, limites: Limites) -> Result<Lista, Recusa> {
    let mut lista = Lista::default();
    let mut itens = 0;
    let mut leitura = fs::read_dir(raiz)?;
    let mut nivel = 0;
    let mut adiante: VecDeque<(PathBuf, usize)> = VecDeque::new();
    loop {
        for item in leitura {
            itens += 1;
            if itens > limites.itens {
                lista.cortada = true;
                return Ok(lista);
            }
            // No Windows, o tipo e as marcas já vieram com o nome: nada aqui volta ao disco.
            let Ok(item) = item else { continue };
            let Ok(tipo) = item.file_type() else { continue };
            if tipo.is_symlink() || item.file_name().as_encoded_bytes().starts_with(b".") {
                continue;
            }
            let caminho = item.path();
            if tipo.is_dir() {
                if item.metadata().is_ok_and(|m| escondido(marcas(&m))) {
                    continue;
                }
                if nivel < limites.niveis {
                    adiante.push_back((caminho, nivel + 1));
                } else {
                    lista.cortada = true;
                }
            } else if e_pdf(&caminho) {
                let Ok(m) = item.metadata() else { continue };
                if escondido(marcas(&m)) {
                    continue;
                }
                let Some(pdf) = como_pdf(&caminho, &m) else { continue };
                if lista.pdfs.len() == limites.pdfs {
                    lista.cortada = true;
                    return Ok(lista);
                }
                lista.pdfs.push(pdf);
            }
        }
        (leitura, nivel) = loop {
            let Some((pasta, nivel)) = adiante.pop_front() else { return Ok(lista) };
            if let Ok(l) = fs::read_dir(pasta) {
                break (l, nivel);
            }
        };
    }
}

/// O tamanho, a data e se está na nuvem, sem abrir o arquivo.
pub fn ficha(caminho: &Path) -> Result<Pdf, Recusa> {
    if !caminho.is_absolute() || !e_pdf(caminho) {
        return Err(Recusa::NaoEPdf);
    }
    let m = fs::metadata(caminho)?;
    if !m.is_file() {
        return Err(Recusa::NaoEPdf);
    }
    como_pdf(caminho, &m).ok_or(Recusa::Outro)
}

/// Lê o PDF para a capa e para a busca. Nunca faz o Windows baixar um arquivo que está só na nuvem: a marca é conferida
/// aqui, na hora, e não na lista, que pode ser de antes.
pub fn ler_sem_baixar(caminho: &Path, maximo: u64) -> Result<Vec<u8>, Recusa> {
    let f = ficha(caminho)?;
    if f.na_nuvem {
        return Err(Recusa::NaNuvem);
    }
    if f.tamanho > maximo {
        return Err(Recusa::GrandeDemais);
    }
    let mut bytes = Vec::with_capacity(f.tamanho as usize);
    // Um arquivo que cresce enquanto se lê não passa do combinado.
    File::open(caminho)?.take(maximo + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > maximo {
        return Err(Recusa::GrandeDemais);
    }
    Ok(bytes)
}

/// No Windows, maiúscula e minúscula são a mesma pasta, e as duas barras também.
fn mesma(a: &str, b: &str) -> bool {
    let igual = |s: &str| {
        let s = s.replace('/', "\\");
        let s = s.trim_end_matches('\\');
        if cfg!(windows) { s.to_lowercase() } else { s.to_owned() }
    };
    igual(a) == igual(b)
}

/// O antivírus costuma segurar por um instante o arquivo que acabou de ser gravado.
fn trocar(novo: &Path, antigo: &Path) -> io::Result<()> {
    for espera in [50, 150, 400] {
        if fs::rename(novo, antigo).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(espera));
    }
    fs::rename(novo, antigo)
}

/// AS PASTAS QUE A PESSOA ESCOLHEU, uma por linha, num arquivo do programa. Só o que está aqui se lista.
///
/// Perdê-las é perder algo da pessoa. Por isso cada gravação guarda a anterior ao lado, a troca é uma operação só, e uma
/// lista que não se conseguiu ler nunca é tratada como vazia, para não ser gravada por cima.
pub struct Escolhidas {
    arquivo: PathBuf,
}

const COMECO: &str = "pastas-do-inicio 1";
const FIM: &str = "fim";

impl Escolhidas {
    pub fn em(arquivo: PathBuf) -> Self {
        Escolhidas { arquivo }
    }

    fn anterior(&self) -> PathBuf {
        self.arquivo.with_extension("antes")
    }

    pub fn ler(&self) -> io::Result<Vec<String>> {
        let agora = Self::abrir(&self.arquivo);
        if let Ok(Some(pastas)) = agora {
            return Ok(pastas);
        }
        match (agora, Self::abrir(&self.anterior())) {
            (_, Ok(Some(pastas))) => Ok(pastas),
            (Ok(_), Ok(None)) => Ok(vec![]),
            (Err(e), _) | (_, Err(e)) => Err(e),
        }
    }

    /// Nulo quando o arquivo não existe; erro quando existe e não se deixa ler ou está pela metade.
    fn abrir(arquivo: &Path) -> io::Result<Option<Vec<String>>> {
        let texto = match fs::read_to_string(arquivo) {
            Ok(t) => t,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        texto
            .strip_prefix(COMECO)
            .and_then(|t| t.strip_prefix('\n'))
            .and_then(|t| t.strip_suffix(FIM))
            .map(|t| Some(t.lines().filter(|l| !l.is_empty()).map(str::to_owned).collect()))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "a lista das pastas está estragada"))
    }

    fn gravar(&self, pastas: &[String]) -> io::Result<()> {
        if let Some(pasta) = self.arquivo.parent() {
            fs::create_dir_all(pasta)?;
        }
        let novo = self.arquivo.with_extension("tmp");
        let mut f = File::create(&novo)?;
        f.write_all(format!("{COMECO}\n{}{FIM}", pastas.iter().map(|p| format!("{p}\n")).collect::<String>()).as_bytes())?;
        f.sync_all()?;
        drop(f);
        // Só uma lista boa vira a anterior.
        if matches!(Self::abrir(&self.arquivo), Ok(Some(_))) {
            fs::copy(&self.arquivo, self.anterior())?;
        }
        trocar(&novo, &self.arquivo)
    }

    /// Só o programa chama, com o que a janela do Windows devolveu. Devolve o caminho como ficou na lista.
    pub fn juntar(&self, pasta: &Path) -> Result<String, Recusa> {
        let nova = pasta.to_str().filter(|p| pasta.is_absolute() && !p.contains('\n')).ok_or(Recusa::Outro)?;
        let mut pastas = self.ler_ou_comecar()?;
        if let Some(ja) = pastas.iter().find(|p| mesma(p, nova)) {
            return Ok(ja.clone());
        }
        pastas.push(nova.to_owned());
        self.gravar(&pastas)?;
        Ok(nova.to_owned())
    }

    /// Tira da lista. A pasta e os PDFs continuam onde estão.
    pub fn tirar(&self, pasta: &str) -> Result<(), Recusa> {
        let mut pastas = self.ler_ou_comecar()?;
        let antes = pastas.len();
        pastas.retain(|p| !mesma(p, pasta));
        if pastas.len() < antes {
            self.gravar(&pastas)?;
        }
        Ok(())
    }

    /// As duas cópias estragadas não voltam mais, e a pessoa não pode ficar sem escolher pastas para sempre: a estragada
    /// é guardada com outro nome e a lista recomeça. Um arquivo só trancado continua sendo erro.
    fn ler_ou_comecar(&self) -> Result<Vec<String>, Recusa> {
        match self.ler() {
            Err(e) if e.kind() == io::ErrorKind::InvalidData => {
                let _ = fs::rename(&self.arquivo, self.arquivo.with_extension("estragado"));
                let _ = fs::remove_file(self.anterior());
                Ok(vec![])
            }
            outro => Ok(outro?),
        }
    }

    /// A pasta, se a pessoa a escolheu. Um caminho com ".." não passa: ele diria uma coisa e iria a outra.
    pub fn conferir(&self, pasta: &str) -> Result<PathBuf, Recusa> {
        let caminho = PathBuf::from(pasta);
        if caminho.components().any(|c| c == Component::ParentDir) {
            return Err(Recusa::NaoEscolhida);
        }
        if self.ler()?.iter().any(|p| mesma(p, pasta)) {
            Ok(caminho)
        } else {
            Err(Recusa::NaoEscolhida)
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// Uma pasta de prova, que some no fim.
    struct Prova(PathBuf);
    impl Prova {
        fn nova() -> Self {
            static N: AtomicU32 = AtomicU32::new(0);
            let p = std::env::temp_dir().join(format!("leitor-pastas-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&p).unwrap();
            Prova(p)
        }
        fn por(&self, nome: &str) -> PathBuf {
            let c = self.0.join(nome);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(&c, b"%PDF-1.7").unwrap();
            c
        }
        fn nomes(&self, limites: Limites) -> Vec<String> {
            let mut n: Vec<_> = listar(&self.0, limites).unwrap().pdfs.into_iter().map(|p| p.nome).collect();
            n.sort();
            n
        }
        fn escolhidas(&self) -> Escolhidas {
            Escolhidas::em(self.0.join("dados").join("pastas.txt"))
        }
    }
    impl Drop for Prova {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn acha_os_pdfs_da_pasta_e_das_de_dentro_e_so_eles() {
        let p = Prova::nova();
        for n in ["b.pdf", "A.PDF", "foto.png", "sem-ponto", "pdf", ".escondido.pdf", "dentro/c.pdf", "dentro/mais/d.pdf", ".git/e.pdf"] {
            p.por(n);
        }
        fs::create_dir(p.0.join("pasta.pdf")).unwrap();
        assert_eq!(p.nomes(LIMITES), ["A.PDF", "b.pdf", "c.pdf", "d.pdf"]);
    }

    #[test]
    fn traz_o_caminho_o_tamanho_e_a_data_de_cada_um() {
        let p = Prova::nova();
        let c = p.por("Horta em vãos, canção nº 2.pdf");
        let lista = listar(&p.0, LIMITES).unwrap();
        assert!(!lista.cortada);
        let [pdf] = &lista.pdfs[..] else { panic!("{lista:?}") };
        assert_eq!((pdf.caminho.as_str(), pdf.nome.as_str()), (c.to_str().unwrap(), "Horta em vãos, canção nº 2.pdf"));
        assert_eq!((pdf.tamanho, pdf.na_nuvem), (8, false));
        assert!(pdf.mudou > 1_600_000_000_000, "{}", pdf.mudou);
        assert_eq!(&ficha(&c).unwrap(), pdf);
    }

    #[test]
    fn o_que_mudou_no_disco_aparece_na_lista_seguinte() {
        let p = Prova::nova();
        let (a, _) = (p.por("a.pdf"), p.por("b.pdf"));
        assert_eq!(p.nomes(LIMITES), ["a.pdf", "b.pdf"]);
        fs::remove_file(&a).unwrap();
        fs::write(p.por("c.pdf"), b"%PDF-1.7 maior").unwrap();
        let mut pdfs = listar(&p.0, LIMITES).unwrap().pdfs;
        pdfs.sort_by(|x, y| x.nome.cmp(&y.nome));
        assert_eq!(pdfs.iter().map(|x| (x.nome.as_str(), x.tamanho)).collect::<Vec<_>>(), [("b.pdf", 8), ("c.pdf", 14)]);
    }

    #[test]
    fn para_nos_limites_com_os_mais_de_fora_primeiro_e_diz_que_parou() {
        let p = Prova::nova();
        for n in ["1/2/3/fundo.pdf", "1/meio.pdf", "fora.pdf"] {
            p.por(n);
        }
        let l = listar(&p.0, Limites { niveis: 1, ..LIMITES }).unwrap();
        assert!(l.cortada);
        assert_eq!(l.pdfs.iter().map(|x| x.nome.as_str()).collect::<Vec<_>>(), ["fora.pdf", "meio.pdf"]);
        let l = listar(&p.0, Limites { pdfs: 1, ..LIMITES }).unwrap();
        assert!(l.cortada);
        assert_eq!(l.pdfs[0].nome, "fora.pdf");
        assert!(listar(&p.0, Limites { itens: 1, ..LIMITES }).unwrap().cortada);
    }

    #[test]
    fn milhares_de_arquivos_nao_travam() {
        let p = Prova::nova();
        for i in 0..5_000 {
            fs::write(p.0.join(format!("{i}.{}", if i % 2 == 0 { "pdf" } else { "txt" })), b"").unwrap();
        }
        let comeco = std::time::Instant::now();
        assert_eq!(listar(&p.0, LIMITES).unwrap().pdfs.len(), 2_500);
        assert!(comeco.elapsed().as_secs() < 10, "{:?}", comeco.elapsed());
    }

    #[test]
    fn um_caminho_muito_comprido_se_lista_e_se_le() {
        let p = Prova::nova();
        let pedaco = "pasta-de-nome-bem-comprido-para-passar-do-limite";
        let fundo = (0..7).fold(PathBuf::new(), |c, _| c.join(pedaco)).join("lá no fundo.pdf");
        let c = p.por(fundo.to_str().unwrap());
        assert!(c.as_os_str().len() > 330);
        assert_eq!(p.nomes(LIMITES), ["lá no fundo.pdf"]);
        assert_eq!(ler_sem_baixar(&c, 100).unwrap(), b"%PDF-1.7");
    }

    /// No Windows a junção (`mklink /J`) não pede permissão nenhuma, e é a que aparece nas pastas das pessoas.
    #[test]
    fn um_atalho_em_circulo_nao_prende() {
        let p = Prova::nova();
        p.por("dentro/a.pdf");
        let volta = p.0.join("dentro").join("volta");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&p.0, &volta).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&volta).arg(&p.0).output().unwrap().status.success());
        assert!(volta.join("dentro").join("a.pdf").exists());
        assert_eq!(p.nomes(LIMITES), ["a.pdf"]);
    }

    #[cfg(unix)]
    #[test]
    fn sem_permissao_a_de_dentro_fica_de_fora_e_a_de_cima_diz() {
        use std::os::unix::fs::PermissionsExt;
        let p = Prova::nova();
        p.por("a.pdf");
        let trancada = p.por("trancada/b.pdf").parent().unwrap().to_owned();
        fs::set_permissions(&trancada, fs::Permissions::from_mode(0o000)).unwrap();
        // Quem roda como administrador lê tudo, e aí não há o que provar.
        if fs::read_dir(&trancada).is_err() {
            assert_eq!(p.nomes(LIMITES), ["a.pdf"]);
            assert_eq!(listar(&trancada, LIMITES), Err(Recusa::SemPermissao));
        }
        fs::set_permissions(&trancada, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(Recusa::from(io::Error::from(io::ErrorKind::PermissionDenied)), Recusa::SemPermissao);
    }

    #[test]
    fn a_pasta_que_sumiu_diz_que_sumiu() {
        let p = Prova::nova();
        assert_eq!(listar(&p.0.join("nada"), LIMITES), Err(Recusa::Sumiu));
        assert_eq!(listar(&p.por("a.pdf"), LIMITES), Err(Recusa::Sumiu));
    }

    #[test]
    fn as_marcas_da_nuvem_sao_as_do_windows() {
        assert!(!so_na_nuvem(0x20)); // um arquivo comum
        assert!(!so_na_nuvem(0x8_0020)); // "Sempre manter neste dispositivo"
        assert!(so_na_nuvem(0x50_1220)); // só online, como o OneDrive marca
        for m in [0x1000, 0x4_0000, 0x40_0000] {
            assert!(so_na_nuvem(m));
        }
    }

    /// `attrib +O` põe a marca de "não está aqui" num arquivo comum: é o jeito de provar sem um OneDrive.
    #[cfg(windows)]
    #[test]
    fn o_que_esta_so_na_nuvem_aparece_e_nao_se_abre() {
        let p = Prova::nova();
        let c = p.por("nuvem.pdf");
        assert!(std::process::Command::new("attrib").arg("+O").arg(&c).status().unwrap().success());
        assert!(listar(&p.0, LIMITES).unwrap().pdfs[0].na_nuvem);
        assert_eq!(ler_sem_baixar(&c, 100), Err(Recusa::NaNuvem));
    }

    #[test]
    fn so_le_pdf_e_so_ate_o_tamanho_combinado() {
        let p = Prova::nova();
        let c = p.por("a.pdf");
        assert_eq!(ler_sem_baixar(&c, 8).unwrap(), b"%PDF-1.7");
        assert_eq!(ler_sem_baixar(&c, 7), Err(Recusa::GrandeDemais));
        assert_eq!(ler_sem_baixar(&p.por("senhas.txt"), 100), Err(Recusa::NaoEPdf));
        assert_eq!(ler_sem_baixar(Path::new("a.pdf"), 100), Err(Recusa::NaoEPdf));
        assert_eq!(ler_sem_baixar(&p.0.join("nada.pdf"), 100), Err(Recusa::Sumiu));
        fs::create_dir(p.0.join("pasta.pdf")).unwrap();
        assert_eq!(ler_sem_baixar(&p.0.join("pasta.pdf"), 100), Err(Recusa::NaoEPdf));
    }

    #[test]
    fn recusa_qualquer_pasta_que_a_pessoa_nao_escolheu() {
        let p = Prova::nova();
        let (casa, outra) = (p.0.join("casa"), p.0.join("outra"));
        fs::create_dir_all(casa.join("dentro")).unwrap();
        fs::create_dir_all(&outra).unwrap();
        let e = p.escolhidas();
        assert_eq!(e.conferir(casa.to_str().unwrap()), Err(Recusa::NaoEscolhida));
        e.juntar(&casa).unwrap();
        assert_eq!(e.conferir(casa.to_str().unwrap()), Ok(casa.clone()));
        for fora in [p.0.clone(), outra, casa.join("dentro"), casa.join("..").join("outra"), casa.join("dentro").join(".."), PathBuf::new()] {
            assert_eq!(e.conferir(fora.to_str().unwrap()), Err(Recusa::NaoEscolhida), "{fora:?}");
        }
    }

    #[test]
    fn as_pastas_ficam_guardadas_sem_repetir_e_tirar_nao_apaga_nada() {
        let p = Prova::nova();
        let (a, b) = (p.0.join("Canção"), p.0.join("b"));
        fs::create_dir_all(&a).unwrap();
        let e = p.escolhidas();
        assert_eq!(e.ler().unwrap(), Vec::<String>::new());
        e.juntar(&a).unwrap();
        e.juntar(&b).unwrap();
        let com_barra = format!("{}{}", a.to_str().unwrap(), std::path::MAIN_SEPARATOR);
        assert_eq!(e.juntar(Path::new(&com_barra)).unwrap(), a.to_str().unwrap());
        assert_eq!(p.escolhidas().ler().unwrap(), [a.to_str().unwrap(), b.to_str().unwrap()]);
        e.tirar(a.to_str().unwrap()).unwrap();
        assert_eq!(e.ler().unwrap(), [b.to_str().unwrap()]);
        assert!(a.exists());
        assert_eq!(e.juntar(Path::new("solta")), Err(Recusa::Outro));
    }

    #[test]
    fn a_lista_estragada_volta_da_anterior_e_nunca_vira_vazia_calada() {
        let p = Prova::nova();
        let e = p.escolhidas();
        e.juntar(&p.0.join("a")).unwrap();
        e.juntar(&p.0.join("b")).unwrap();
        // A energia caiu no meio: sobrou meia lista, ou um arquivo cheio de zeros.
        for ruim in [format!("{COMECO}\n/a").into_bytes(), vec![0; 40], vec![]] {
            fs::write(&e.arquivo, ruim).unwrap();
            assert_eq!(e.ler().unwrap(), [p.0.join("a").to_str().unwrap()]);
        }
        // Escolher outra pasta depois disso parte da anterior.
        e.juntar(&p.0.join("c")).unwrap();
        assert_eq!(e.ler().unwrap().len(), 2);
        // As duas estragadas: diz que não leu; ao escolher de novo, guarda a estragada e recomeça.
        fs::write(&e.arquivo, "lixo").unwrap();
        fs::write(e.anterior(), "lixo").unwrap();
        assert!(e.ler().is_err());
        e.juntar(&p.0.join("d")).unwrap();
        assert_eq!(e.ler().unwrap(), [p.0.join("d").to_str().unwrap()]);
        assert_eq!(fs::read(e.arquivo.with_extension("estragado")).unwrap(), b"lixo");
    }
}
