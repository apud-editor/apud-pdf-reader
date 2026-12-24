//! O formato de letra mais antigo dos PDFs (Type 1), comum nos textos feitos em LaTeX. É um pequeno programa, metade dele
//! embaralhado. Aqui se tiram dele os desenhos e as medidas, e se escreve outro, só com o que fica.

use super::fontes::caixa_por_fora;
use super::letra::sinal_na_tabela;
use std::collections::{BTreeSet, HashMap};

const DO_ARQUIVO: u16 = 55665;
const DO_DESENHO: u16 = 4330;
const FUNDO: usize = 12;

pub struct Tipo1 {
    /// O nome do sinal de cada código, como a letra diz.
    pub tabela: Vec<Vec<u8>>,
    matriz: Vec<f64>,
    caixa: Vec<f64>,
    /// As medidas que ajudam a desenhar em letra pequena: só números.
    ajustes: Vec<(&'static str, String)>,
    pedacos: Vec<Vec<u8>>,
    desenhos: HashMap<Vec<u8>, Vec<u8>>,
}

fn abrir(b: &[u8], mut r: u16) -> Vec<u8> {
    b.iter().map(|&c| {
        let p = c ^ (r >> 8) as u8;
        r = u16::from(c).wrapping_add(r).wrapping_mul(52845).wrapping_add(22719);
        p
    }).collect()
}

fn fechar(b: &[u8], mut r: u16) -> Vec<u8> {
    b.iter().map(|&p| {
        let c = p ^ (r >> 8) as u8;
        r = u16::from(c).wrapping_add(r).wrapping_mul(52845).wrapping_add(22719);
        c
    }).collect()
}

fn achar(b: &[u8], o_que: &[u8]) -> Option<usize> {
    b.windows(o_que.len()).position(|j| j == o_que)
}

/// Alguns programas deixam no PDF o arquivo como ele vem no computador, com uma marca antes de cada parte.
fn sem_marcas(b: &[u8]) -> Vec<u8> {
    let (mut saida, mut resto) = (Vec::with_capacity(b.len()), b);
    while let [0x80, 1 | 2, a, c, d, e, dentro @ ..] = resto {
        let tam = u32::from_le_bytes([*a, *c, *d, *e]) as usize;
        let (parte, depois) = dentro.split_at(tam.min(dentro.len()));
        saida.extend_from_slice(parte);
        resto = depois;
    }
    if saida.is_empty() { b.to_vec() } else { saida }
}

struct Leitor<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> Leitor<'a> {
    fn em(b: &'a [u8], i: usize) -> Self {
        Self { b, i }
    }

    /// A palavra seguinte. As chaves e os colchetes são palavras sozinhos.
    fn palavra(&mut self) -> Option<&'a [u8]> {
        while self.b.get(self.i)?.is_ascii_whitespace() || *self.b.get(self.i)? == 0 {
            self.i += 1;
        }
        let de = self.i;
        let solta = |c: u8| matches!(c, b'[' | b']' | b'{' | b'}');
        self.i += 1;
        if !solta(self.b[de]) {
            while self.b.get(self.i).is_some_and(|c| !c.is_ascii_whitespace() && !solta(*c) && *c != b'/') {
                self.i += 1;
            }
        }
        Some(&self.b[de..self.i])
    }

    fn inteiro(&mut self) -> Option<usize> {
        std::str::from_utf8(self.palavra()?).ok()?.parse().ok()
    }

    /// Os bytes de um desenho: depois da palavra que os anuncia (RD ou -|) vem um espaço só.
    fn bytes(&mut self, quantos: usize) -> Option<&'a [u8]> {
        self.palavra()?;
        let de = self.i + 1;
        let b = self.b.get(de..de.checked_add(quantos)?)?;
        self.i = de + quantos;
        Some(b)
    }
}

/// Os números entre os colchetes (ou as chaves) que vêm depois de `chave`; ou o número solto.
fn valores(b: &[u8], chave: &str) -> Option<Vec<f64>> {
    let de = achar(b, chave.as_bytes())? + chave.len();
    if b.get(de).is_some_and(u8::is_ascii_alphanumeric) {
        return None;
    }
    let mut l = Leitor::em(b, de);
    let numero = |p: &[u8]| std::str::from_utf8(p).ok()?.parse::<f64>().ok();
    match l.palavra()? {
        b"[" | b"{" => {
            let mut v = Vec::new();
            loop {
                match l.palavra()? {
                    b"]" | b"}" => return Some(v),
                    p => v.push(numero(p)?),
                }
            }
        }
        p => Some(vec![numero(p)?]),
    }
}

impl Tipo1 {
    pub fn ler(b: &[u8]) -> Option<Self> {
        let b = sem_marcas(b);
        let corte = achar(&b, b"eexec")? + 5;
        let claro = &b[..corte];
        // As letras que mudam de grossura têm outra conta em cada desenho.
        if achar(claro, b"/WeightVector").is_some() {
            return None;
        }
        let de = corte + b[corte..].iter().position(|c| !c.is_ascii_whitespace())?;
        let fechado = &b[de..];
        let em_texto = fechado.get(..4)?.iter().all(u8::is_ascii_hexdigit);
        let aberto = if em_texto {
            let digitos: Vec<u8> = fechado.iter().filter_map(|c| (*c as char).to_digit(16).map(|d| d as u8)).collect();
            abrir(&digitos.chunks_exact(2).map(|p| p[0] << 4 | p[1]).collect::<Vec<_>>(), DO_ARQUIVO)
        } else {
            abrir(fechado, DO_ARQUIVO)
        };
        let aberto = aberto.get(4..)?;

        let folga = valores(aberto, "/lenIV").and_then(|v| v.first().copied()).unwrap_or(4.0);
        if !(0.0..=16.0).contains(&folga) {
            return None;
        }
        let folga = folga as usize;
        let desenhos_em = achar(aberto, b"/CharStrings")?;
        let mut pedacos = Vec::new();
        if let Some(i) = achar(&aberto[..desenhos_em], b"/Subrs") {
            let mut l = Leitor::em(aberto, i + 6);
            let quantos = l.inteiro()?.min(1 << 16);
            pedacos.resize(quantos, vec![RETORNO]);
            while let Some(p) = l.palavra() {
                match p {
                    b"dup" => {
                        let (qual, tam) = (l.inteiro()?, l.inteiro()?);
                        let b = abrir(l.bytes(tam)?, DO_DESENHO);
                        *pedacos.get_mut(qual)? = b.get(folga..)?.to_vec();
                    }
                    b"/CharStrings" => break,
                    // O fim da lista. Antes de cada pedaço só vêm "array" e as palavras que guardam o anterior.
                    b"ND" | b"|-" | b"def" => break,
                    _ => {}
                }
            }
        }
        let mut desenhos = HashMap::new();
        let mut l = Leitor::em(aberto, desenhos_em + 12);
        while let Some(p) = l.palavra() {
            match p {
                [b'/', nome @ ..] => {
                    let tam = l.inteiro()?;
                    let b = abrir(l.bytes(tam)?, DO_DESENHO);
                    desenhos.insert(nome.to_vec(), b.get(folga..)?.to_vec());
                }
                b"end" => break,
                _ => {}
            }
        }
        let mut ajustes = Vec::new();
        for (chave, lista) in [
            ("/BlueValues", true), ("/OtherBlues", true), ("/FamilyBlues", true), ("/FamilyOtherBlues", true), ("/BlueScale", false), ("/BlueShift", false),
            ("/BlueFuzz", false), ("/StdHW", true), ("/StdVW", true), ("/StemSnapH", true), ("/StemSnapV", true), ("/LanguageGroup", false),
        ] {
            if let Some(v) = valores(&aberto[..desenhos_em], chave) {
                let v = v.iter().map(f64::to_string).collect::<Vec<_>>().join(" ");
                ajustes.push((chave, if lista { format!("[{v}]") } else { v }));
            }
        }
        Some(Self {
            tabela: tabela(claro),
            matriz: valores(claro, "/FontMatrix").filter(|m| m.len() == 6)?,
            caixa: valores(claro, "/FontBBox").map(|c| caixa_por_fora(&c)).unwrap_or_else(|| caixa_por_fora(&[])),
            ajustes,
            pedacos,
            desenhos,
        })
    }

    /// Outra letra, só com estes sinais, cada um com o seu nome novo; e o tamanho das três partes dela.
    pub fn so_com(&self, ficam: &[(Vec<u8>, Vec<u8>)]) -> Option<(Vec<u8>, [usize; 3])> {
        let vazio = vec![0x8b, 0x8b, 13, FIM]; // sem largura, sem desenho
        let mut uso = Uso { letra: self, pedacos: (0..4).filter(|i| *i < self.pedacos.len()).collect(), de_sempre: BTreeSet::new(), passos: 0 };
        let mut novos = vec![(b".notdef".to_vec(), self.desenhos.get(&b".notdef"[..]).unwrap_or(&vazio).clone())];
        for (velho, novo) in ficam {
            if velho != b".notdef" {
                novos.push((novo.clone(), self.desenhos.get(velho).unwrap_or(&vazio).clone()));
            } else {
                novos.push((novo.clone(), novos[0].1.clone()));
            }
        }
        for (_, desenho) in &novos {
            uso.andar(desenho, &mut Vec::new(), &mut Vec::new(), 0)?;
        }
        // Um "á" feito de "a" e "´" chama os dois pelo nome de sempre.
        let compostos = std::mem::take(&mut uso.de_sempre);
        for nome in compostos {
            let desenho = self.desenhos.get(nome.as_bytes())?;
            uso.andar(desenho, &mut Vec::new(), &mut Vec::new(), 0)?;
            novos.push((nome.into_bytes(), desenho.clone()));
        }

        let numeros = |v: &[f64]| v.iter().map(f64::to_string).collect::<Vec<_>>().join(" ");
        let claro = format!(
            "%!PS-AdobeFont-1.0: Letra 001.000\n10 dict begin\n/FontName /Letra def\n/PaintType 0 def\n/FontType 1 def\n/FontMatrix [{}] readonly def\n/Encoding StandardEncoding def\n/FontBBox {{{}}} readonly def\ncurrentdict end\ncurrentfile eexec\n",
            numeros(&self.matriz), numeros(&self.caixa)
        ).into_bytes();
        let mut dentro = vec![0; 4];
        dentro.extend_from_slice(b"dup /Private 20 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def\n/MinFeature {16 16} def\n/password 5839 def\n/lenIV 4 def\n");
        for (chave, v) in &self.ajustes {
            dentro.extend_from_slice(format!("{chave} {v} def\n").as_bytes());
        }
        let por_bytes = |b: &[u8], saida: &mut Vec<u8>| {
            let fechado = fechar(&[&[0; 4], b].concat(), DO_DESENHO);
            saida.extend_from_slice(format!("{} RD ", fechado.len()).as_bytes());
            saida.extend_from_slice(&fechado);
        };
        if let Some(ultimo) = uso.pedacos.last() {
            dentro.extend_from_slice(format!("/OtherSubrs [{{}} {{}} {{}} {{pop 3}}] def\n/Subrs {} array\n", ultimo + 1).as_bytes());
            for i in 0..=*ultimo {
                dentro.extend_from_slice(format!("dup {i} ").as_bytes());
                por_bytes(if uso.pedacos.contains(&i) { &self.pedacos[i] } else { &[RETORNO] }, &mut dentro);
                dentro.extend_from_slice(b" NP\n");
            }
            dentro.extend_from_slice(b"ND\n");
        }
        dentro.extend_from_slice(format!("2 index /CharStrings {} dict dup begin\n", novos.len()).as_bytes());
        for (nome, desenho) in &novos {
            dentro.push(b'/');
            dentro.extend_from_slice(nome);
            dentro.push(b' ');
            por_bytes(desenho, &mut dentro);
            dentro.extend_from_slice(b" ND\n");
        }
        dentro.extend_from_slice(b"end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n");
        let dentro = fechar(&dentro, DO_ARQUIVO);
        let mut fim = Vec::new();
        for _ in 0..8 {
            fim.extend([b'0'; 64]);
            fim.push(b'\n');
        }
        fim.extend_from_slice(b"cleartomark\n");
        let tamanhos = [claro.len(), dentro.len(), fim.len()];
        Some(([claro, dentro, fim].concat(), tamanhos))
    }
}

fn tabela(claro: &[u8]) -> Vec<Vec<u8>> {
    let mut t = vec![Vec::new(); 256];
    let Some(i) = achar(claro, b"/Encoding") else { return t };
    let mut l = Leitor::em(claro, i + 9);
    if l.palavra() == Some(b"StandardEncoding") {
        for (c, n) in t.iter_mut().enumerate() {
            *n = sinal_na_tabela("StandardEncoding", c as u32).unwrap_or_default().as_bytes().to_vec();
        }
        return t;
    }
    while let Some(p) = l.palavra() {
        match p {
            b"dup" => {
                if let (Some(c), Some([b'/', nome @ ..])) = (l.inteiro(), l.palavra()) {
                    if let Some(lugar) = t.get_mut(c) {
                        *lugar = nome.to_vec();
                    }
                }
            }
            b"def" | b"readonly" => break,
            _ => {}
        }
    }
    t
}

const RETORNO: u8 = 11;
const FIM: u8 = 14;

/// Anda pelos desenhos só para saber de que pedaços comuns eles precisam.
struct Uso<'a> {
    letra: &'a Tipo1,
    pedacos: BTreeSet<usize>,
    de_sempre: BTreeSet<String>,
    passos: usize,
}

impl Uso<'_> {
    /// `true` quando o sinal acabou.
    fn andar(&mut self, b: &[u8], pilha: &mut Vec<f64>, de_fora: &mut Vec<f64>, fundo: usize) -> Option<bool> {
        let mut i = 0;
        while let Some(&c) = b.get(i) {
            i += 1;
            self.passos += 1;
            if self.passos > 5_000_000 || pilha.len() > 256 || fundo > FUNDO {
                return None;
            }
            match c {
                32..=246 => pilha.push(f64::from(c) - 139.0),
                247..=250 => {
                    pilha.push((f64::from(c) - 247.0) * 256.0 + f64::from(*b.get(i)?) + 108.0);
                    i += 1;
                }
                251..=254 => {
                    pilha.push(-(f64::from(c) - 251.0) * 256.0 - f64::from(*b.get(i)?) - 108.0);
                    i += 1;
                }
                255 => {
                    pilha.push(f64::from(i32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?)));
                    i += 4;
                }
                10 => {
                    let qual = pilha.pop()? as usize;
                    let pedaco = self.letra.pedacos.get(qual)?.clone();
                    self.pedacos.insert(qual);
                    if self.andar(&pedaco, pilha, de_fora, fundo + 1)? {
                        return Some(true);
                    }
                }
                RETORNO => return Some(false),
                FIM => return Some(true),
                12 => {
                    let c = *b.get(i)?;
                    i += 1;
                    match c {
                        // Um sinal feito de dois.
                        6 => {
                            let (acento, base) = (pilha.pop()?, pilha.pop()?);
                            for n in [base, acento] {
                                self.de_sempre.insert(sinal_na_tabela("StandardEncoding", n as u32)?.to_string());
                            }
                            return Some(true);
                        }
                        12 => {
                            let (d, n) = (pilha.pop()?, pilha.pop()?);
                            pilha.push(n / d);
                        }
                        16 => {
                            let (_qual, quantos) = (pilha.pop()?, pilha.pop()? as usize);
                            let resto = pilha.len().checked_sub(quantos)?;
                            *de_fora = pilha.split_off(resto);
                            de_fora.reverse();
                        }
                        17 => pilha.push(if de_fora.is_empty() { 0.0 } else { de_fora.remove(0) }),
                        _ => pilha.clear(),
                    }
                }
                _ => pilha.clear(),
            }
        }
        Some(false)
    }
}

/// Os sinais que a letra tem.
#[cfg(test)]
impl Tipo1 {
    pub fn sinais(&self) -> std::collections::BTreeMap<String, usize> {
        self.desenhos.iter().map(|(n, d)| (String::from_utf8_lossy(n).into_owned(), d.len())).collect()
    }
}
