//! Um dado coberto e os jeitos de ele estar escrito em outro lugar: sem acento, em maiúsculas, com ou sem pontuação,
//! partido por espaços ou por um fim de linha.

use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;

/// Menos do que isto aparece em qualquer texto.
const CURTO: usize = 3;

/// Só as letras e os números, sem acento e em minúsculas, cada um com o lugar de onde veio.
fn dobrar(texto: &str) -> Vec<(char, usize)> {
    texto.char_indices().flat_map(|(i, c)| c.nfkd().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).map(move |c| (c, i)).collect::<Vec<_>>()).collect()
}

pub fn dobrado(texto: &str) -> String {
    dobrar(texto).into_iter().map(|(c, _)| c).collect()
}

#[derive(Debug, Clone, PartialEq)]
pub struct Dado {
    pub texto: String,
    pub dobrado: String,
}

impl Dado {
    /// `None` para o que é curto demais para se procurar.
    pub fn novo(texto: &str) -> Option<Self> {
        let texto = texto.split(|c: char| c.is_whitespace() || c.is_control()).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ");
        let dobrado = dobrado(&texto);
        (dobrado.chars().count() >= CURTO).then_some(Self { texto, dobrado })
    }

    /// Curto demais para se achar por acaso no meio de bytes ou de números.
    pub fn comum(&self) -> bool {
        // Um sinal do chinês ou do japonês vale por mais de uma letra.
        let peso: usize = self.dobrado.chars().map(|c| if c >= '\u{2e80}' { 2 } else { 1 }).sum();
        peso < if self.dobrado.chars().any(char::is_alphabetic) { 5 } else { 8 }
    }

    /// Os trechos do texto em que o dado está, em bytes. O de "Ana" não está em "banana".
    pub fn onde(&self, texto: &str) -> Vec<(usize, usize)> {
        let (letras, dado): (Vec<_>, Vec<char>) = (dobrar(texto), self.dobrado.chars().collect());
        if letras.len() < dado.len() {
            return Vec::new();
        }
        let fim_de = |i: usize| texto[letras[i].1..].chars().next().map_or(texto.len(), |c| letras[i].1 + c.len_utf8());
        let solto = |a: Option<char>, b: Option<char>| match (a, b) {
            (Some(a), Some(b)) => !(a.is_alphabetic() && b.is_alphabetic() || a.is_numeric() && b.is_numeric()),
            _ => true,
        };
        (0..=letras.len() - dado.len())
            .filter(|&i| letras[i..].iter().zip(&dado).all(|(a, b)| a.0 == *b))
            .map(|i| (letras[i].1, fim_de(i + dado.len() - 1)))
            .filter(|&(de, ate)| {
                let dentro = |s: &str, fim: bool| if fim { s.chars().next_back() } else { s.chars().next() };
                solto(dentro(&texto[..de], true), dentro(&texto[de..], false)) && solto(dentro(&texto[..ate], true), dentro(&texto[ate..], false))
            })
            .collect()
    }

    pub fn esta_em(&self, texto: &str) -> bool {
        !self.onde(texto).is_empty()
    }
}

fn palavras(texto: &str) -> impl Iterator<Item = (usize, &str)> {
    texto.split(|c: char| !c.is_alphanumeric()).filter(|p| !p.is_empty()).map(move |p| (p.as_ptr() as usize - texto.as_ptr() as usize, p))
}

/// O que se cobriu, e o que se pode dizer dele num lugar escondido.
#[derive(Default)]
pub struct Cobertos {
    pub dados: Vec<Dado>,
    /// As palavras dos dados que não aparecem em mais lugar nenhum do texto.
    sumidas: HashSet<String>,
    /// Quando se cobriu algo que não dá para ler (o pedaço de uma foto): só o que continua à vista se pode dizer.
    a_vista: Option<HashSet<String>>,
}

impl Cobertos {
    /// `resto`: o texto que continua à vista. `as_cegas`: cobriu-se algo que não dá para ler.
    pub fn novos<'a>(dados: Vec<Dado>, resto: impl Iterator<Item = &'a str>, as_cegas: bool) -> Self {
        let mut a_vista = as_cegas.then(HashSet::new);
        let mut sumidas: HashSet<String> = dados.iter().flat_map(|d| palavras(&d.texto)).map(|(_, p)| dobrado(p)).filter(|p| p.chars().count() >= CURTO).collect();
        for texto in resto {
            for (_, p) in palavras(texto) {
                if sumidas.is_empty() && !as_cegas {
                    break;
                }
                let p = dobrado(p);
                sumidas.remove(&p);
                a_vista.as_mut().map(|a| a.insert(p));
            }
        }
        Self { dados, sumidas, a_vista }
    }

    fn calar(&self, palavra: &str) -> bool {
        let p = dobrado(palavra);
        self.sumidas.contains(&p) || p.chars().count() >= CURTO && self.a_vista.as_ref().is_some_and(|a| !a.contains(&p))
    }

    /// Cobriu-se algo que não dá para ler.
    pub fn as_cegas(&self) -> bool {
        self.a_vista.is_some()
    }

    /// O texto de um lugar que não é a página (um título do sumário), com "…" no lugar de cada dado.
    pub fn sem_os_dados(&self, texto: &str) -> String {
        let mut tirar: Vec<(usize, usize)> = self.dados.iter().flat_map(|d| d.onde(texto)).collect();
        tirar.extend(palavras(texto).filter(|(_, p)| self.calar(p)).map(|(i, p)| (i, i + p.len())));
        tirar.sort_unstable();
        let (mut saida, mut lugar) = (String::new(), 0);
        for (de, ate) in tirar {
            if de >= lugar {
                saida.push_str(&texto[lugar..de]);
                // "Rita Horta" são duas palavras e uma reticência só.
                if !saida.trim_end().ends_with('…') || saida.trim_end().len() + 1 < saida.len() {
                    saida.push('…');
                } else {
                    saida.truncate(saida.trim_end().len());
                }
            }
            lugar = lugar.max(ate);
        }
        saida.push_str(&texto[lugar..]);
        saida
    }

    /// Um endereço que leva o dado, mesmo com %20 no lugar dos espaços.
    pub fn no_endereco(&self, endereco: &[u8]) -> bool {
        const DE_TODOS: [&str; 5] = ["http", "https", "www", "mailto", "com"];
        let inteiro = String::from_utf8_lossy(&sem_porcento(endereco)).into_owned();
        let latino: String = sem_porcento(endereco).iter().map(|b| *b as char).collect();
        [inteiro, latino].iter().any(|t| {
            let d = dobrado(t);
            self.dados.iter().any(|dado| d.contains(&dado.dobrado) && (dado.dobrado.chars().count() > 4 || dado.esta_em(t))) || palavras(t).any(|(_, p)| !DE_TODOS.contains(&p) && self.calar(p))
        })
    }
}

/// `%C3%A3` vira o byte que ele quer dizer.
pub fn sem_porcento(b: &[u8]) -> Vec<u8> {
    let (mut saida, mut i) = (Vec::with_capacity(b.len()), 0);
    let digito = |i: usize| b.get(i).and_then(|c| (*c as char).to_digit(16));
    while i < b.len() {
        if let (b'%', Some(a), Some(c)) = (b[i], digito(i + 1), digito(i + 2)) {
            saida.push((a * 16 + c) as u8);
            i += 3;
        } else {
            saida.push(b[i]);
            i += 1;
        }
    }
    saida
}

#[cfg(test)]
mod testes {
    use super::*;

    fn dado(t: &str) -> Dado {
        Dado::novo(t).unwrap()
    }

    #[test]
    fn do_que_nao_se_leu_so_se_diz_o_que_esta_a_vista() {
        let c = Cobertos::novos(Vec::new(), ["Contrato de aluguel", "Ver exemplo.com.br/contrato"].into_iter(), true);
        assert_eq!(c.sem_os_dados("Contrato de Rita Horta"), "Contrato de …");
        assert!(c.no_endereco(b"https://exemplo.com.br/rita") && !c.no_endereco(b"https://www.exemplo.com.br/contrato"));
    }

    #[test]
    fn o_mesmo_dado_escrito_de_outro_jeito() {
        let d = dado("529.982.247-25");
        for t in ["CPF 52998224725.", "529 982 247 25", "529.982.\n247-25", "(529.982.247-25)"] {
            assert!(d.esta_em(t), "{t}");
        }
        assert!(!d.esta_em("1529.982.247-25") && !d.esta_em("529.982.247-255"));
        let d = dado("Rita  Horta\nde Sá");
        assert_eq!(d.texto, "Rita Horta de Sá");
        assert!(d.esta_em("RITA HORTA DE SA, brasileira") && d.esta_em("rita.horta.de.sa"));
        assert!(!dado("Ana").esta_em("banana") && dado("Ana").esta_em("com a Ana."));
        assert_eq!(Dado::novo("a b"), None);
    }

    #[test]
    fn o_sumario_fica_sem_o_dado() {
        let c = Cobertos::novos(vec![dado("Rita Horta"), dado("529.982.247-25")], ["o contrato da horta"].into_iter(), false);
        assert_eq!(c.sem_os_dados("Anexo de Rita Horta (CPF 52998224725)"), "Anexo de … (CPF …)");
        // "Rita" não aparece mais em lugar nenhum; "horta" sim.
        assert_eq!(c.sem_os_dados("A horta da Rita"), "A horta da …");
        assert_eq!(c.sem_os_dados("Sem nada"), "Sem nada");
        assert!(c.no_endereco(b"https://exemplo.com.br/?nome=Rita%20Horta") && c.no_endereco(b"mailto:rita@exemplo.com.br") && !c.no_endereco(b"https://exemplo.com.br/horta"));
    }
}
