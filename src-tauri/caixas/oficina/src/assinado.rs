//! Achar o PDF que a pessoa acabou de baixar do site do gov.br. O assinado é o mesmo arquivo, com a assinatura no fim:
//! por isso não se olha o nome, e sim se ele começa com os mesmos bytes do original e traz uma assinatura a mais.
//!
//! Só se procura enquanto a pessoa espera, e só nas pastas que o programa diz (Downloads e a do original), sem entrar nas
//! de dentro. Nada se muda no disco.

use crate::falha::Falha;
use crate::verificar::{Assinatura, Porque};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File, Metadata};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

type Visto = (u64, Option<SystemTime>);

/// Quem diz as assinaturas de um PDF: no programa, a [`crate::Oficina`].
type Verifica<'v> = &'v dyn Fn(&Path) -> Result<Vec<Assinatura>, Falha>;

/// Um download pela metade se olha de novo logo; o que nunca vai ter assinatura, cada vez menos.
const MAIOR_PAUSA: u32 = 30;

pub struct Espera {
    /// O original como estava quando a pessoa foi ao site: ela pode mudá-lo enquanto espera.
    tamanho: u64,
    resumo: [u8; 32],
    /// Quantas assinaturas ele já tinha: a de outra pessoa pode ter vindo antes.
    tinha: usize,
    pastas: Vec<PathBuf>,
    /// Os que não se tocam: ler um que está só na nuvem o traria para o computador.
    pular: fn(&Metadata) -> bool,
    /// O que já estava lá, como a lista da pasta dizia.
    antes: HashMap<PathBuf, Visto>,
    /// O que já estava lá, ou já se olhou.
    vistos: HashMap<PathBuf, Visto>,
    /// Os que ainda não são ele: em que volta se olha de novo, e a pausa até lá.
    adiados: HashMap<PathBuf, (u32, u32)>,
    volta: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Veredito {
    /// O original, com uma assinatura a mais.
    EEle,
    /// Não tem assinatura nenhuma, ou só as que o original já tinha.
    SemAssinatura,
    /// Está assinado, e não é igual ao que a pessoa mandou.
    Outro,
}

/// As que chegaram inteiras. Uma pela metade não fecha a conta.
fn inteiras(todas: &[Assinatura]) -> usize {
    todas.iter().filter(|a| a.porque != Some(Porque::NaoConfere)).count()
}

impl Espera {
    pub fn comecar(original: &Path, pastas: &[PathBuf], pular: fn(&Metadata) -> bool, verifica: Verifica) -> Result<Self, Falha> {
        let bytes = leitor_guarda::ler(original)?;
        let (tamanho, resumo) = (bytes.len() as u64, Sha256::digest(&bytes).into());
        drop(bytes);
        let tinha = inteiras(&verifica(original)?);
        // Escritas de um jeito só: a pasta do original pode ser a própria Downloads.
        let mut unicas: Vec<(PathBuf, PathBuf)> = Vec::new();
        for p in pastas {
            let mesma = fs::canonicalize(p).unwrap_or_else(|_| p.clone());
            if unicas.iter().all(|(m, _)| *m != mesma) {
                unicas.push((mesma, p.clone()));
            }
        }
        let pastas = unicas.into_iter().map(|(_, p)| p).collect();
        let mut e = Self { tamanho, resumo, tinha, pastas, pular, antes: HashMap::new(), vistos: HashMap::new(), adiados: HashMap::new(), volta: 0 };
        e.antes = e.lista().collect();
        e.vistos = e.antes.clone();
        Ok(e)
    }

    /// Os que chegaram desde a última vez e são o original assinado, o mais novo no fim. Chame uma vez por segundo.
    pub fn olhar(&mut self, verifica: Verifica) -> Vec<PathBuf> {
        self.volta += 1;
        let mut achados = Vec::new();
        for (caminho, visto) in self.agora() {
            let mudou = self.vistos.get(&caminho) != Some(&visto);
            let adiado = self.adiados.get(&caminho).copied();
            if !mudou && adiado.is_none_or(|(quando, _)| self.volta < quando) {
                continue;
            }
            self.vistos.insert(caminho.clone(), visto);
            match self.comeca_igual(&caminho) {
                Ok(false) => drop(self.adiados.remove(&caminho)),
                Ok(true) if verifica(&caminho).is_ok_and(|v| self.tem_mais(&v)) => {
                    self.adiados.remove(&caminho);
                    achados.push((visto.1, caminho));
                }
                // O download não acabou, ou o navegador ou o antivírus ainda está com ele.
                _ => {
                    let pausa = if mudou { 1 } else { adiado.map_or(1, |(_, p)| (p * 2).min(MAIOR_PAUSA)) };
                    self.adiados.insert(caminho, (self.volta + pausa, pausa));
                }
            }
        }
        achados.sort();
        achados.into_iter().map(|(_, c)| c).collect()
    }

    /// Para o que a pessoa solta, escolhe ou abre com dois cliques.
    pub fn conferir(&self, caminho: &Path, verifica: Verifica) -> Result<Veredito, Falha> {
        let assinaturas = verifica(caminho)?;
        Ok(match self.comeca_igual(caminho) {
            Ok(true) if self.tem_mais(&assinaturas) => Veredito::EEle,
            _ if inteiras(&assinaturas) == 0 => Veredito::SemAssinatura,
            // O próprio original, já assinado por outra pessoa.
            Ok(true) => Veredito::SemAssinatura,
            _ => Veredito::Outro,
        })
    }

    /// A última cobre o arquivo até o fim, e com ela são mais do que eram.
    fn tem_mais(&self, assinaturas: &[Assinatura]) -> bool {
        inteiras(assinaturas) > self.tinha && assinaturas.last().is_some_and(|a| a.mudou != Some(true))
    }

    fn comeca_igual(&self, caminho: &Path) -> io::Result<bool> {
        Ok(comeco(caminho, self.tamanho)? == Some(self.resumo))
    }

    /// No Windows, a lista da pasta diz o tamanho velho enquanto o navegador está com o arquivo aberto. Por isso o que
    /// chegou, ou mudou, se pergunta ao próprio arquivo; o resto da pasta, que pode ser muito, só pela lista.
    fn agora(&self) -> Vec<(PathBuf, Visto)> {
        let mut todos: Vec<_> = self.lista().collect();
        for (caminho, v) in todos.iter_mut().filter(|(c, v)| self.antes.get(c) != Some(v)) {
            *v = fs::metadata(caminho).map_or(*v, |m| visto(&m));
        }
        todos
    }

    fn lista(&self) -> impl Iterator<Item = (PathBuf, Visto)> + '_ {
        let itens = self.pastas.iter().filter_map(|p| fs::read_dir(p).ok()).flatten().flatten();
        itens
            .filter(|i| i.path().extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")))
            .filter_map(|i| i.metadata().ok().filter(|m| m.is_file() && !(self.pular)(m)).map(|m| (i.path(), visto(&m))))
    }
}

fn visto(m: &Metadata) -> Visto {
    (m.len(), m.modified().ok())
}

/// O resumo dos primeiros `quantos` bytes. `None` se o arquivo é menor.
fn comeco(caminho: &Path, quantos: u64) -> io::Result<Option<[u8; 32]>> {
    let mut conta = Sha256::new();
    let mut arquivo = File::open(caminho)?.take(quantos);
    let (mut pedaco, mut lidos) = (vec![0; 1 << 20], 0);
    loop {
        match arquivo.read(&mut pedaco)? {
            0 => return Ok((lidos == quantos).then(|| conta.finalize().into())),
            n => {
                conta.update(&pedaco[..n]);
                lidos += n as u64;
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::documento::Documento;
    use crate::verificar;
    use std::cell::Cell;
    use std::io::Write;

    struct Prova(PathBuf);
    impl Prova {
        fn nova(nome: &str) -> Self {
            let p = std::env::temp_dir().join(format!("assinado-{}-{nome}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(p.join("Downloads")).unwrap();
            fs::create_dir_all(p.join("Contratos/2027")).unwrap();
            Prova(p)
        }
        fn por(&self, nome: &str, conteudo: &[u8]) -> PathBuf {
            let c = self.0.join(nome);
            fs::write(&c, conteudo).unwrap();
            c
        }
        fn espera(&self, original: &Path) -> Espera {
            Espera::comecar(original, &[self.0.join("Downloads"), original.parent().unwrap().to_owned()], |_| false, &verifica).unwrap()
        }
    }
    impl Drop for Prova {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// O que a oficina responderia, sem o outro processo.
    fn verifica(caminho: &Path) -> Result<Vec<Assinatura>, Falha> {
        let bytes = fs::read(caminho).unwrap();
        let doc = Documento::abrir(&bytes, "", false)?;
        Ok(verificar::verificar(&bytes, "", &doc, verificar::do_governo()))
    }
    const ORIGINAL: &[u8] = include_bytes!("../../../../testes/pdfs/horta.pdf");
    const ASSINADO: &[u8] = include_bytes!("verificar/prova/govbr.pdf");
    const DUAS: &[u8] = include_bytes!("verificar/prova/duas.pdf");

    #[test]
    fn acha_o_baixado_e_so_ele() {
        let p = Prova::nova("baixado");
        let original = p.por("Contratos/Contrato.pdf", ORIGINAL);
        // De outro dia, igual ao que se espera: não é o de agora.
        p.por("Downloads/Contrato_assinado.pdf", ASSINADO);
        let mut e = p.espera(&original);
        assert!(e.olhar(&verifica).is_empty());
        p.por("Downloads/Outro assinado.pdf", include_bytes!("verificar/prova/trocado.pdf"));
        p.por("Downloads/Copia.pdf", ORIGINAL);
        p.por("Downloads/Anotado.pdf", &[ORIGINAL, b"\n"].concat());
        p.por("Contratos/2027/De dentro.pdf", ASSINADO);
        let pela_metade = p.por("Downloads/Contrato_assinado (1).pdf.crdownload", ASSINADO);
        assert!(e.olhar(&verifica).is_empty());
        let baixado = p.0.join("Downloads/Contrato_assinado (1).pdf");
        fs::rename(pela_metade, &baixado).unwrap();
        assert_eq!(e.olhar(&verifica), [baixado]);
        assert!(e.olhar(&verifica).is_empty(), "não se diz duas vezes");
        // Outro download, com outro nome, e o de outro dia, baixado de novo por cima.
        let outro = p.por("Downloads/documento.PDF", ASSINADO);
        assert_eq!(e.olhar(&verifica), [outro]);
        let velho = p.por("Downloads/Contrato_assinado.pdf", &[ASSINADO, b"\n"].concat());
        assert_eq!(e.olhar(&verifica), [velho]);
        assert_eq!(fs::read(original).unwrap(), ORIGINAL);
    }

    #[test]
    fn chega_aos_pedacos_na_pasta_do_original() {
        let p = Prova::nova("pedacos");
        let original = p.por("Downloads/Contrato.pdf", ORIGINAL);
        let mut e = p.espera(&original);
        // O Firefox cria o arquivo vazio, com o nome certo, antes de encher.
        let novo = p.por("Downloads/Contrato_assinado.pdf", b"");
        assert!(e.olhar(&verifica).is_empty());
        let mut f = fs::OpenOptions::new().append(true).open(&novo).unwrap();
        let mut ja = 0;
        for ate in [1000, ORIGINAL.len() + 4, ASSINADO.len() - 3000, ASSINADO.len() - 5] {
            f.write_all(&ASSINADO[ja..ate]).unwrap();
            ja = ate;
            assert!(e.olhar(&verifica).is_empty(), "{ate}");
        }
        // A pessoa muda o original enquanto espera.
        p.por("Downloads/Contrato.pdf", b"%PDF-1.7 outra coisa");
        f.write_all(&ASSINADO[ja..]).unwrap();
        assert_eq!(e.olhar(&verifica), [novo]);
    }

    #[test]
    fn o_que_parece_igual_se_olha_de_novo_cada_vez_menos() {
        let p = Prova::nova("de-novo");
        let original = p.por("Contratos/Contrato.pdf", ORIGINAL);
        let mut e = p.espera(&original);
        let novo = p.por("Downloads/Contrato.pdf", ASSINADO);
        let vezes = Cell::new(0);
        let ainda_nao = |_: &Path| {
            vezes.set(vezes.get() + 1);
            Ok(Vec::new())
        };
        for _ in 0..600 {
            assert!(e.olhar(&ainda_nao).is_empty());
        }
        assert!((20..30).contains(&vezes.get()), "{}", vezes.get());
        assert!((0..MAIOR_PAUSA).any(|_| e.olhar(&verifica) == [novo.clone()]));
    }

    #[test]
    fn o_original_ja_tinha_a_assinatura_de_outra_pessoa() {
        let p = Prova::nova("de-outra");
        let original = p.por("Contratos/Contrato.pdf", ASSINADO);
        let mut e = p.espera(&original);
        let copia = p.por("Downloads/Copia.pdf", &[ASSINADO, b"\n"].concat());
        assert!(e.olhar(&verifica).is_empty());
        let duas = p.por("Downloads/Contrato_assinado.pdf", DUAS);
        assert_eq!(e.olhar(&verifica), [duas.clone()]);
        assert_eq!(e.conferir(&duas, &verifica), Ok(Veredito::EEle));
        assert_eq!(e.conferir(&copia, &verifica), Ok(Veredito::SemAssinatura));
        assert_eq!(e.conferir(&original, &verifica), Ok(Veredito::SemAssinatura));
    }

    /// O navegador salva por cima do original, se é isso que a pessoa manda.
    #[test]
    fn o_assinado_no_lugar_do_original() {
        let p = Prova::nova("no-lugar");
        let original = p.por("Downloads/Contrato.pdf", ORIGINAL);
        let mut e = p.espera(&original);
        p.por("Downloads/Contrato.pdf", ASSINADO);
        assert_eq!(e.olhar(&verifica), [original]);
    }

    #[test]
    fn o_que_a_pessoa_escolhe() {
        let p = Prova::nova("escolhe");
        let original = p.por("Contratos/Contrato.pdf", ORIGINAL);
        let e = p.espera(&original);
        let ver = |b: &[u8]| e.conferir(&p.por("Contratos/2027/x.pdf", b), &verifica);
        assert_eq!(ver(ASSINADO), Ok(Veredito::EEle));
        assert_eq!(ver(ORIGINAL), Ok(Veredito::SemAssinatura));
        assert_eq!(ver(include_bytes!("verificar/prova/trocado.pdf")), Ok(Veredito::Outro));
        assert_eq!(ver(include_bytes!("../../../../testes/pdfs/ficha.pdf")), Ok(Veredito::SemAssinatura));
        assert!(ver(b"nada").is_err());
    }
}
