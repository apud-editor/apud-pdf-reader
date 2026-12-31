//! O que cada ordem de um desenho pede antes dela. Com um valor a mais, a menos ou de outro tipo, cada leitor desenha uma
//! coisa: o PDF/A não aceita, e quem converte escreve o que o PDFium entende.

use crate::cobrir::desenho::{Comando, Valor};

pub enum Jeito {
    Bom,
    /// O que o PDFium entende dela.
    Assim(Vec<Valor>),
    /// Não faz nada.
    Nada,
}

/// Um sinal para cada valor: `n` número, `N` nome, `t` texto. `None`: tem um jeito só dela.
fn pede(ordem: &[u8]) -> Option<&'static [u8]> {
    Some(match ordem {
        b"cm" | b"c" | b"Tm" | b"d1" => b"nnnnnn",
        b"v" | b"y" | b"re" | b"k" | b"K" => b"nnnn",
        b"rg" | b"RG" => b"nnn",
        b"m" | b"l" | b"Td" | b"TD" | b"d0" => b"nn",
        b"w" | b"J" | b"j" | b"M" | b"i" | b"g" | b"G" | b"Tc" | b"Tw" | b"Tz" | b"TL" | b"Ts" => b"n",
        b"ri" | b"gs" | b"cs" | b"CS" | b"sh" | b"Do" | b"MP" | b"BMC" => b"N",
        b"Tf" => b"Nn",
        b"Tj" | b"'" => b"t",
        b"\"" => b"nnt",
        b"d" | b"Tr" | b"sc" | b"SC" | b"scn" | b"SCN" | b"TJ" | b"BDC" | b"DP" | b"BI" => return None,
        _ => b"",
    })
}

pub fn jeito(c: &Comando) -> Jeito {
    let v = &c.valores[..];
    let zero = Valor::Numero(0.0);
    if let Some(pede) = pede(c.nome) {
        let serve = |v: &Valor, p: u8| matches!((v, p), (Valor::Numero(_), b'n') | (Valor::Nome(_), b'N') | (Valor::Texto(_), b't'));
        if v.len() == pede.len() && v.iter().zip(pede).all(|(v, p)| serve(v, *p)) {
            return Jeito::Bom;
        }
        // Valem os últimos, e o número que falta é zero. Sem o nome ou o texto, não há o que fazer.
        let falta = pede.len().saturating_sub(v.len());
        let ditos = std::iter::repeat_n(&Valor::Nada, falta).chain(&v[v.len() - (pede.len() - falta)..]);
        let feitos: Option<Vec<Valor>> = ditos.zip(pede).map(|(v, p)| match (serve(v, *p), p) {
            (true, _) => Some(v.clone()),
            (false, b'n') => Some(zero.clone()),
            _ => None,
        }).collect();
        return feitos.map_or(Jeito::Nada, Jeito::Assim);
    }
    let numero = |v: &Valor| v.numero().is_some();
    match (c.nome, v) {
        (b"BI", _) => Jeito::Bom,
        (b"d", [Valor::Lista(l), Valor::Numero(_)]) if l.iter().all(numero) => Jeito::Bom,
        (b"d", [.., Valor::Lista(l), fim]) => {
            let l = l.iter().map(|v| if numero(v) { v.clone() } else { zero.clone() }).collect();
            Jeito::Assim(vec![Valor::Lista(l), if numero(fim) { fim.clone() } else { zero }])
        }
        (b"Tr", [Valor::Numero(n)]) if n.fract() == 0.0 && (0.0..8.0).contains(n) => Jeito::Bom,
        (b"Tr", [.., Valor::Numero(n)]) if (0.0..8.0).contains(n) => Jeito::Assim(vec![Valor::Numero(n.trunc())]),
        (b"sc" | b"SC" | b"scn" | b"SCN", [.., ultimo]) => {
            let com_nome = c.nome.len() == 3 && ultimo.nome().is_some();
            let quantos = v.len() - usize::from(com_nome);
            if quantos <= 32 && v[..quantos].iter().all(numero) {
                return Jeito::Bom;
            }
            let feitos = v[..quantos].iter().rev().take(32).rev().map(|v| if numero(v) { v.clone() } else { zero.clone() });
            Jeito::Assim(feitos.chain(com_nome.then(|| ultimo.clone())).collect())
        }
        (b"TJ", [.., Valor::Lista(l)]) => {
            let serve = |v: &Valor| matches!(v, Valor::Texto(_) | Valor::Numero(_));
            if v.len() == 1 && l.iter().all(serve) {
                return Jeito::Bom;
            }
            Jeito::Assim(vec![Valor::Lista(l.iter().filter(|v| serve(v)).cloned().collect())])
        }
        (b"BDC" | b"DP", [Valor::Nome(_), Valor::Nome(_) | Valor::Dicionario(_)]) => Jeito::Bom,
        (b"BDC" | b"DP", [.., n @ Valor::Nome(_), d @ (Valor::Nome(_) | Valor::Dicionario(_))]) => Jeito::Assim(vec![n.clone(), d.clone()]),
        // O fim dela continua lá, e tem de fechar alguma coisa.
        (b"BDC", _) => Jeito::Assim(vec![Valor::Nome(b"Span".to_vec()), Valor::Dicionario(Vec::new())]),
        _ => Jeito::Nada,
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::cobrir::desenho::{comandos, escrever_valor};

    fn dito(b: &str) -> String {
        let c = comandos(b.as_bytes()).next().unwrap().unwrap();
        match jeito(&c) {
            Jeito::Bom => "bom".into(),
            Jeito::Nada => "nada".into(),
            Jeito::Assim(v) => {
                let mut b = Vec::new();
                v.iter().for_each(|v| {
                    escrever_valor(v, &mut b);
                    b.push(b' ');
                });
                String::from_utf8(b).unwrap().trim().into()
            }
        }
    }

    #[test]
    fn vale_o_que_o_pdfium_entende() {
        for b in ["1 0 0 1 5 5 cm", "/F1 12 Tf", "(a) Tj", "[(a) 5 (b)] TJ", "q", "[] 0 d", "3 Tr", "0.5 0.5 sc", "/P scn", "1 /P scn", "/P <</MCID 0>> BDC", "/OC /MC0 BDC", "500 0 d0", "1 2 (a) \""] {
            assert_eq!(dito(b), "bom", "{b}");
        }
        for (b, certo) in [
            ("/F1 14 14 Tf", "nada"), ("/F1 (x) Tf", "/F1 0"), ("7 /F1 12 Tf", "/F1 12"), ("[(a) 5] Tj", "nada"), ("[(a) /x 5] TJ", "[<61> 5 ]"), ("5 q", ""), ("5 5 re", "0 0 5 5"),
            ("1245.1 5 0 d0", "5 0"), ("9 Tr", "nada"), ("3.7 Tr", "3"), ("<</MCID 0>> BDC", "/Span <<>>"), ("sc", "nada"), ("(x) 1 rg", "0 0 1"),
        ] {
            assert_eq!(dito(b), certo, "{b}");
        }
    }
}
