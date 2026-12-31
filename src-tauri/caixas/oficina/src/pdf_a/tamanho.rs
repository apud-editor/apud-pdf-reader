//! Quanto uma página pede de memória para se desenhar. O PDFium guarda cada traço e cada texto dela de uma vez, e um arquivo
//! de 2 KB, com desenhos dentro de desenhos, chega a bilhões deles.

use super::conferir::desenhos::conteudo;
use crate::cobrir::desenho::{comandos, Valor};
use crate::cobrir::limpo::{aberto, nome};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::HashMap;

/// Peças numa página. Cada uma ocupa perto de 1 KB, e há sempre duas páginas abertas, a do original e a da cópia. A folha mais
/// cheia que se conhece, um mapa, tem umas 500 mil.
const PECAS: u64 = 1_500_000;
/// Uma forma chamada ocupa como cinco peças, mesmo sem nada dentro.
const FORMA: u64 = 5;
/// Os pontos de um traço também contam: tantos bytes de desenho, mais uma peça.
const BYTES: u64 = 1000;
/// Os desenhos do arquivo todo, abertos.
const TUDO: u64 = 1 << 30;

pub fn cabe(pdf: &Inteiro) -> bool {
    let mut conta = Conta { pdf, feitas: HashMap::new(), abertos: 0 };
    (0..pdf.paginas().len()).filter_map(|i| pdf.pagina(i)).all(|p| {
        let recursos = pdf.herdado(p, "Resources").and_then(|r| r.as_dict().ok());
        let da_pagina = conteudo(pdf, p).map_or(0, |b| conta.desenho(&b, recursos, recursos, 0));
        let anotacoes = match pdf.campo(p, "Annots") {
            Some(Object::Array(v)) => &v[..],
            _ => &[],
        };
        let delas = anotacoes.iter().filter_map(|a| pdf.dicionario(pdf.seguir(a)?.as_dict().ok()?, "AP")?.get(b"N").ok()).fold(0u64, |soma, n| {
            let todas: Vec<&Object> = match pdf.seguir(n) {
                Some(Object::Dictionary(d)) => d.iter().map(|(_, o)| o).collect(),
                _ => vec![n],
            };
            todas.into_iter().fold(soma, |soma, o| soma.saturating_add(conta.forma(o, recursos, 0)))
        });
        da_pagina.saturating_add(delas) <= PECAS && conta.abertos <= TUDO
    })
}

struct Conta<'a> {
    pdf: &'a Inteiro,
    /// `None`: ainda se está dentro dela.
    feitas: HashMap<ObjectId, Option<u64>>,
    abertos: u64,
}

impl<'a> Conta<'a> {
    fn forma(&mut self, o: &'a Object, da_pagina: Option<&'a Dictionary>, fundo: usize) -> u64 {
        let Some(Object::Stream(s)) = self.pdf.seguir(o) else { return 0 };
        let Ok(id) = o.as_reference() else { return self.conteudo(s, da_pagina, fundo) };
        if let Some(n) = self.feitas.get(&id) {
            // A que chama a si mesma o PDFium não segue.
            return n.unwrap_or(0);
        }
        self.feitas.insert(id, None);
        let n = self.conteudo(s, da_pagina, fundo);
        self.feitas.insert(id, Some(n));
        n
    }

    fn conteudo(&mut self, s: &'a Stream, da_pagina: Option<&'a Dictionary>, fundo: usize) -> u64 {
        if nome(self.pdf, &s.dict, "Subtype") == b"Image" {
            return 1;
        }
        // Mais fundo que isso o PDFium também não vai.
        let Some(b) = aberto(self.pdf, s).filter(|_| fundo < 40) else { return FORMA };
        let recursos = self.pdf.dicionario(&s.dict, "Resources").or(da_pagina);
        self.desenho(&b, recursos, da_pagina, fundo).saturating_add(FORMA)
    }

    fn desenho(&mut self, b: &[u8], recursos: Option<&'a Dictionary>, da_pagina: Option<&'a Dictionary>, fundo: usize) -> u64 {
        self.abertos = self.abertos.saturating_add(b.len() as u64);
        let mut soma = b.len() as u64 / BYTES;
        let mut chamados: HashMap<Vec<u8>, u64> = HashMap::new();
        let mut contar = |o: &[u8], de_quem: &[u8]| match o {
            b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s" | b"sh" | b"Tj" | b"TJ" | b"'" | b"\"" | b"BI" => soma += 1,
            b"Do" => *chamados.entry(de_quem.to_vec()).or_default() += 1,
            _ => {}
        };
        let mut torto = false;
        for c in comandos(b) {
            match c {
                Ok(c) => contar(c.nome, c.valores.last().and_then(Valor::nome).unwrap_or_default()),
                Err(_) => {
                    torto = true;
                    break;
                }
            }
        }
        if torto {
            // O PDFium passa por cima do defeito e continua: contam-se as palavras, uma a uma, desde o começo.
            let mut antes: &[u8] = b"";
            for p in b.split(|c| c.is_ascii_whitespace() || matches!(c, b'[' | b']' | b'(' | b')' | b'<' | b'>')).filter(|p| !p.is_empty()) {
                contar(p, antes.strip_prefix(b"/").unwrap_or_default());
                antes = p;
            }
        }
        for (n, vezes) in chamados {
            let em = |r: Option<&'a Dictionary>| self.pdf.dicionario(r?, "XObject")?.get(&n).ok();
            let uma = em(recursos).or_else(|| em(da_pagina)).map_or(0, |o| self.forma(o, da_pagina, fundo + 1));
            soma = soma.saturating_add(uma.saturating_mul(vezes));
        }
        soma
    }
}
