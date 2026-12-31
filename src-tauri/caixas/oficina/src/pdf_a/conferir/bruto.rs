//! O PDF byte por byte, para as regras que falam de como ele se escreve, e não do que ele quer dizer.

use crate::cobrir::desenho::separa;

pub enum Pedaco<'a> {
    Numero(&'a [u8]),
    Hexadecimal(&'a [u8]),
    /// Quantos bytes tem.
    Texto(usize),
    Nome(&'a [u8]),
    Palavra(&'a [u8]),
}

pub struct Bruto<'a> {
    pub b: &'a [u8],
    pub i: usize,
}

const fn delimita(b: u8) -> bool {
    matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

impl<'a> Iterator for Bruto<'a> {
    type Item = Pedaco<'a>;

    fn next(&mut self) -> Option<Pedaco<'a>> {
        let b = self.b;
        loop {
            match *b.get(self.i)? {
                c if separa(c) => self.i += 1,
                b'%' => self.i += b[self.i..].iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(b.len() - self.i),
                b'<' if b.get(self.i + 1) == Some(&b'<') => self.i += 2,
                b'[' | b']' | b'{' | b'}' | b'>' | b')' => self.i += 1,
                _ => break,
            }
        }
        let de = self.i;
        let palavra = |i: usize| i + b[i..].iter().position(|c| separa(*c) || delimita(*c)).unwrap_or(b.len() - i);
        match b[de] {
            b'<' => {
                let fim = de + b[de..].iter().position(|c| *c == b'>').unwrap_or(b.len() - de);
                self.i = (fim + 1).min(b.len());
                Some(Pedaco::Hexadecimal(&b[de + 1..fim]))
            }
            b'(' => {
                let (mut i, mut fundo, mut tamanho) = (de + 1, 1usize, 0);
                while fundo > 0 {
                    match *b.get(i)? {
                        b'(' => fundo += 1,
                        b')' => fundo -= 1,
                        b'\\' => {
                            i += 1;
                            match b.get(i)? {
                                b'0'..=b'7' => i += b[i + 1..].iter().take(2).take_while(|c| matches!(c, b'0'..=b'7')).count(),
                                b'\r' if b.get(i + 1) == Some(&b'\n') => i += 1,
                                _ => {}
                            }
                        }
                        _ => {}
                    }
                    i += 1;
                    tamanho += usize::from(fundo > 0);
                }
                self.i = i;
                Some(Pedaco::Texto(tamanho))
            }
            b'/' => {
                self.i = palavra(de + 1);
                Some(Pedaco::Nome(&b[de + 1..self.i]))
            }
            _ => {
                self.i = palavra(de).max(de + 1);
                let p = &b[de..self.i];
                let numero = p.iter().any(u8::is_ascii_digit) && p.iter().all(|c| c.is_ascii_digit() || matches!(c, b'+' | b'-' | b'.'));
                Some(if numero { Pedaco::Numero(p) } else { Pedaco::Palavra(p) })
            }
        }
    }
}

/// A regra que este pedaço quebra.
pub fn defeito(p: &Pedaco) -> Option<&'static str> {
    match p {
        Pedaco::Numero(n) => {
            let n = std::str::from_utf8(n).ok()?;
            let v: f64 = n.parse().ok()?;
            if !n.contains('.') {
                return (!(-2_147_483_648.0..=2_147_483_647.0).contains(&v)).then_some("6.1.13-1");
            }
            if v.abs() > 3.403e38 {
                return Some("6.1.13-2");
            }
            (v != 0.0 && v.abs() < 1.175e-38).then_some("6.1.13-5")
        }
        Pedaco::Hexadecimal(h) => {
            let algarismos = h.iter().filter(|c| !separa(**c));
            if algarismos.clone().any(|c| !c.is_ascii_hexdigit()) {
                return Some("6.1.6-2");
            }
            match algarismos.count() {
                n if n % 2 == 1 => Some("6.1.6-1"),
                n => (n / 2 > 32767).then_some("6.1.13-3"),
            }
        }
        Pedaco::Texto(n) => (*n > 32767).then_some("6.1.13-3"),
        Pedaco::Nome(n) => {
            let escapados = n.windows(3).filter(|j| j[0] == b'#' && j[1].is_ascii_hexdigit() && j[2].is_ascii_hexdigit()).count();
            (n.len() - 2 * escapados > 127).then_some("6.1.13-4")
        }
        Pedaco::Palavra(_) => None,
    }
}
