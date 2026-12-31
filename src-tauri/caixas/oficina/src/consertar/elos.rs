//! O que aponta para uma coisa que devia apontar de volta: um título do sumário e o seguinte, um campo e o formulário, um
//! comentário e a página dele. Se quem está lá não aponta, e um de número quase igual aponta, um algarismo se trocou.

use super::fora::Fora;
use super::mapa::Mapa;
use super::numeros::{quase, tem_tipo, tem_tipo_de, Arrumado, Troca};
use super::salvar::OUTRA;
use lopdf::{Dictionary, Object};
use std::collections::{BTreeMap, BTreeSet};

fn aponta(d: &Dictionary, chave: &[u8]) -> Option<u32> {
    d.get(chave).ok()?.as_reference().ok().map(|r| r.0)
}

fn tem(d: &Dictionary, chaves: &[&[u8]]) -> bool {
    chaves.iter().any(|c| d.has(c))
}

fn filhos(m: &Mapa, d: &Dictionary, chave: &[u8]) -> Vec<u32> {
    m.campo(d, chave).and_then(|o| o.as_array().ok()).into_iter().flatten().filter_map(|o| o.as_reference().ok()).map(|r| r.0).collect()
}

fn e_campo(d: &Dictionary) -> bool {
    tem(d, &[b"FT", b"T"]) && !d.has(b"S") || tem_tipo_de(d, b"Subtype", b"Widget")
}

fn e_pagina(d: &Dictionary) -> bool {
    tem_tipo(d, b"Page") || !d.has(b"Type") && tem(d, &[b"Contents", b"MediaBox"])
}

/// As listas do começo do documento, e o que se perde com cada uma.
fn do_comeco(chave: &[u8]) -> Option<Fora> {
    let nada = Fora::default();
    Some(match chave {
        b"Outlines" => Fora { sumario: true, ..nada },
        b"AcroForm" => Fora { formulario: true, ..nada },
        b"Names" => Fora { anexos: true, links: true, ..nada },
        b"Dests" => Fora { links: true, ..nada },
        b"Metadata" => Fora { resto: true, ..nada },
        _ => return None,
    })
}

fn e_do_comeco(d: &Dictionary, chave: &[u8]) -> bool {
    match chave {
        b"Outlines" => tem_tipo(d, b"Outlines") || d.has(b"First") && !d.has(b"Title"),
        b"AcroForm" => tem(d, &[b"Fields", b"XFA"]),
        b"Names" => tem(d, &[b"Dests", b"EmbeddedFiles", b"JavaScript", b"AP", b"Pages", b"Templates", b"IDS", b"URLS", b"Renditions", b"AlternatePresentations"]),
        b"Metadata" => tem_tipo(d, b"Metadata"),
        _ => !d.has(b"Type") && !d.is_empty() && d.iter().all(|(_, o)| matches!(o, Object::Array(_) | Object::Reference(_)) || o.as_dict().is_ok_and(|d| d.has(b"D"))),
    }
}

struct Elos<'m, 'a> {
    m: &'m Mapa<'a>,
    /// Os filhos de cada lista que já se olhou.
    listas: BTreeMap<(u32, &'static [u8]), BTreeSet<u32>>,
    feito: &'m mut Arrumado,
    trocas: &'m mut Vec<Troca>,
    /// Quantas páginas há no arquivo que não estão em lista nenhuma.
    orfas: usize,
}

/// Onde `v` deixa de ter só coisas de `todas`, na ordem em que elas estão lá.
fn sai_da_ordem(v: &[u32], todas: &[u32]) -> Option<usize> {
    let mut todas = todas.iter();
    v.iter().position(|n| !todas.any(|t| t == n))
}

impl Elos<'_, '_> {
    /// O campo aponta para `para`, que não passa em `certo`. Diz se há outro que passa.
    fn ver(&mut self, dono: u32, chave: &[u8], para: u32, certo: &dyn Fn(&Dictionary) -> bool) -> bool {
        !self.m.dicionario(para).is_some_and(|d| certo(d) || d.is_empty()) && self.trocar(dono, chave, para, certo, &BTreeSet::new())
    }

    fn trocar(&mut self, dono: u32, chave: &[u8], para: u32, certo: &dyn Fn(&Dictionary) -> bool, menos: &BTreeSet<u32>) -> bool {
        let cabem: Vec<u32> = quase(para).into_iter().filter(|n| !menos.contains(n) && self.m.dicionario(*n).is_some_and(|d| !d.is_empty() && certo(d))).collect();
        // O que está lá pode ser o certo, com um defeito.
        if !cabem.is_empty() && !self.m.coisas.get(&para).is_some_and(|c| c.estrago) {
            self.trocas.push((dono, chave.to_vec(), para, if let [so] = cabem[..] { Some(so) } else { None }));
        }
        !cabem.is_empty()
    }

    /// Esta coisa diz ser de outra, e a outra a tem na lista dela.
    fn de_outro(&mut self, n: u32, dono: u32, lista: &'static [u8], volta: &[u8]) -> bool {
        let Some(mae) = self.m.dicionario(n).and_then(|d| aponta(d, volta)).filter(|mae| *mae != dono) else { return false };
        let m = self.m;
        self.listas.entry((mae, lista)).or_insert_with(|| m.dicionario(mae).map(|d| filhos(m, d, lista)).unwrap_or_default().into_iter().collect()).contains(&n)
    }

    /// Uma lista de coisas que são todas de um tipo. `volta`: o campo em que cada uma diz de quem é. `certo`: quem falta na lista.
    fn lista(&mut self, dono: u32, d: &Dictionary, chave: &'static [u8], volta: Option<&[u8]>, tipo: &dyn Fn(&Dictionary) -> bool, certo: &dyn Fn(&Dictionary) -> bool) -> bool {
        let m = self.m;
        let numeros = filhos(m, d, chave);
        let na_lista: BTreeSet<u32> = numeros.iter().copied().collect();
        // A lista pode ser um objeto à parte.
        let (onde, no_campo) = aponta(d, chave).map_or((dono, chave), |n| (n, b""));
        let mut achou = false;
        let mut ja = BTreeSet::new();
        for n in numeros {
            if !ja.insert(n) {
                achou |= quase(n).into_iter().any(|n| !na_lista.contains(&n) && m.dicionario(n).is_some_and(certo));
            } else if !m.dicionario(n).is_some_and(|d| tipo(d) || d.is_empty()) || volta.is_some_and(|v| self.de_outro(n, dono, chave, v)) {
                achou |= self.trocar(onde, no_campo, n, certo, &na_lista);
            }
        }
        achou
    }

    /// A lista das páginas. Uma página que se apagou fica no arquivo, igual a uma que se perdeu: só se põe no lugar a que falta
    /// quando ela é a única sem lista. No mais, ou `arvore` acha o que falta e avisa, ou aqui se diz que há dúvida.
    fn paginas(&mut self, n: u32, d: &Dictionary) {
        let m = self.m;
        let numeros = filhos(m, d, b"Kids");
        let na_lista: BTreeSet<u32> = numeros.iter().copied().collect();
        let que_cabem = |k: u32| quase(k).into_iter().filter(|q| !na_lista.contains(q) && m.dicionario(*q).is_some_and(|d| aponta(d, b"Parent") == Some(n))).collect::<Vec<u32>>();
        let (mut ja, mut sem_pagina) = (BTreeSet::new(), Vec::new());
        for &k in &numeros {
            if !ja.insert(k) || self.de_outro(k, n, b"Kids", b"Parent") {
                self.feito.duvida |= !que_cabem(k).is_empty();
            } else if !m.dicionario(k).is_some_and(|d| e_pagina(d) || tem_tipo(d, b"Pages") || d.is_empty()) {
                sem_pagina.push(k);
            }
        }
        if let ([k], 1) = (&sem_pagina[..], self.orfas) {
            let (onde, no_campo) = aponta(d, b"Kids").map_or((n, &b"Kids"[..]), |n| (n, b""));
            if let ([unica], false) = (&que_cabem(*k)[..], m.coisas.get(k).is_some_and(|c| c.estrago)) {
                self.trocas.push((onde, no_campo.to_vec(), *k, Some(*unica)));
                self.feito.mudou = true;
            }
        }
        // Uma página fora da ordem de antes, no lugar exato de outra que saiu, de número quase igual: quem saiu foi ela.
        let antes = m.listas_de_antes.get(&n).map_or(&[][..], |v| v);
        if let Some(onde) = sai_da_ordem(&numeros, antes).filter(|_| !antes.is_empty()) {
            self.feito.voltou |= [onde, onde.saturating_sub(1)].into_iter().any(|i| antes.contains(&numeros[i]) && quase(numeros[i]).into_iter().filter(|q| !na_lista.contains(q) && antes.contains(q)).any(|q| {
                let mut com_ela = numeros.clone();
                com_ela[i] = q;
                sai_da_ordem(&com_ela, antes).is_none()
            }));
        }
    }

    fn formulario(&mut self, n: u32, d: &Dictionary) {
        // Os campos de cima não têm mãe.
        let de_cima = |d: &Dictionary| d.has(b"T") && !d.has(b"Parent");
        let achou = self.lista(n, d, b"Fields", None, &e_campo, &de_cima) | self.lista(n, d, b"CO", None, &e_campo, &e_campo);
        // As partes de um formulário de outro tipo, que vêm como textos.
        let trocada = filhos(self.m, d, b"XFA").into_iter().any(|n| n == 0 || self.m.coisas.get(&n).is_some_and(|c| c.dados.is_none()));
        self.feito.fora.formulario |= achou || trocada;
    }

    /// Uma lista de anexos, em que cada um diz de que arquivo é.
    fn anexos(&mut self, n: u32, d: &Dictionary) {
        let e_anexo = |d: &Dictionary| tem(d, &[b"EF", b"F", b"UF"]) && !d.has(b"Rect");
        let achou = self.lista(n, d, b"Names", None, &e_anexo, &e_anexo);
        self.feito.fora.anexos |= achou;
    }

    fn de(&mut self, n: u32, d: &Dictionary) {
        let do_sumario = d.has(b"Title") && tem(d, &[b"Parent", b"Next", b"Prev"]) || tem_tipo(d, b"Outlines") || tem(d, &[b"First"]) && d.has(b"Last");
        if do_sumario {
            // O primeiro não tem quem venha antes, e o último não tem quem venha depois.
            for (chave, volta, sem) in [(&b"First"[..], &b"Parent"[..], &b"Prev"[..]), (b"Last", b"Parent", b"Next"), (b"Next", b"Prev", b"")] {
                if let Some(para) = aponta(d, chave) {
                    let achou = self.ver(n, chave, para, &|d| aponta(d, volta) == Some(n) && !d.has(sem));
                    self.feito.fora.sumario |= achou;
                }
            }
        } else if tem_tipo(d, b"Page") {
            if self.lista(n, d, b"Annots", Some(b"P"), &|d| d.has(b"Subtype") && !d.has(b"BaseFont"), &|d| aponta(d, b"P") == Some(n)) {
                *self.feito.faltam.entry(n).or_default() |= OUTRA;
            }
        } else if tem_tipo(d, b"Pages") {
            self.paginas(n, d);
            for filha in filhos(self.m, d, b"Kids") {
                // A página diz de que lista é, e ali não há lista nenhuma.
                let mae = self.m.dicionario(filha).and_then(|d| aponta(d, b"Parent"));
                if let Some(mae) = mae.filter(|mae| *mae != n && !self.m.dicionario(*mae).is_some_and(|d| tem_tipo(d, b"Pages")) && quase(*mae).contains(&n)) {
                    self.trocas.push((filha, b"Parent".to_vec(), mae, Some(n)));
                    *self.feito.faltam.entry(filha).or_default() |= OUTRA;
                }
            }
        } else if tem_tipo(d, b"Catalog") {
            if let Some(para) = aponta(d, b"Pages") {
                let trocas = self.trocas.len();
                let achou = self.ver(n, b"Pages", para, &|d| tem_tipo(d, b"Pages") && !d.has(b"Parent"));
                self.feito.mudou |= achou;
                // Entre duas listas não se escolhe.
                self.trocas.retain({
                    let mut i = 0;
                    move |t| {
                        i += 1;
                        i <= trocas || t.3.is_some()
                    }
                });
            }
            if let Ok(d) = d.get(b"AcroForm").and_then(Object::as_dict) {
                self.formulario(n, d);
            }
            if let Some((n, d)) = d.get(b"Names").and_then(Object::as_dict).ok().map(|d| (n, d)).or_else(|| aponta(d, b"Names").and_then(|n| Some((n, self.m.dicionario(n)?)))) {
                let onde = aponta(d, b"EmbeddedFiles").unwrap_or(n);
                if let Some(Object::Dictionary(d)) = self.m.campo(d, b"EmbeddedFiles") {
                    self.anexos(onde, d);
                }
            }
            for (chave, falta) in d.iter().filter_map(|(c, _)| Some((c, do_comeco(c)?))) {
                if aponta(d, chave).is_some_and(|para| self.ver(n, chave, para, &|d| e_do_comeco(d, chave))) {
                    self.feito.fora.juntar(falta);
                }
            }
        } else if tem(d, &[b"FT", b"T"]) && !tem(d, &[b"S", b"Limits"]) {
            let achou = self.lista(n, d, b"Kids", Some(b"Parent"), &e_campo, &|d| aponta(d, b"Parent") == Some(n));
            self.feito.fora.formulario |= achou;
        } else if d.has(b"Fields") {
            self.formulario(n, d);
        }
        if let Some(para) = aponta(d, b"V").filter(|_| tem_tipo_de(d, b"FT", b"Sig")) {
            let achou = self.ver(n, b"V", para, &|d| tem(d, &[b"ByteRange", b"SubFilter"]));
            self.feito.fora.formulario |= achou;
        }
        if let Some(para) = aponta(d, b"Popup") {
            if self.ver(n, b"Popup", para, &|d| aponta(d, b"Parent") == Some(n)) {
                *self.feito.faltam.entry(n).or_default() |= OUTRA;
            }
        }
    }

    /// Um destino aponta para uma página ou, nos PDFs mais novos, para um pedaço do que se lê em voz alta.
    fn destinos(&self, o: &Object) -> bool {
        match o {
            Object::Array(v) => match &v[..] {
                [Object::Reference((n, _)), Object::Name(como), ..] if como == b"XYZ" || como.starts_with(b"Fit") => *n == 0 || self.m.coisas.get(n).is_some_and(|c| c.dados.is_some() || !c.objeto.as_dict().is_ok_and(|d| e_pagina(d) || tem_tipo(d, b"StructElem"))),
                _ => v.iter().any(|o| self.destinos(o)),
            },
            Object::Dictionary(d) => d.iter().any(|(_, o)| self.destinos(o)),
            _ => false,
        }
    }
}

pub fn ver(m: &Mapa, feito: &mut Arrumado, trocas: &mut Vec<Troca>, orfas: usize) {
    let mut elos = Elos { m, listas: BTreeMap::new(), feito, trocas, orfas };
    for (&n, c) in &m.coisas {
        if let Ok(d) = c.objeto.as_dict() {
            elos.de(n, d);
        }
        if elos.destinos(&c.objeto) {
            let do_sumario = c.objeto.as_dict().is_ok_and(|d| d.has(b"Title"));
            elos.feito.fora.juntar(Fora { sumario: do_sumario, links: !do_sumario, ..Fora::default() });
        }
    }
}

/// O que o arquivo diz de si: o título, quem o fez.
pub fn sobre(m: &mut Mapa) -> bool {
    let diz = |n: u32| m.dicionario(n).is_some_and(|d| !d.has(b"Type") && !d.has(b"Parent") && tem(d, &[b"Producer", b"Creator", b"CreationDate", b"ModDate", b"Author", b"Subject", b"Keywords", b"Title"]));
    let certos: Vec<Option<u32>> = m.finais.iter().map(|d| {
        let para = aponta(d, b"Info").filter(|n| !diz(*n))?;
        let cabem: Vec<u32> = quase(para).into_iter().filter(|n| diz(*n)).collect();
        cabem.first().copied().filter(|_| cabem.len() == 1)
    }).collect();
    for (d, certo) in m.finais.iter_mut().zip(&certos) {
        if let Some(n) = certo {
            d.set("Info", (*n, 0));
        }
    }
    certos.iter().any(Option::is_some)
}
