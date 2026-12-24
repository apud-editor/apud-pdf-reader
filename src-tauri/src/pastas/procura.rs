//! O PDF que não está mais onde estava: onde ele foi parar. Procura nas pastas do Início e na vizinhança do lugar antigo,
//! sem baixar o que está só na nuvem. Mora dentro de `disco` para os testes rodarem junto com os dele.

use super::{listar, Limites, Pdf, LIMITES};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// A pessoa espera na frente da tela: perto do lugar antigo, só alguns níveis.
const PERTO: Limites = Limites { niveis: 3, pdfs: 5_000, itens: 40_000 };
/// Mais que isto não é uma pergunta que se responda.
const MAXIMO: usize = 8;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Achados {
    /// O primeiro é, sem dúvida, o que se procura.
    pub certeza: bool,
    /// O que mudou por último vem antes.
    pub pdfs: Vec<Pdf>,
}

/// A pasta em que ele estava e a de cima. Se a pasta mudou de nome ou sumiu, a primeira de cima que ainda existe.
fn vizinhanca(de: &Path) -> Vec<PathBuf> {
    let acima: Vec<_> = de.ancestors().skip(1).collect();
    let Some(i) = acima.iter().position(|p| p.is_dir()) else { return vec![] };
    acima[i..].iter().take(if i == 0 { 2 } else { 1 }).map(|p| p.to_path_buf()).collect()
}

/// O nome sem o que se junta a uma cópia ou a um segundo download: "Horta (1).pdf" e "Horta - Cópia (2).pdf" são "horta".
fn miolo(nome: &str) -> String {
    let nome = nome.to_lowercase();
    let mut n = nome.strip_suffix(".pdf").unwrap_or(&nome).trim_end();
    loop {
        let sem_numero = n.strip_suffix(')').and_then(|r| r.rsplit_once('(')).filter(|(_, d)| (1..=2).contains(&d.len()) && d.bytes().all(|b| b.is_ascii_digit())).map(|(r, _)| r);
        let menor = [" - cópia", " (cópia)", " - copia", " (copia)", " - copy"].iter().find_map(|f| n.strip_suffix(f)).or(sem_numero).map(str::trim_end);
        match menor {
            Some(m) if !m.is_empty() => n = m,
            _ => return n.to_owned(),
        }
    }
}

/// `tamanho` é o do arquivo quando se abriu ou se gravou nele pela última vez. `igual` lê o arquivo e diz se o conteúdo é
/// o mesmo; só se chama para os do tamanho certo que estão neste computador.
pub fn procurar(de: &Path, tamanho: Option<u64>, escolhidas: &[PathBuf], igual: impl Fn(&Path) -> bool) -> Achados {
    let perto = vizinhanca(de).into_iter().map(|p| (p, PERTO));
    let mut vistos = HashSet::new();
    let pdfs: Vec<Pdf> = perto
        .chain(escolhidas.iter().map(|p| (p.clone(), LIMITES)))
        // Escrita de um jeito só, para o mesmo arquivo não aparecer duas vezes.
        .filter_map(|(pasta, limites)| listar(&pasta.components().collect::<PathBuf>(), limites).ok())
        .flat_map(|l| l.pdfs)
        .filter(|p| vistos.insert(p.caminho.to_lowercase()))
        .collect();

    let nome = de.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_lowercase();
    let mesmo_nome = |p: &Pdf| p.nome.to_lowercase() == nome;
    let nome_parecido = |p: &Pdf| miolo(&p.nome) == miolo(&nome);
    let (mut iguais, outros): (Vec<_>, Vec<_>) =
        pdfs.into_iter().partition(|p| Some(p.tamanho) == tamanho && !p.na_nuvem && igual(Path::new(&p.caminho)));

    // Entre cópias iguais, valem as que têm o mesmo nome.
    if iguais.iter().any(mesmo_nome) {
        iguais.retain(mesmo_nome);
    }
    let certeza = iguais.len() == 1;
    // Do que está só na nuvem, o tamanho é tudo o que se pode saber.
    let mut pdfs = if iguais.is_empty() { outros.into_iter().filter(|p| nome_parecido(p) || (p.na_nuvem && Some(p.tamanho) == tamanho)).collect() } else { iguais };
    pdfs.sort_by(|a, b| b.mudou.cmp(&a.mudou).then_with(|| a.caminho.cmp(&b.caminho)));
    pdfs.truncate(MAXIMO);
    Achados { certeza, pdfs }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Prova(PathBuf);
    impl Prova {
        fn nova() -> Self {
            static N: AtomicU32 = AtomicU32::new(0);
            let p = std::env::temp_dir().join(format!("leitor-procura-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&p).unwrap();
            Prova(p)
        }
        fn por(&self, nome: &str, conteudo: &str) -> &Self {
            let c = self.0.join(nome);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(c, conteudo).unwrap();
            self
        }
        /// Procura o "horta.pdf" que estava em `de` com o conteúdo "horta".
        fn procurar(&self, de: &str, escolhidas: &[&str]) -> (bool, Vec<String>) {
            let escolhidas: Vec<_> = escolhidas.iter().map(|p| self.0.join(p)).collect();
            let a = procurar(&self.0.join(de), Some(5), &escolhidas, |p| fs::read(p).unwrap() == b"horta");
            let mut nomes: Vec<_> = a.pdfs.iter().map(|p| Path::new(&p.caminho).strip_prefix(&self.0).unwrap().to_str().unwrap().replace('\\', "/")).collect();
            nomes.sort();
            (a.certeza, nomes)
        }
    }
    impl Drop for Prova {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn acha_o_mesmo_arquivo_com_outro_nome_ou_em_outra_pasta() {
        let p = Prova::nova();
        p.por("docs/casa/outro.pdf", "outro").por("docs/casa/horta nova.pdf", "horta");
        assert_eq!(p.procurar("docs/casa/horta.pdf", &[]), (true, vec!["docs/casa/horta nova.pdf".into()]));
        let p = Prova::nova();
        p.por("docs/casa/outro.pdf", "outro").por("docs/jardim/2026/horta.pdf", "horta");
        assert_eq!(p.procurar("docs/casa/horta.pdf", &[]), (true, vec!["docs/jardim/2026/horta.pdf".into()]));
    }

    #[test]
    fn a_pasta_inteira_mudou_de_nome() {
        let p = Prova::nova();
        p.por("docs/casa nova/horta.pdf", "horta");
        assert_eq!(p.procurar("docs/casa/plantas/horta.pdf", &[]), (true, vec!["docs/casa nova/horta.pdf".into()]));
    }

    #[test]
    fn procura_nas_pastas_do_inicio_mesmo_longe() {
        let p = Prova::nova();
        p.por("a/b/c/d/horta.pdf", "horta").por("longe/x/y/z/w/v/horta.pdf", "horta");
        assert_eq!(p.procurar("sumiu/s/s/horta.pdf", &["longe"]), (true, vec!["longe/x/y/z/w/v/horta.pdf".into()]));
        assert_eq!(p.procurar("a/b/c/d/e/f/horta.pdf", &[]), (true, vec!["a/b/c/d/horta.pdf".into()]));
        assert_eq!(p.procurar("a/b/c/d/e/f/horta.pdf", &["longe"]), (false, vec!["a/b/c/d/horta.pdf".into(), "longe/x/y/z/w/v/horta.pdf".into()]));
        // Uma pasta do Início que é também vizinha não conta duas vezes.
        assert!(p.procurar("a/b/c/d/e/horta.pdf", &["a"]).0);
        // Nem a mesma pasta escrita de dois jeitos. (No Windows, isso já acontece com as duas barras: "a/b" e "a\\b".)
        assert!(p.procurar("a/b//c/d/horta velha.pdf", &["a/./b"]).0);
    }

    #[test]
    fn de_duas_copias_iguais_vale_a_de_mesmo_nome_e_se_nenhuma_ou_as_duas_o_tem_pergunta() {
        let p = Prova::nova();
        p.por("a/horta (cópia).pdf", "horta").por("b/Horta.pdf", "horta");
        assert_eq!(p.procurar("c/horta.pdf", &[]), (true, vec!["b/Horta.pdf".into()]));
        p.por("d/horta.pdf", "horta");
        assert_eq!(p.procurar("c/horta.pdf", &[]), (false, vec!["b/Horta.pdf".into(), "d/horta.pdf".into()]));
    }

    #[test]
    fn so_o_nome_igual_nunca_e_certeza() {
        let p = Prova::nova();
        p.por("a/horta.pdf", "mudou").por("a/outro.pdf", "outro").por("b/horta.pdf", "outra coisa");
        assert_eq!(p.procurar("c/horta.pdf", &[]), (false, vec!["a/horta.pdf".into(), "b/horta.pdf".into()]));
        assert_eq!(procurar(&p.0.join("c/horta.pdf"), None, &[], |_| unreachable!()).pdfs.len(), 2);
        assert_eq!(p.procurar("c/nada.pdf", &["não existe"]), (false, vec![]));
    }

    #[test]
    fn um_segundo_download_e_uma_copia_sao_parecidos() {
        for (nome, esperado) in [
            ("Horta (1).pdf", "horta"),
            ("horta - Cópia (2).PDF", "horta"),
            ("Horta (cópia).pdf", "horta"),
            ("Ata (2026).pdf", "ata (2026)"),
            ("(1).pdf", "(1)"),
            ("Horta (nova).pdf", "horta (nova)"),
        ] {
            assert_eq!(miolo(nome), esperado);
        }
        let p = Prova::nova();
        p.por("a/horta (1).pdf", "mudou").por("a/hortas.pdf", "outro");
        assert_eq!(p.procurar("c/horta.pdf", &[]), (false, vec!["a/horta (1).pdf".into()]));
    }

    #[test]
    fn o_lugar_de_onde_o_pen_drive_saiu_nao_da_em_nada() {
        assert_eq!(procurar(Path::new(if cfg!(windows) { "Q:\\casa\\horta.pdf" } else { "" }), Some(5), &[], |_| true), Achados::default());
    }

    #[test]
    fn a_lista_vem_do_mais_novo_para_o_mais_velho_e_nao_passa_de_oito() {
        let p = Prova::nova();
        for i in 0..12 {
            p.por(&format!("{i}/horta.pdf"), "nao e");
        }
        let a = procurar(&p.0.join("c/horta.pdf"), None, &[], |_| false);
        assert_eq!(a.pdfs.len(), MAXIMO);
        assert!(a.pdfs.windows(2).all(|p| p[0].mudou >= p[1].mudou));
    }
}
