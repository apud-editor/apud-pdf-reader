//! O desenho de uma página que se lê pela metade: fica com os comandos inteiros e fecha o que eles deixaram aberto, para
//! nenhum leitor reclamar.

use crate::cobrir::desenho::{comandos, separa, Comando, Valor};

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
    /// Há um traço começado.
    no_traco: bool,
    /// Já se escolheu uma letra, aqui e em cada nível de fora.
    tem_letra: bool,
    de_fora: Vec<bool>,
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
                    Some(Ok(comando)) if serve(&comando) => self.por(&comando),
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
            b"q" => {
                self.fundo += 1;
                self.de_fora.push(self.tem_letra);
            }
            b"Q" if self.fundo == 0 => return,
            b"Q" => {
                self.fundo -= 1;
                self.tem_letra = self.de_fora.pop().unwrap_or(false);
            }
            b"BMC" | b"BDC" => self.marcas += 1,
            b"EMC" if self.marcas == 0 => return,
            b"EMC" => self.marcas -= 1,
            // Um texto sem o começo sairia no lugar errado.
            b"Tj" | b"TJ" | b"'" | b"\"" | b"Td" | b"TD" | b"T*" | b"Tm" if !self.no_texto && self.depois_do_defeito => return,
            b"Tj" | b"TJ" | b"'" | b"\"" if !self.tem_letra => return,
            b"l" | b"c" | b"v" | b"y" | b"h" if !self.no_traco => return,
            b"Tj" | b"TJ" | b"'" | b"\"" | b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s" | b"Do" | b"sh" | b"BI" => {}
            nome => {
                self.tem_letra |= matches!(nome, b"Tf" | b"gs");
                self.no_traco = (self.no_traco || matches!(nome, b"m" | b"re")) && nome != b"n";
                c.escrever(&mut self.bytes);
                return;
            }
        }
        self.no_traco &= !matches!(c.nome, b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s");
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

/// Só há comandos que existem, com o que eles pedem. Entre "BX" e "EX" pode haver outros: quem fez o arquivo avisou.
pub fn so_comandos(b: &[u8]) -> bool {
    let mut avisado = false;
    comandos(b).all(|c| {
        c.is_ok_and(|c| {
            avisado = c.nome == b"BX" || avisado && c.nome != b"EX";
            avisado || serve(&c)
        })
    })
}

/// Um comando que existe, com os valores que ele pede. Perto de um defeito, o resto é lixo que calhou de se ler.
fn serve(c: &Comando) -> bool {
    use Valor::{Dicionario, Lista, Nome, Numero, Texto};
    let v = &c.valores[..];
    let numeros = |n: usize| v.len() == n && v.iter().all(|v| matches!(v, Numero(_)));
    match c.nome {
        b"b" | b"B" | b"b*" | b"B*" | b"BT" | b"BX" | b"EMC" | b"ET" | b"EX" | b"f" | b"F" | b"f*" | b"h" | b"n" | b"q" | b"Q" | b"s" | b"S" | b"T*" | b"W" | b"W*" => v.is_empty(),
        b"j" | b"J" | b"Tr" => matches!(v, [Numero(n)] if n.fract() == 0.0),
        b"g" | b"G" | b"i" | b"M" | b"Tc" | b"TL" | b"Ts" | b"Tw" | b"Tz" | b"w" => numeros(1),
        b"d0" | b"l" | b"m" | b"Td" | b"TD" => numeros(2),
        b"rg" | b"RG" => numeros(3),
        b"k" | b"K" | b"re" | b"v" | b"y" => numeros(4),
        b"c" | b"cm" | b"d1" | b"Tm" => numeros(6),
        b"BMC" | b"cs" | b"CS" | b"Do" | b"gs" | b"MP" | b"ri" | b"sh" => matches!(v, [Nome(_)]),
        b"BDC" | b"DP" => matches!(v, [Nome(_), Nome(_) | Dicionario(_)]),
        b"d" => matches!(v, [Lista(_), Numero(_)]),
        b"Tf" => matches!(v, [Nome(_), Numero(_)]),
        b"Tj" | b"'" => matches!(v, [Texto(_)]),
        b"\"" => matches!(v, [Numero(_), Numero(_), Texto(_)]),
        b"TJ" => matches!(v, [Lista(_)]),
        b"sc" | b"SC" => !v.is_empty() && numeros(v.len()),
        b"scn" | b"SCN" => v.split_last().is_some_and(|(ultimo, v)| matches!(ultimo, Nome(_) | Numero(_)) && v.iter().all(|v| matches!(v, Numero(_)))),
        b"BI" => true,
        _ => false,
    }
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
        assert_eq!(limpo(&[("q BT /F1 9 Tf (um) Tj 1 0", false, false), ("(dois) Tj ET 0 0 9 9 re f Q Q", true, false)]), ("q BT /F1 9 Tf (um) Tj ET 0 0 9 9 re f Q".into(), 2));
        assert_eq!(limpo(&[("0 0 9 9 re f @@ 1 1 9 9 re\nf BT /F1 9 Tf (a) Tj ET", false, true)]), ("0 0 9 9 re f f BT /F1 9 Tf (a) Tj ET".into(), 3));
        // Sem letra escolhida, sem ponto de partida ou com valores a menos, nenhum leitor desenha.
        assert_eq!(limpo(&[("BT (a) Tj ET 5 5 l S q /F1 9 Tf Q BT (b) Tj ET", false, false)]), ("BT ET S q /F1 9 Tf Q BT ET".into(), 1));
        assert_eq!(limpo(&[("0 0 9 9 re 1 2 Tm f\n1 0 0 rg 5 5 5 5 re f", false, true)]), ("0 0 9 9 re 1 0 0 rg 5 5 5 5 re f".into(), 1));
        assert_eq!(limpo(&[("\u{1}\u{2} nada", false, false)]), (String::new(), 0));
    }
}
