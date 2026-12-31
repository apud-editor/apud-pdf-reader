//! Que páginas o PDF tem, e em que ordem, mesmo com a lista delas quebrada.

use super::mapa::{e_do_tipo, Mapa};
use lopdf::{Dictionary, Object};
use std::collections::{BTreeMap, BTreeSet};

/// Uma conta estragada não pode virar um milhão de folhas em branco.
const EM_BRANCO_DEMAIS: usize = 20_000;
const FUNDO: usize = 64;
const DE_PAGINA: [&[u8]; 4] = [b"Parent", b"Contents", b"MediaBox", b"Resources"];

#[derive(Debug, Default)]
pub struct Arvore {
    pub catalogo: Option<u32>,
    /// O número de cada página, na ordem. O que não está no mapa se perdeu; `None`, perdeu-se até o número.
    pub folhas: Vec<Option<u32>>,
    /// Páginas que faltam e não se sabe onde ficavam.
    pub sem_lugar: usize,
    /// Não se sabe quantas páginas havia.
    pub incerta: bool,
    /// O arquivo mudou outra vez depois de pronto, e dessa mudança pode faltar um pedaço.
    pub mudou: bool,
    /// A lista não estava em ordem.
    pub torta: bool,
    /// Um pedaço dela não diz que páginas tem.
    pub muda: bool,
    /// Ela diz ter outro tanto de páginas, e há leitores que acreditam.
    pub outra_conta: bool,
    /// A ordem das páginas é a do arquivo, porque a lista que a dizia se perdeu.
    pub sem_ordem: bool,
    /// Uma página que a pessoa apagou pode ter voltado: a lista que não a tem se perdeu, e a de antes tomou o lugar dela.
    pub antiga: bool,
}

struct Andar<'m, 'a> {
    m: &'m Mapa<'a>,
    vistos: BTreeSet<u32>,
    muda: bool,
    /// De cada nó, as páginas e os nós que dizem estar nele.
    filhas: BTreeMap<u32, Vec<u32>>,
    torta: bool,
    sem_lugar: usize,
    em_branco: usize,
    repetidas: usize,
    sem_ordem: bool,
    antiga: bool,
}

fn e_no(d: &Dictionary) -> bool {
    let tipo = d.get(b"Type").and_then(Object::as_name).ok();
    d.has(b"Kids") && (tipo == Some(b"Pages") || tipo.is_none() && d.has(b"Count"))
}

fn e_pagina(d: &Dictionary) -> bool {
    match d.get(b"Type").and_then(Object::as_name) {
        Ok(t) => t == b"Page",
        Err(_) => !d.has(b"Kids") && d.has(b"Parent") && (d.has(b"Contents") || d.has(b"MediaBox")),
    }
}

pub fn arvore(m: &Mapa) -> Arvore {
    let mut a = Andar { m, muda: false, vistos: BTreeSet::new(), filhas: BTreeMap::new(), torta: false, sem_lugar: 0, em_branco: 0, repetidas: 0, sem_ordem: false, antiga: false };
    for (&n, c) in &m.coisas {
        let Ok(d) = c.objeto.as_dict() else { continue };
        if e_no(d) || e_pagina(d) {
            if let Ok((mae, _)) = d.get(b"Parent").and_then(Object::as_reference) {
                a.filhas.entry(mae).or_default().push(n);
            }
        }
    }
    a.filhas.values_mut().for_each(|v| v.sort_by_key(|n| m.coisas[n].primeiro));

    let e_catalogo = |n: &u32| m.dicionario(*n).is_some_and(|d| d.has(b"Pages") || e_do_tipo(&m.coisas[n].objeto, b"Catalog"));
    let dito = m.finais.iter().rev().filter_map(|d| d.get(b"Root").ok()?.as_reference().ok()).map(|r| r.0).find(e_catalogo);
    let catalogo = dito.or_else(|| {
        a.torta = true;
        let todos = m.coisas.iter().filter(|(_, c)| e_do_tipo(&c.objeto, b"Catalog"));
        todos.max_by_key(|(_, c)| (c.objeto.as_dict().is_ok_and(|d| d.has(b"Pages")), c.primeiro)).map(|(n, _)| *n)
    });
    let topo = catalogo.and_then(|n| m.dicionario(n)?.get(b"Pages").ok()?.as_reference().ok()).map(|r| r.0);
    let mut incerta = false;
    let mut folhas = match topo {
        Some(n) if m.dicionario(n).is_some_and(|d| d.has(b"Kids")) => a.no(n, 0),
        Some(n) => {
            (a.torta, a.muda) = (true, m.dicionario(n).is_some());
            incerta = true;
            a.das_filhas(n, 0)
        }
        None => Vec::new(),
    };
    if folhas.iter().all(Option::is_none) {
        a.torta = true;
        (folhas, incerta) = a.sem_topo();
    }
    let outra_conta = topo.and_then(|n| m.campo(m.dicionario(n)?, b"Count")?.as_i64().ok()).is_none_or(|n| usize::try_from(n) != Ok(folhas.len()));
    // Sem outro aviso, uma conta que não bate é o que há para dizer que falta uma página, ou que uma voltou.
    if let Some(dito) = topo.and_then(|n| m.campo(m.dicionario(n)?, b"Count")?.as_i64().ok()).and_then(|n| usize::try_from(n).ok()) {
        incerta |= dito > folhas.len() + a.sem_lugar;
        a.antiga |= dito < folhas.len();
    }
    let mut pronta = Arvore { outra_conta, catalogo, folhas, sem_lugar: a.sem_lugar, incerta, mudou: m.sem_final, torta: a.torta, muda: a.muda, sem_ordem: a.sem_ordem, antiga: a.antiga };
    if pronta.incerta || pronta.mudou || pronta.sem_lugar > 0 {
        pronta.contar(m);
    }
    pronta
}

impl Arvore {
    /// Os PDFs feitos para a internet dizem no começo quantas páginas têm, e o tamanho do arquivo. Se ele cresceu, mudou depois.
    fn contar(&mut self, m: &Mapa) {
        let dito = m.coisas.values().find_map(|c| {
            let d = c.objeto.as_dict().ok().filter(|d| d.has(b"Linearized"))?;
            d.get(b"L").ok()?.as_i64().ok().filter(|l| usize::try_from(*l).is_ok_and(|l| l >= m.tamanho))?;
            usize::try_from(d.get(b"N").ok()?.as_i64().ok()?).ok()
        });
        if let Some(n) = dito.filter(|n| *n >= self.folhas.len() && *n <= self.folhas.len() + EM_BRANCO_DEMAIS) {
            (self.sem_lugar, self.incerta, self.mudou) = (n - self.folhas.len(), false, false);
        }
    }
}

impl Andar<'_, '_> {
    /// As páginas debaixo de um nó da lista.
    fn no(&mut self, n: u32, fundo: usize) -> Vec<Option<u32>> {
        let Some(d) = self.m.dicionario(n).filter(|_| fundo < FUNDO && self.vistos.insert(n)) else { return Vec::new() };
        let filhos: &[Object] = match self.m.campo(d, b"Kids") {
            Some(Object::Array(v)) => v,
            _ => &[],
        };
        let mut estragado = self.m.coisas[&n].estrago || filhos.is_empty();
        self.torta |= self.m.coisas[&n].estrago;
        let antiga = self.m.coisas[&n].antiga;
        self.antiga |= antiga;
        // Cada filho com as páginas dele; vazio, é um que se perdeu.
        let mut grupos: Vec<(u32, Vec<Option<u32>>)> = Vec::new();
        for filho in filhos {
            let Object::Reference((f, _)) = filho else {
                self.torta = true;
                continue;
            };
            let d = self.m.dicionario(*f);
            if self.m.apagados.contains(f) {
                if antiga {
                    continue;
                }
                // Está na lista, e o índice diz que ela saiu do arquivo.
                (self.torta, self.antiga) = (true, self.antiga || d.is_some());
            }
            if self.vistos.contains(f) {
                // A mesma página pode aparecer duas vezes; um nó, nunca.
                if d.is_some_and(|d| !d.has(b"Kids")) && self.repetidas < EM_BRANCO_DEMAIS {
                    self.repetidas += 1;
                    grupos.push((*f, vec![Some(*f)]));
                } else {
                    self.torta = true;
                }
                continue;
            }
            let paginas = match d {
                Some(d) if e_no(d) || d.has(b"Kids") => {
                    let v = self.no(*f, fundo + 1);
                    if v.is_empty() {
                        continue;
                    }
                    v
                }
                // Está na lista das páginas: mesmo sem dizer o que é, só pode ser uma.
                Some(d) if self.m.coisas[f].dados.is_none() && d.get(b"Type").and_then(Object::as_name).map_or_else(|_| DE_PAGINA.iter().any(|c| d.has(c)), |t| t == b"Page") => {
                    self.vistos.insert(*f);
                    vec![Some(*f)]
                }
                _ => {
                    self.torta = true;
                    self.muda |= d.is_some();
                    estragado |= d.is_some();
                    self.das_filhas(*f, fundo + 1)
                }
            };
            grupos.push((*f, paginas));
        }
        if estragado {
            for f in self.filhas.get(&n).cloned().unwrap_or_default() {
                if !self.vistos.contains(&f) && !self.m.apagados.contains(&f) && !grupos.iter().any(|(g, _)| *g == f) {
                    let paginas = if self.m.dicionario(f).is_some_and(e_no) { self.no(f, fundo + 1) } else { self.vistos.insert(f).then_some(vec![Some(f)]).unwrap_or_default() };
                    // No lugar dela, a lista aponta para o que não é página.
                    if let Some((_, vazio)) = grupos.iter_mut().find(|(g, v)| v.is_empty() && self.m.coisas.contains_key(g)) {
                        *vazio = paginas;
                        continue;
                    }
                    let aqui = self.m.coisas[&f].primeiro;
                    // Do que se perdeu só se sabe o número, que costuma seguir a ordem.
                    let antes = grupos.iter().rposition(|(g, _)| self.m.coisas.get(g).map_or(*g < f, |c| c.primeiro < aqui)).map_or(0, |i| i + 1);
                    self.sem_ordem |= !grupos.is_empty();
                    grupos.insert(antes, (f, paginas));
                    self.torta = true;
                    self.antiga |= self.m.tem_mudanca;
                }
            }
        }
        if self.m.coisas[&n].estrago && d.has(b"Contents") {
            // O buraco levou o fim desta lista e o começo de uma página, e o que sobrou delas se misturou.
            match grupos.iter_mut().rev().find(|(_, v)| v.is_empty()) {
                Some((_, v)) => v.push(Some(n)),
                None => grupos.push((n, vec![Some(n)])),
            }
        }
        self.completar(d, &mut grupos);
        grupos.into_iter().flat_map(|(_, v)| v).collect()
    }

    /// O nó diz quantas páginas tem: as que faltam ficam em branco, no lugar do filho que se perdeu.
    fn completar(&mut self, d: &Dictionary, grupos: &mut [(u32, Vec<Option<u32>>)]) {
        let dito = d.get(b"Count").and_then(Object::as_i64).ok().and_then(|n| usize::try_from(n).ok()).unwrap_or(0);
        let ha: usize = grupos.iter().map(|g| g.1.len()).sum();
        let vagas = grupos.iter().filter(|g| g.1.is_empty()).count();
        let faltam = dito.saturating_sub(ha);
        let faltam = if faltam > EM_BRANCO_DEMAIS - self.em_branco.min(EM_BRANCO_DEMAIS) { 0 } else { faltam };
        self.em_branco += faltam.max(vagas);
        if vagas == 0 {
            // O filho que se perdeu e deixou páginas soltas pode não as ter deixado todas.
            match grupos.iter_mut().find(|(n, _)| !self.m.coisas.contains_key(n)) {
                Some((_, v)) => v.extend(std::iter::repeat_n(None, faltam)),
                None if self.torta => self.sem_lugar += faltam,
                None => {}
            }
            return;
        }
        let faltam = faltam.max(vagas);
        let mut vez = 0;
        for (n, v) in grupos.iter_mut().filter(|g| g.1.is_empty()) {
            vez += 1;
            let quantas = faltam / vagas + usize::from(vez == vagas) * (faltam % vagas);
            *v = if quantas == 1 { vec![Some(*n)] } else { vec![None; quantas] };
        }
    }

    /// As páginas e os nós que dizem estar num nó que se perdeu.
    fn das_filhas(&mut self, mae: u32, fundo: usize) -> Vec<Option<u32>> {
        let filhas = self.filhas.get(&mae).cloned().unwrap_or_default();
        self.soltas(filhas, fundo)
    }

    fn soltas(&mut self, mut quais: Vec<u32>, fundo: usize) -> Vec<Option<u32>> {
        let mut v = Vec::new();
        quais.retain(|n| !self.m.apagados.contains(n));
        self.antiga |= !quais.is_empty() && self.m.tem_mudanca;
        self.sem_ordem |= quais.len() > 1;
        // Muitos programas numeram as páginas para quem as lê em voz alta: essa conta segue a ordem delas.
        let conta = |n: &u32| self.m.dicionario(*n).and_then(|d| self.m.campo(d, b"StructParents")?.as_i64().ok());
        let contas: BTreeSet<i64> = quais.iter().filter_map(conta).collect();
        if contas.len() == quais.len() {
            quais.sort_by_key(conta);
        }
        for n in quais {
            if self.m.dicionario(n).is_some_and(e_no) {
                v.extend(self.no(n, fundo + 1));
            } else if self.vistos.insert(n) {
                v.push(Some(n));
            }
        }
        v
    }

    /// Sem o começo do documento. Devolve as páginas, e se podem faltar outras.
    fn sem_topo(&mut self) -> (Vec<Option<u32>>, bool) {
        let m = self.m;
        let mut topos: Vec<u32> = m.coisas.iter().filter(|(_, c)| c.objeto.as_dict().is_ok_and(|d| e_no(d) && !d.has(b"Parent"))).map(|(n, _)| *n).collect();
        topos.sort_by_key(|n| std::cmp::Reverse(m.coisas[n].primeiro));
        let mut melhor: Option<Self> = None;
        let mut paginas = Vec::new();
        for n in topos.into_iter().take(20) {
            let mut outra = Self { muda: false, vistos: BTreeSet::new(), filhas: self.filhas.clone(), torta: true, sem_lugar: 0, em_branco: 0, repetidas: 0, sem_ordem: false, antiga: false, m };
            let v = outra.no(n, 0);
            if v.iter().flatten().filter(|n| m.coisas.contains_key(n)).count() > paginas.len() {
                (paginas, melhor) = (v, Some(outra));
            }
        }
        if let Some(outra) = melhor {
            (self.sem_lugar, self.sem_ordem, self.antiga) = (outra.sem_lugar, outra.sem_ordem, outra.antiga || m.tem_mudanca);
            return (paginas, false);
        }
        self.vistos.clear();
        // Os nós e as páginas cuja mãe se perdeu, na ordem do arquivo.
        let mae = |n: &u32| m.dicionario(*n)?.get(b"Parent").ok()?.as_reference().ok().map(|r| r.0);
        let mut soltas: Vec<u32> = m.coisas.iter().filter(|(n, c)| c.objeto.as_dict().is_ok_and(|d| e_no(d) || e_pagina(d)) && !mae(n).is_some_and(|p| m.dicionario(p).is_some_and(e_no))).map(|(n, _)| *n).collect();
        soltas.sort_by_key(|n| m.coisas[n].primeiro);
        let v = self.soltas(soltas, 0);
        if !v.is_empty() {
            return (v, true);
        }
        let mut todas: Vec<u32> = m.coisas.iter().filter(|(_, c)| e_do_tipo(&c.objeto, b"Page")).map(|(n, _)| *n).collect();
        todas.sort_by_key(|n| m.coisas[n].primeiro);
        (self.soltas(todas, 0), true)
    }
}
