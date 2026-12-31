//! O desenho de uma página que se lê pela metade: fica com os comandos inteiros e fecha o que eles deixaram aberto, para
//! nenhum leitor reclamar.

use crate::cobrir::desenho::{comandos, separa, Comando};

pub struct Pedaco {
    pub bytes: Vec<u8>,
    pub inteiro: bool,
    /// O defeito é no meio, e depois dele volta a ser desenho.
    pub continua: bool,
}

#[derive(Default)]
pub struct Limpo {
    pub bytes: Vec<u8>,
    /// Quantos comandos põem tinta no papel.
    pub pinta: usize,
    fundo: usize,
    marcas: usize,
    no_texto: bool,
    /// Passou por um defeito, e o que vem pode ser o resto de um texto cujo começo se perdeu.
    depois_do_defeito: bool,
}

const RETOMADAS: usize = 10_000;

pub fn limpar(pedacos: &[Pedaco]) -> Limpo {
    let mut l = Limpo::default();
    for p in pedacos {
        if p.inteiro {
            l.passar(&p.bytes);
        } else {
            l.aproveitar(p);
        }
    }
    l.fechar();
    l
}

impl Limpo {
    /// Um pedaço sem defeito, ainda que com algo que não se entende.
    fn passar(&mut self, b: &[u8]) {
        let mut c = comandos(b);
        loop {
            let de = c.onde();
            match c.next() {
                Some(Ok(comando)) => self.por(&comando),
                Some(Err(_)) => {
                    self.bytes.extend_from_slice(&b[de..]);
                    self.bytes.push(b'\n');
                    return;
                }
                None => return,
            }
        }
    }

    fn aproveitar(&mut self, p: &Pedaco) {
        let mut de = 0;
        for _ in 0..RETOMADAS {
            let b = &p.bytes[de..];
            let mut c = comandos(b);
            let parou = loop {
                let antes = c.onde();
                match c.next() {
                    Some(Ok(comando)) if conhecido(comando.nome) => self.por(&comando),
                    Some(_) => break antes,
                    None => break b.len(),
                }
            };
            if parou >= b.len() || !p.continua {
                break;
            }
            self.defeito();
            // Retoma na linha seguinte.
            let depois = parou + b[parou..].iter().position(|c| !separa(*c)).unwrap_or(0);
            let Some(linha) = b[depois..].iter().position(|c| matches!(c, b'\n' | b'\r')) else { break };
            de += depois + linha + 1;
        }
        self.defeito();
    }

    fn defeito(&mut self) {
        if self.no_texto {
            self.bytes.extend_from_slice(b"ET\n");
            self.no_texto = false;
        }
        self.depois_do_defeito = true;
    }

    fn por(&mut self, c: &Comando) {
        match c.nome {
            b"BT" if self.no_texto => return,
            b"BT" => (self.no_texto, self.depois_do_defeito) = (true, false),
            b"ET" if !self.no_texto => {
                self.depois_do_defeito = false;
                return;
            }
            b"ET" => self.no_texto = false,
            b"q" => self.fundo += 1,
            b"Q" if self.fundo == 0 => return,
            b"Q" => self.fundo -= 1,
            b"BMC" | b"BDC" => self.marcas += 1,
            b"EMC" if self.marcas == 0 => return,
            b"EMC" => self.marcas -= 1,
            // Um texto sem o começo sairia no lugar errado.
            b"Tj" | b"TJ" | b"'" | b"\"" | b"Td" | b"TD" | b"T*" | b"Tm" if !self.no_texto && self.depois_do_defeito => return,
            b"Tj" | b"TJ" | b"'" | b"\"" | b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s" | b"Do" | b"sh" | b"BI" => {}
            _ => {
                c.escrever(&mut self.bytes);
                return;
            }
        }
        self.pinta += usize::from(!matches!(c.nome, b"BT" | b"ET" | b"q" | b"Q" | b"BMC" | b"BDC" | b"EMC"));
        c.escrever(&mut self.bytes);
    }

    fn fechar(&mut self) {
        self.defeito();
        for _ in 0..self.marcas {
            self.bytes.extend_from_slice(b"EMC\n");
        }
        for _ in 0..self.fundo {
            self.bytes.extend_from_slice(b"Q\n");
        }
    }
}

fn conhecido(nome: &[u8]) -> bool {
    const TODOS: &str = " b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EMC ET EX f F f* G g gs h i j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y ' \" ";
    std::str::from_utf8(nome).is_ok_and(|n| TODOS.contains(&format!(" {n} ")))
}

#[cfg(test)]
mod testes {
    use super::*;

    fn limpo(pedacos: &[(&str, bool, bool)]) -> (String, usize) {
        let v: Vec<_> = pedacos.iter().map(|(b, inteiro, continua)| Pedaco { bytes: b.as_bytes().to_vec(), inteiro: *inteiro, continua: *continua }).collect();
        let l = limpar(&v);
        (String::from_utf8(l.bytes).unwrap().trim_end().replace('\n', " "), l.pinta)
    }

    #[test]
    fn fecha_o_que_o_corte_deixou_aberto() {
        assert_eq!(limpo(&[("q /A BMC BT /F1 12 Tf (um) Tj (do", false, false)]), ("q /A BMC BT /F1 12 Tf (um) Tj ET EMC Q".into(), 1));
        // O pedaço seguinte começa no meio de um texto que se perdeu.
        assert_eq!(limpo(&[("q BT (um) Tj 1 0", false, false), ("(dois) Tj ET 0 0 9 9 re f Q Q", true, false)]), ("q BT (um) Tj ET 0 0 9 9 re f Q".into(), 2));
        assert_eq!(limpo(&[("0 0 9 9 re f @@ 1 1 9 9 re\nf BT (a) Tj ET", false, true)]), ("0 0 9 9 re f f BT (a) Tj ET".into(), 3));
        assert_eq!(limpo(&[("\u{1}\u{2} nada", false, false)]), (String::new(), 0));
    }
}
