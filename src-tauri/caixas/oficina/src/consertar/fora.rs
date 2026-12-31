//! O que não está em página nenhuma, e também se pode perder: o formulário, os anexos, os links, o sumário.

use super::mapa::{e_do_tipo, Mapa};
use lopdf::{Dictionary, Object};
use std::collections::BTreeSet;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Fora {
    pub sumario: bool,
    pub formulario: bool,
    pub anexos: bool,
    pub links: bool,
    /// As camadas: sem o que se diz delas, o que era escondido aparece.
    pub camadas: bool,
    pub resto: bool,
}

impl Fora {
    pub fn juntar(&mut self, f: Fora) {
        *self = Fora { sumario: self.sumario || f.sumario, formulario: self.formulario || f.formulario, anexos: self.anexos || f.anexos, links: self.links || f.links, camadas: self.camadas || f.camadas, resto: self.resto || f.resto };
    }
}

/// `defeito`: se um objeto que ainda está lá não veio inteiro. `perdido`: se um número é o de alguém que se perdeu.
pub struct Procura<'p, 'a> {
    pub m: &'p Mapa<'a>,
    pub paginas: &'p BTreeSet<u32>,
    pub defeito: &'p dyn Fn(u32) -> bool,
    pub perdido: &'p dyn Fn(u32) -> bool,
}

const DE_VOLTA: [&[u8]; 4] = [b"Parent", b"P", b"Prev", b"StructParent"];

impl Procura<'_, '_> {
    pub fn olhar(&self, catalogo: u32) -> Fora {
        let mut f = Fora::default();
        let Some(d) = self.m.dicionario(catalogo) else { return Fora { resto: true, ..f } };
        for (chave, o) in d {
            match &chave[..] {
                b"Pages" | b"Type" => {}
                b"Outlines" => f.sumario |= self.falta([o], &[]),
                // O desenho do campo é da página, e lá já se olhou.
                b"AcroForm" => f.formulario |= self.falta([o], &[b"AP", b"A", b"AA"]),
                b"Dests" => f.links |= self.falta([o], &[]),
                b"AF" => f.anexos |= self.falta([o], &[]),
                b"OCProperties" => f.camadas |= self.falta([o], &[]),
                b"Names" => match self.m.seguir(o) {
                    Some(Object::Dictionary(nomes)) => {
                        f.resto |= o.as_reference().is_ok_and(|(n, _)| (self.defeito)(n));
                        for (qual, o) in nomes {
                            let falta = self.falta([o], &[]);
                            match &qual[..] {
                                b"EmbeddedFiles" => f.anexos |= falta,
                                b"Dests" => f.links |= falta,
                                _ => f.resto |= falta,
                            }
                        }
                    }
                    _ => f.resto |= self.falta([o], &[]),
                },
                _ => f.resto |= self.falta([o], &[]),
            }
        }
        for a in self.paginas.iter().filter_map(|n| self.m.campo(self.m.dicionario(*n)?, b"Annots")?.as_array().ok()).flatten() {
            let Some(Object::Dictionary(a)) = self.m.seguir(a) else { continue };
            let de = |chaves: &[&[u8]]| chaves.iter().filter_map(|c| a.get(c).ok()).collect::<Vec<_>>();
            f.links |= self.falta(de(&[b"A", b"Dest"]), &[]);
            f.anexos |= a.get(b"Subtype").and_then(Object::as_name).is_ok_and(|t| t == b"FileAttachment") && self.falta(de(&[b"FS"]), &[]);
            f.formulario |= self.falta(de(&[b"V"]), &[]) || a.get(b"Parent").and_then(Object::as_reference).is_ok_and(|(n, _)| (self.defeito)(n) || (self.perdido)(n));
        }
        f
    }

    /// Quando o começo do documento se perdeu, com ele se foi o que levava aos anexos e aos destinos que têm nome. `em_uso`: o
    /// que ainda se alcança.
    pub fn sem_o_comeco(&self, em_uso: &dyn Fn(u32) -> bool) -> Fora {
        let todos = || self.m.coisas.iter().filter_map(|(n, c)| Some((*n, c.objeto.as_dict().ok()?)));
        let tem_nome = |d: &Dictionary| {
            let vai = d.get(b"A").ok().and_then(|a| self.m.seguir(a)?.as_dict().ok()).unwrap_or(d);
            [d.get(b"Dest"), vai.get(b"D")].into_iter().flatten().any(|o| matches!(self.m.seguir(o), Some(Object::String(..) | Object::Name(_))))
        };
        Fora { anexos: todos().any(|(n, d)| d.has(b"EF") && !em_uso(n)), links: todos().any(|(n, d)| (d.has(b"Rect") || d.has(b"Title")) && em_uso(n) && tem_nome(d)), resto: true, ..Fora::default() }
    }

    /// Alguma coisa debaixo destes objetos se perdeu, sem contar as páginas nem o que está debaixo destas chaves.
    fn falta<'o>(&self, raizes: impl IntoIterator<Item = &'o Object>, menos: &[&[u8]]) -> bool
    where
        Self: 'o,
    {
        let mut a_ver: Vec<u32> = Vec::new();
        raizes.into_iter().for_each(|o| apontados(o, menos, &mut a_ver));
        let mut vistos = BTreeSet::new();
        while let Some(n) = a_ver.pop() {
            if self.paginas.contains(&n) || !vistos.insert(n) {
                continue;
            }
            match self.m.coisas.get(&n) {
                None if (self.perdido)(n) => return true,
                None => {}
                Some(_) if (self.defeito)(n) => return true,
                // Uma página que se apagou.
                Some(c) if e_do_tipo(&c.objeto, b"Page") => {}
                Some(c) => apontados(&c.objeto, menos, &mut a_ver),
            }
        }
        false
    }
}

fn apontados(o: &Object, menos: &[&[u8]], saem: &mut Vec<u32>) {
    let segue = |c: &[u8]| !DE_VOLTA.contains(&c) && !menos.contains(&c);
    match o {
        Object::Reference((n, _)) => saem.push(*n),
        Object::Array(v) => v.iter().for_each(|o| apontados(o, menos, saem)),
        Object::Dictionary(d) => d.iter().filter(|(c, _)| segue(c)).for_each(|(_, o)| apontados(o, menos, saem)),
        _ => {}
    }
}
