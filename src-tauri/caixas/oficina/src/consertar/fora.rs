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

/// O que se escreve no começo do documento, no formulário e na lista de nomes.
const DO_CATALOGO: &[&[u8]] = &[
    b"Type", b"Version", b"Extensions", b"Pages", b"PageLabels", b"Names", b"Dests", b"ViewerPreferences", b"PageLayout", b"PageMode", b"Outlines", b"Threads", b"OpenAction", b"AcroForm", b"Metadata", b"StructTreeRoot", b"MarkInfo", b"Lang", b"SpiderInfo", b"OutputIntents", b"PieceInfo", b"OCProperties",
    b"Perms", b"Legal", b"Requirements", b"Collection", b"NeedsRendering", b"DPartRoot",
];
const DO_FORMULARIO: &[&[u8]] = &[b"Fields", b"NeedAppearances", b"SigFlags"];
const DOS_NOMES: &[&[u8]] = &[b"Dests", b"JavaScript", b"Pages", b"Templates", b"EmbeddedFiles", b"AlternatePresentations", b"Renditions"];

/// Uma letra trocada no nome de um campo faz sumir o que ele traz. Quando só um nome certo cabe ali, ele volta. Devolve se
/// mudou alguma coisa.
pub fn arrumar_nomes(m: &mut Mapa) -> bool {
    let catalogos: Vec<u32> = m.coisas.iter().filter(|(_, c)| e_do_tipo(&c.objeto, b"Catalog") || c.objeto.as_dict().is_ok_and(|d| d.has(b"Pages"))).map(|(n, _)| *n).collect();
    let mut mudou = false;
    for n in catalogos {
        let Some(mut d) = m.dicionario(n).cloned() else { continue };
        let mut este = arrumar(&mut d, DO_CATALOGO);
        for (chave, certos) in [(&b"AcroForm"[..], DO_FORMULARIO), (b"Names", DOS_NOMES)] {
            match d.get_mut(chave) {
                Ok(Object::Dictionary(d)) => este |= arrumar(d, certos),
                Ok(Object::Reference((n, _))) => {
                    if let Some(Object::Dictionary(d)) = m.coisas.get_mut(n).map(|c| &mut c.objeto) {
                        mudou |= arrumar(d, certos);
                    }
                }
                _ => {}
            }
        }
        if este {
            m.coisas.get_mut(&n).expect("estava lá").objeto = Object::Dictionary(d);
            mudou = true;
        }
    }
    let com_destino = m.coisas.values_mut().filter_map(|c| c.objeto.as_dict_mut().ok()).filter(|d| d.has(b"Rect") && d.has(b"Subtype") || d.has(b"Title") && d.has(b"Parent"));
    com_destino.fold(mudou, |mudou, d| da_anotacao(d) || mudou)
}

fn arrumar(d: &mut Dictionary, certos: &[&[u8]]) -> bool {
    let errados: Vec<Vec<u8>> = d.iter().map(|(c, _)| c.clone()).filter(|c| c.len() > 2 && !certos.contains(&&c[..])).collect();
    errados.into_iter().fold(false, |mudou, errado| {
        let mut cabem = certos.iter().filter(|c| super::exigido::quase(&errado, c, false) && !d.has(c));
        let (Some(certo), None) = (cabem.next(), cabem.next()) else { return mudou };
        let certo = certo.to_vec();
        por_o_nome(d, &errado, certo);
        true
    })
}

fn por_o_nome(d: &mut Dictionary, errado: &[u8], certo: Vec<u8>) {
    if let Some(v) = d.remove(errado) {
        d.set(certo, v);
    }
}

/// O desenho de uma anotação e o destino de um link, ou de uma linha do sumário, se reconhecem pelo jeito.
fn da_anotacao(d: &mut Dictionary) -> bool {
    let e_desenho = |o: &Object| o.as_dict().is_ok_and(|v| v.has(b"N") && !v.has(b"S") && !v.has(b"Type"));
    let desenho = (d.has(b"Rect") && !d.has(b"AP")).then(|| d.iter().find(|(c, v)| c.len() == 2 && (c[0] == b'A' || c[1] == b'P') && e_desenho(v)).map(|(c, _)| c.clone())).flatten();
    let e_link = (d.has(b"Title") || d.get(b"Subtype").and_then(Object::as_name).is_ok_and(|t| t == b"Link")) && !d.has(b"Dest") && !d.has(b"A");
    let destino = e_link.then(|| d.iter().find(|(c, _)| super::exigido::quase(c, b"Dest", false)).map(|(c, _)| c.clone())).flatten();
    let mudou = desenho.is_some() || destino.is_some();
    desenho.into_iter().for_each(|c| por_o_nome(d, &c, b"AP".to_vec()));
    destino.into_iter().for_each(|c| por_o_nome(d, &c, b"Dest".to_vec()));
    mudou
}
