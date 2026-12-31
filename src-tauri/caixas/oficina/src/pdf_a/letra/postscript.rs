//! Uma letra Type 1 e um mapa de códigos são programas em PostScript. Aqui só se diz se estão bem escritos, da primeira palavra à
//! última: um byte errado muda o que cada leitor entende, e uns deixam de ler a letra inteira. Da letra, as contas da pilha
//! também se fazem, porque uma palavra certa no lugar errado estraga do mesmo jeito. O que não é de letra não se faz.

use crate::cobrir::desenho::{comandos_de_tabela, Valor as Tabela};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::OnceLock;

/// As palavras da linguagem que as letras e os mapas usam. As outras eles mesmos definem, com um "/" na frente.
const PALAVRAS: &str = "
    $Blend FontDirectory PaintType SharedFontDirectory StandardEncoding abs add and array begin bind ceiling cleartomark clear closefile copy
    count counttomark currentdict currentfile currentfont currentmatrix currentpacking currentpoint currentshared curveto cvi cvn cvr cvs cvx def definefont
    dict div dtransform dup eexec end eq errordict exch exec executeonly exit false findfont floor for forall ge get getinterval grestore gsave
    gt if ifelse index internaldict itransform known le length lineto load loop lt makefont mark matrix maxlength moveto mul ne newpath noaccess
    not or pop put putinterval readonly readstring repeat restore roll round save scheck search setfont setpacking setshared status stopped
    string sub systemdict transform true type userdict where xcheck
    CMapName begincmap endcmap usecmap findresource defineresource begincodespacerange endcodespacerange begincidrange endcidrange
    c1x0 c1y0 c1x1 c1y1 c2x0 c2y0 c2x1 c2y1
    begincidchar endcidchar beginnotdefrange endnotdefrange beginnotdefchar endnotdefchar beginbfrange endbfrange beginbfchar endbfchar";

fn conhecidas() -> &'static HashSet<&'static [u8]> {
    static TODAS: OnceLock<HashSet<&[u8]>> = OnceLock::new();
    TODAS.get_or_init(|| PALAVRAS.split_ascii_whitespace().map(str::as_bytes).collect())
}

/// Mais do que isto, de passos ou de procedimentos uns dentro dos outros, nenhuma letra pede.
const PASSOS: usize = 2_000_000;
const FUNDO: usize = 20;

fn branco(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | b'\r' | b'\n' | 12)
}

fn numero(p: &[u8]) -> Option<f64> {
    let p = std::str::from_utf8(p).ok()?;
    if let Some((base, resto)) = p.split_once('#') {
        let base = base.parse::<u32>().ok().filter(|b| (2..=36).contains(b))?;
        return u32::from_str_radix(resto, base).ok().map(f64::from);
    }
    (p.bytes().any(|b| b.is_ascii_digit()) && p.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'+' | b'-' | b'.' | b'e' | b'E'))).then(|| p.parse().ok())?
}

enum Peca<'a> {
    Numero(f64),
    Nome(&'a [u8]),
    Palavra(&'a [u8]),
    Texto(usize),
    /// `[`, `]`, `<<` e `>>`
    Sinal(u8),
    /// O que está entre as chaves.
    Programa(Range<usize>),
}

/// A peça seguinte, e onde ela acaba. `Some(None)`: não há mais nada. `None`: algo está mal escrito.
fn peca(b: &[u8], mut i: usize) -> Option<Option<(Peca<'_>, usize)>> {
    loop {
        match b.get(i) {
            None => return Some(None),
            Some(c) if branco(*c) => i += 1,
            Some(b'%') => i += b[i..].iter().position(|c| matches!(c, b'\r' | b'\n')).unwrap_or(b.len() - i),
            Some(_) => break,
        }
    }
    let (c, de) = (b[i], i);
    Some(Some(match c {
        b'(' => {
            let mut fundo = 0;
            loop {
                match b.get(i)? {
                    b'\\' => i += 1,
                    b'(' => fundo += 1,
                    b')' => fundo -= 1,
                    _ => {}
                }
                i += 1;
                if fundo == 0 {
                    break (Peca::Texto(i - de - 2), i);
                }
            }
        }
        b'<' | b'>' if b.get(i + 1) == Some(&c) => (Peca::Sinal(c), i + 2),
        b'<' => {
            let t = b[i + 1..].iter().position(|c| *c == b'>')?;
            let digitos: Vec<u8> = b[i + 1..i + 1 + t].iter().copied().filter(|c| !branco(*c)).collect();
            if digitos.len() % 2 != 0 || !digitos.iter().all(u8::is_ascii_hexdigit) {
                return None;
            }
            (Peca::Texto(digitos.len() / 2), i + t + 2)
        }
        b'[' | b']' => (Peca::Sinal(c), i + 1),
        b'{' => {
            i += 1;
            let mut fundo = 1;
            while fundo > 0 {
                while b.get(i).is_some_and(|c| branco(*c)) {
                    i += 1;
                }
                match b.get(i)? {
                    b'{' => (fundo, i) = (fundo + 1, i + 1),
                    b'}' => (fundo, i) = (fundo - 1, i + 1),
                    _ => i = peca(b, i)??.1,
                }
            }
            (Peca::Programa(de + 1..i - 1), i)
        }
        _ => {
            i += 1;
            while b.get(i).is_some_and(|c| c.is_ascii_graphic() && !b"()<>[]{}/%".contains(c)) {
                i += 1;
            }
            // Uma palavra acaba num espaço ou num sinal desses. Um byte que não é letra não acaba nem começa nada.
            if !c.is_ascii_graphic() || matches!(c, b')' | b'>' | b'}') || b.get(i).is_some_and(|c| !branco(*c) && !c.is_ascii_graphic()) {
                return None;
            }
            let p = &b[de..i];
            (p.strip_prefix(b"/").map(Peca::Nome).or_else(|| numero(p).map(Peca::Numero)).unwrap_or(Peca::Palavra(p)), i)
        }
    }))
}

/// Os nomes que o programa define e as palavras que usa: nenhuma é estranha, e os colchetes fecham.
fn so_palavras<'a>(b: &'a [u8], onde: Range<usize>, conhece: &dyn Fn(&[u8]) -> bool, definidas: &mut HashSet<&'a [u8]>, fim: &[u8], fundo: usize) -> Option<bool> {
    if fundo > FUNDO {
        return None;
    }
    let (mut i, mut abertos) = (onde.start, Vec::new());
    while let Some((p, depois)) = peca(&b[..onde.end], i)? {
        i = depois;
        match p {
            Peca::Nome(n) => {
                definidas.insert(n);
            }
            Peca::Palavra(p) if p == fim => return Some(abertos.is_empty()),
            Peca::Palavra(p) if !conhece(p) && !definidas.contains(p) => return None,
            Peca::Programa(p) => {
                so_palavras(b, p, conhece, definidas, fim, fundo + 1)?;
            }
            Peca::Sinal(c @ (b'[' | b'<')) => abertos.push(c + 2),
            Peca::Sinal(c) if abertos.pop() != Some(c) => return None,
            _ => {}
        }
    }
    abertos.is_empty().then_some(false)
}

/// Um mapa de códigos, até o "endcmap": cada lista tem os trechos que diz ter, e os trechos cabem nos códigos que ele aceita.
pub fn mapa_bem_escrito(b: &[u8]) -> bool {
    so_palavras(b, 0..b.len(), &|p| conhecidas().contains(p), &mut HashSet::new(), b"endcmap", 0) == Some(true) && trechos_certos(b)
}

fn trechos_certos(b: &[u8]) -> bool {
    let (mut quantos, mut aceitos, mut trechos) = (0, Vec::new(), Vec::new());
    for comando in comandos_de_tabela(b).map_while(Result::ok) {
        let v = &comando.valores[..];
        if matches!(comando.nome, b"begincodespacerange" | b"begincidrange" | b"begincidchar") {
            let [.., Tabela::Numero(n)] = v else { return false };
            quantos = *n as usize;
        }
        let (onde, pares): (_, Option<Vec<_>>) = match comando.nome {
            b"endcodespacerange" => (&mut aceitos, v.chunks(2).map(|v| if let [Tabela::Texto(de), Tabela::Texto(ate)] = v { Some((de.clone(), ate.clone())) } else { None }).collect()),
            b"endcidrange" => (&mut trechos, v.chunks(3).map(|v| if let [Tabela::Texto(de), Tabela::Texto(ate), Tabela::Numero(_)] = v { Some((de.clone(), ate.clone())) } else { None }).collect()),
            b"endcidchar" => (&mut trechos, v.chunks(2).map(|v| if let [Tabela::Texto(um), Tabela::Numero(_)] = v { Some((um.clone(), um.clone())) } else { None }).collect()),
            _ => continue,
        };
        match pares {
            Some(p) if p.len() == quantos => onde.extend(p),
            _ => return false,
        }
    }
    let cabe = |c: &[u8], (de, ate): &(Vec<u8>, Vec<u8>)| c.len() == de.len() && c.len() == ate.len() && c.iter().zip(de).zip(ate).all(|((c, de), ate)| de <= c && c <= ate);
    !aceitos.is_empty() && trechos.iter().all(|(de, ate)| de <= ate && aceitos.iter().any(|a| cabe(de, a) && cabe(ate, a)))
}

#[derive(Clone, PartialEq)]
enum Valor<'a> {
    Numero(f64),
    Sim(bool),
    Nome(&'a [u8]),
    Texto(usize),
    Lista,
    Dicionario,
    /// O que o computador já tem, de letras e de comandos. A letra pergunta, e só há o `internaldict`, que é vazio.
    DoComputador,
    Interno,
    Programa(&'a [u8], Range<usize>),
    Marca,
    Arquivo,
}

#[derive(PartialEq)]
enum Fim {
    Acabou,
    Eexec,
    Closefile,
}

struct Maquina<'a> {
    /// A parte que se lê, e onde.
    b: &'a [u8],
    i: usize,
    pilha: Vec<Valor<'a>>,
    dicionarios: Vec<HashMap<&'a [u8], Valor<'a>>>,
    solto: Option<bool>,
    passos: usize,
}

impl<'a> Maquina<'a> {
    fn tira(&mut self) -> Option<Valor<'a>> {
        self.pilha.pop()
    }

    fn tira_numero(&mut self) -> Option<f64> {
        match self.tira()? {
            Valor::Numero(n) => Some(n),
            _ => None,
        }
    }

    fn tira_programa(&mut self) -> Option<(&'a [u8], Range<usize>)> {
        match self.tira()? {
            Valor::Programa(b, onde) => Some((b, onde)),
            _ => None,
        }
    }

    fn quantos(&mut self) -> Option<usize> {
        self.tira_numero().filter(|n| n.fract() == 0.0 && (0.0..100_000.0).contains(n)).map(|n| n as usize)
    }

    /// `procedimento`: o que está entre chaves, já dentro do que ele define. `None`: lê o próprio arquivo.
    fn roda(&mut self, procedimento: Option<(&'a [u8], Range<usize>)>, fundo: usize) -> Option<Fim> {
        let (b, mut i, ate) = match &procedimento {
            Some((b, onde)) => (*b, onde.start, onde.end),
            None => (self.b, self.i, self.b.len()),
        };
        while let Some((p, depois)) = peca(&b[..ate], i)? {
            i = depois;
            self.passos += 1;
            if self.passos > PASSOS || fundo > FUNDO || self.pilha.len() > 1000 {
                return None;
            }
            match p {
                Peca::Numero(n) => self.pilha.push(Valor::Numero(n)),
                Peca::Nome(n) => self.pilha.push(Valor::Nome(n)),
                Peca::Texto(t) => self.pilha.push(Valor::Texto(t)),
                Peca::Sinal(b'[') => self.pilha.push(Valor::Marca),
                Peca::Sinal(b']') => {
                    while self.tira()? != Valor::Marca {}
                    self.pilha.push(Valor::Lista);
                }
                Peca::Sinal(_) => return None,
                Peca::Programa(onde) => {
                    let conhece = |p: &[u8]| conhecidas().contains(p) || self.dicionarios.iter().any(|d| d.contains_key(p));
                    so_palavras(b, onde.clone(), &conhece, &mut HashSet::new(), b"", 0)?;
                    self.pilha.push(Valor::Programa(b, onde));
                }
                Peca::Palavra(p) => {
                    if procedimento.is_none() {
                        self.i = i;
                    }
                    if let Some(v) = self.dicionarios.iter().rev().find_map(|d| d.get(p)).cloned() {
                        match v {
                            Valor::Programa(b, onde) => {
                                self.roda(Some((b, onde)), fundo + 1).filter(|f| *f == Fim::Acabou)?;
                            }
                            v => self.pilha.push(v),
                        }
                    } else if let fim @ (Fim::Eexec | Fim::Closefile) = self.faz(p, fundo)? {
                        return procedimento.is_none().then_some(fim);
                    }
                    if procedimento.is_none() {
                        i = self.i;
                    }
                }
            }
        }
        Some(Fim::Acabou)
    }

    fn faz(&mut self, palavra: &[u8], fundo: usize) -> Option<Fim> {
        use Valor::*;
        let novo = match palavra {
            b"dict" => (self.quantos()?, Dicionario).1,
            b"array" => (self.quantos()?, Lista).1,
            b"string" => Texto(self.quantos()?),
            b"true" => Sim(true),
            b"false" => Sim(false),
            b"mark" => Marca,
            b"currentfile" => Arquivo,
            b"currentdict" => Dicionario,
            b"StandardEncoding" => Lista,
            b"FontDirectory" | b"systemdict" => DoComputador,
            b"dup" => self.pilha.last()?.clone(),
            b"index" => {
                let n = self.quantos()?;
                self.pilha.iter().rev().nth(n)?.clone()
            }
            b"copy" => {
                let de = self.quantos().and_then(|n| self.pilha.len().checked_sub(n))?;
                self.pilha.extend_from_within(de..);
                return Some(Fim::Acabou);
            }
            b"exch" => {
                let (b, a) = (self.tira()?, self.tira()?);
                self.pilha.push(b);
                a
            }
            b"known" => match (self.tira()?, self.tira()?) {
                (Nome(n), DoComputador) => Sim(n == b"internaldict"),
                _ => return None,
            },
            b"not" => match self.tira()? {
                Sim(vale) => Sim(!vale),
                _ => return None,
            },
            b"length" => match self.tira()? {
                DoComputador => Numero(0.0),
                _ => return None,
            },
            b"maxlength" => match self.tira()? {
                DoComputador => Numero(1.0),
                _ => return None,
            },
            b"eq" => Sim(self.tira_numero()? == self.tira_numero()?),
            b"get" => match (self.tira()?, self.tira()?) {
                (Nome(n), Dicionario) => Nome(n),
                (Nome(b"internaldict"), DoComputador) => Interno,
                _ => return None,
            },
            b"cvx" => self.tira().filter(|v| matches!(v, Nome(_) | Lista))?,
            b"matrix" => Lista,
            b"exec" => match (self.tira()?, self.tira()?) {
                (Interno, Numero(_)) => DoComputador,
                _ => return None,
            },
            b"definefont" => match (self.tira()?, self.tira()?) {
                (Dicionario, Nome(_)) => Dicionario,
                _ => return None,
            },
            b"readonly" | b"noaccess" | b"executeonly" => self.tira().filter(|v| matches!(v, Texto(_) | Lista | Dicionario | Programa(..)))?,
            b"readstring" => match (self.tira()?, self.tira()?) {
                (Texto(t), Arquivo) => {
                    // Um espaço só, e os bytes. Depois deles vem outro espaço, ou não vem: na letra toda do mesmo jeito.
                    self.b.get(self.i).filter(|c| branco(**c))?;
                    self.i = self.i.checked_add(1 + t)?;
                    let solto = branco(*self.b.get(self.i)?);
                    if *self.solto.get_or_insert(solto) != solto {
                        return None;
                    }
                    self.pilha.push(Texto(t));
                    Sim(true)
                }
                _ => return None,
            },
            _ => {
                match palavra {
                    b"pop" => drop(self.tira()?),
                    b"def" => match (self.tira()?, self.tira()?) {
                        (v, Nome(n)) if v != Marca && v != Arquivo => drop(self.dicionarios.last_mut()?.insert(n, v)),
                        _ => return None,
                    },
                    b"put" => match (self.tira()?, self.tira()?, self.tira()?) {
                        (Dicionario, Nome(_), Dicionario) | (_, Nome(_), DoComputador) | (Nome(_) | Texto(_) | Programa(..), Numero(_), Lista) => {}
                        _ => return None,
                    },
                    b"begin" => {
                        self.tira().filter(|v| *v == Dicionario)?;
                        self.dicionarios.push(HashMap::new());
                    }
                    b"end" => drop(self.dicionarios.pop()?),
                    b"if" => {
                        let (p, Sim(vale)) = (self.tira_programa()?, self.tira()?) else { return None };
                        if vale {
                            self.roda(Some(p), fundo + 1).filter(|f| *f == Fim::Acabou)?;
                        }
                    }
                    b"ifelse" => {
                        let (nao, sim, Sim(vale)) = (self.tira_programa()?, self.tira_programa()?, self.tira()?) else { return None };
                        self.roda(Some(if vale { sim } else { nao }), fundo + 1).filter(|f| *f == Fim::Acabou)?;
                    }
                    b"for" => {
                        let (p, ate, passo, de) = (self.tira_programa()?, self.tira_numero()?, self.tira_numero()?, self.tira_numero()?);
                        if (de, passo, ate) != (0.0, 1.0, 255.0) {
                            return None;
                        }
                        for n in 0..=255 {
                            self.pilha.push(Numero(n.into()));
                            self.roda(Some(p.clone()), fundo + 1).filter(|f| *f == Fim::Acabou)?;
                        }
                    }
                    b"eexec" => return self.tira().filter(|v| *v == Arquivo).map(|_| Fim::Eexec),
                    b"closefile" => return self.tira().filter(|v| *v == Arquivo).map(|_| Fim::Closefile),
                    _ => return None,
                }
                return Some(Fim::Acabou);
            }
        };
        self.pilha.push(novo);
        Some(Fim::Acabou)
    }
}

/// Uma letra Type 1: a parte que se lê e a que vinha embaralhada, uma depois da outra, na mesma pilha.
pub fn letra_bem_escrita(claro: &[u8], aberto: &[u8]) -> bool {
    let mut m = Maquina { b: claro, i: 0, pilha: Vec::new(), dicionarios: vec![HashMap::new()], solto: None, passos: 0 };
    if m.roda(None, 0) != Some(Fim::Eexec) || m.i != claro.len() || m.pilha.pop() != Some(Valor::Dicionario) {
        return false;
    }
    // Umas perguntam se o computador já tem a letra, outras repetem o dicionário: a sobra fica na pilha até o fim.
    let sobra = m.pilha.clone();
    m.pilha.push(Valor::Dicionario);
    (m.b, m.i) = (aberto, 0);
    let fechou = m.roda(None, 0) == Some(Fim::Closefile) && m.dicionarios.len() == 1;
    m.pilha.pop_if(|v| *v == Valor::Marca);
    fechou && sobra.len() < 2 && (m.pilha.is_empty() || m.pilha == sobra)
}

#[cfg(test)]
mod testes {
    use super::*;

    const CLARO: &str = "%!PS\n11 dict begin\n/FontInfo 2 dict dup begin\n/Aviso (a (b) \\) c) readonly def\nend readonly def\n/FontName /Horta def\n/FontMatrix [0.001 0 -.5 1e3] readonly def
/Encoding 256 array\n0 1 255 {1 index exch /.notdef put} for\ndup 65 /A put\nreadonly def\ncurrentdict end\ncurrentfile eexec";
    const FECHADO: &str = "dup /Private 9 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def
/BlueValues [] def\n/StdHW [26] def\n/StdVW [18] def\n/Subrs 2 array\ndup 0 3 RD (\u{1}/ NP\ndup 1 3 RD xyz NP\nND
2 index /CharStrings 2 dict dup begin\n/.notdef 3 RD %{x ND\n/A 3 RD abc ND\nend\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n";

    #[test]
    fn uma_palavra_errada_na_letra_se_ve() {
        let sim = |claro: &str, fechado: &str| letra_bem_escrita(claro.as_bytes(), fechado.as_bytes());
        assert!(sim(CLARO, FECHADO));
        for (de, para) in [("dict", "di\u{1}t"), ("dict", "dixt"), ("(b)", "(b "), ("] readonly", "} readonly"), ("exch", "ex(h"), ("eexec", "eexex"), ("1e3", "1e3z"), ("65 /A put", "65 /A dup"), ("end readonly", "and readonly")] {
            assert!(CLARO.contains(de) && !sim(&CLARO.replacen(de, para, 1), FECHADO), "{para}");
        }
        for (de, para) in [("[26] def", "[26] dup"), ("dup 1 3", "def 1 3"), ("dup 1 3", "dup 1 4"), ("3 RD xyz", "2 RD xyz"), ("NP\nND", "NP\nNP"), ("/A 3", "A 3"), ("/ND {noaccess def}", "/ND {noaccess put}"), ("readstring pop", "readstring"), ("end\nend", "end"), ("closefile", "")] {
            assert!(FECHADO.contains(de) && !sim(CLARO, &FECHADO.replacen(de, para, 1)), "{para}");
        }
    }

    #[test]
    fn a_letra_feita_para_travar_nao_trava() {
        let muitas = |peca: &str| peca.repeat(200_000).into_bytes();
        for peca in ["{", "[", "/a {a} def a ", "(", "{1} ", "dup "] {
            assert!(!letra_bem_escrita(&muitas(peca), b""), "{peca}");
            assert!(!mapa_bem_escrito(&muitas(peca)), "{peca}");
        }
    }

    #[test]
    fn uma_palavra_errada_no_mapa_se_ve() {
        let mapa = "/CIDInit /ProcSet findresource begin begincmap\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n1 begincidrange\n<00> <ff> 0\nendcidrange endcmap";
        assert!(mapa_bem_escrito(mapa.as_bytes()));
        for (de, para) in [("<ff> 0", "<fy> 0"), ("begincidrange", "becincidrange"), ("endcmap", "endcmaq"), ("<ff>\n", "<8f>\n"), ("<ff>\n", "<f>\n"), ("<ff>\n", "\n"), ("1 begincid", "2 begincid"), ("> 0", ">"), ("<00> <ff> 0", "<0000> <00ff> 0")] {
            assert!(mapa.contains(de) && !mapa_bem_escrito(mapa.replace(de, para).as_bytes()), "{para}");
        }
    }
}
