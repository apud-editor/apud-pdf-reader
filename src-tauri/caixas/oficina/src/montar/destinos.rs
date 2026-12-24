//! Para onde o PDF leva: os links de dentro, os destinos com nome e o sumário. Só fica o que leva a uma página que
//! continua; os nomes viram o próprio lugar, para dois PDFs com nomes iguais não se confundirem.

use super::copia::{escrito, Copia, Objetos};
use crate::documento::Documento;
use lopdf::{Dictionary, Object, ObjectId, StringFormat};
use std::collections::{HashMap, HashSet};

/// Uma árvore de nomes ou de números do PDF, em ordem. `chave`: "Names" ou "Nums".
pub fn folhas<'a>(de: &'a Documento, raiz: Option<&'a Object>, chave: &str) -> Vec<(&'a Object, &'a Object)> {
    let (mut achadas, mut vistos) = (Vec::new(), HashSet::new());
    let mut por_ver: Vec<&Object> = raiz.into_iter().collect();
    while let Some(o) = por_ver.pop() {
        if o.as_reference().is_ok_and(|id| !vistos.insert(id)) {
            continue;
        }
        let Some(d) = de.dicionario(o) else { continue };
        if let Some(Object::Array(v)) = de.campo(d, chave) {
            achadas.extend(v.chunks_exact(2).filter_map(|p| Some((de.seguir(&p[0])?, &p[1]))));
        }
        if let Some(Object::Array(v)) = de.campo(d, "Kids") {
            por_ver.extend(v.iter().rev());
        }
    }
    achadas
}

/// Escreve uma árvore no PDF novo. As entradas já vêm em ordem.
pub fn arvore(novos: &mut Objetos, entradas: Vec<(Object, Object)>, chave: &str) -> ObjectId {
    const POR_FOLHA: usize = 200;
    let par = |v: &[(Object, Object)]| Object::Array(v.iter().flat_map(|(a, b)| [a.clone(), b.clone()]).collect());
    let mut raiz = Dictionary::new();
    if entradas.len() <= POR_FOLHA {
        raiz.set(chave, par(&entradas));
    } else {
        let mut ramos = Vec::new();
        for folha in entradas.chunks(POR_FOLHA) {
            let mut d = Dictionary::new();
            d.set("Limits", vec![folha[0].0.clone(), folha[folha.len() - 1].0.clone()]);
            d.set(chave, par(folha));
            ramos.push(Object::Reference(novos.por(d)));
        }
        raiz.set("Kids", ramos);
    }
    novos.por(raiz)
}

pub fn com_nome(de: &Documento) -> HashMap<Vec<u8>, Object> {
    let mut nomes = HashMap::new();
    let Some(catalogo) = de.catalogo() else { return nomes };
    let modernos = de.campo(catalogo, "Names").and_then(|n| de.dicionario(n)).and_then(|n| n.get(b"Dests").ok());
    for (nome, destino) in folhas(de, modernos, "Names") {
        if let Object::String(nome, _) = nome {
            nomes.entry(nome.clone()).or_insert_with(|| destino.clone());
        }
    }
    for (nome, destino) in de.campo(catalogo, "Dests").and_then(|d| de.dicionario(d)).into_iter().flat_map(|d| d.iter()) {
        nomes.entry(nome.clone()).or_insert_with(|| destino.clone());
    }
    nomes
}

impl Copia<'_> {
    /// O destino no PDF novo, e o lugar da página em que cai. `None` quando a página não foi.
    pub fn destino(&mut self, o: &Object) -> Option<(Object, usize)> {
        let nomes = self.nomes;
        let mut o = o;
        for _ in 0..8 {
            match self.de.seguir(o)? {
                Object::Name(nome) | Object::String(nome, _) => o = nomes.get(nome)?,
                Object::Dictionary(d) => o = d.get(b"D").ok()?,
                Object::Array(v) => {
                    let indice = match v.first()? {
                        Object::Reference(id) => *self.indices.get(id)?,
                        // Pelo número da página é jeito de apontar para outro arquivo, mas há quem escreva assim aqui.
                        Object::Integer(n) => usize::try_from(*n).ok()?,
                        _ => return None,
                    };
                    let nova = (*self.novas.get(indice)?)?;
                    let resto = v[1..].iter().map(|o| self.valor(o));
                    let destino: Vec<Object> = std::iter::once(nova.id.into()).chain(resto).collect();
                    return Some((destino.into(), nova.lugar));
                }
                _ => return None,
            }
        }
        None
    }

    /// Uma ação: o que acontece ao clicar. `None` quando ela só levava a uma página que não foi.
    pub fn acao(&mut self, o: &Object) -> Option<Object> {
        if self.precisa_mudar(o) {
            self.mudada(o, 0)
        } else {
            Some(self.valor(o)).filter(|v| !v.is_null())
        }
    }

    fn precisa_mudar(&self, o: &Object) -> bool {
        let (mut por_ver, mut faltam) = (vec![o], 256);
        while let Some(d) = por_ver.pop().and_then(|o| self.de.dicionario(o)) {
            let muda = match self.nome(d, "S") {
                b"GoTo" | b"Thread" => true,
                b"Hide" | b"ResetForm" | b"SubmitForm" => !self.campos_trocados.is_empty(),
                b"URI" => self.base_dos_links.is_some(),
                _ => false,
            };
            faltam -= 1;
            if muda || faltam == 0 {
                return true;
            }
            match d.get(b"Next").ok().and_then(|n| self.de.seguir(n)) {
                Some(Object::Array(v)) => por_ver.extend(v),
                Some(_) => por_ver.extend(d.get(b"Next").ok()),
                None => {}
            }
        }
        false
    }

    fn mudada(&mut self, o: &Object, fundo: usize) -> Option<Object> {
        let de = self.de;
        let d = de.dicionario(o).filter(|_| fundo < 32)?;
        let seguintes: Vec<Object> = match d.get(b"Next").ok().and_then(|n| de.seguir(n)) {
            Some(Object::Array(v)) => v.iter().filter_map(|n| self.mudada(n, fundo + 1)).collect(),
            Some(_) => d.get(b"Next").ok().and_then(|n| self.mudada(n, fundo + 1)).into_iter().collect(),
            None => Vec::new(),
        };
        let mut nova = self.dicionario(d, &["Next", "D", "SD", "Fields", "T"]);
        let fica = match self.nome(d, "S") {
            b"GoTo" => match d.get(b"D").ok().and_then(|o| self.destino(o)) {
                Some((destino, _)) => {
                    nova.set("D", destino);
                    true
                }
                None => false,
            },
            b"Thread" => false,
            tipo => {
                for chave in ["D", "SD"] {
                    if let Ok(v) = d.get(chave.as_bytes()) {
                        nova.set(chave, self.valor(v));
                    }
                }
                for chave in ["Fields", "T"] {
                    let Ok(v) = d.get(chave.as_bytes()) else { continue };
                    let trocado = match de.seguir(v) {
                        Some(Object::Array(nomes)) => Object::Array(nomes.iter().map(|n| self.nome_de_campo(n)).collect()),
                        _ => self.nome_de_campo(v),
                    };
                    nova.set(chave, trocado);
                }
                if let (b"URI", Some(base), Some(Object::String(resto, _))) = (tipo, &self.base_dos_links, de.campo(d, "URI")) {
                    if !tem_protocolo(resto) {
                        nova.set("URI", Object::String([&base[..], resto].concat(), StringFormat::Literal));
                    }
                }
                true
            }
        };
        if !fica {
            // Sem ela, vale o que vinha depois.
            let mut resto = seguintes.into_iter();
            let mut primeira = resto.next()?;
            let faltam: Vec<Object> = resto.collect();
            if let (Object::Dictionary(p), false) = (&mut primeira, faltam.is_empty()) {
                if !p.has(b"Next") {
                    p.set("Next", faltam);
                }
            }
            return Some(primeira);
        }
        if !seguintes.is_empty() {
            nova.set("Next", seguintes);
        }
        Some(nova.into())
    }
}

/// "https:", "mailto:"… e não um pedaço de endereço.
fn tem_protocolo(endereco: &[u8]) -> bool {
    let ate = endereco.iter().position(|b| !(b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.')));
    ate.is_some_and(|i| i > 0 && endereco[i] == b':')
}

/// Um item do sumário, já do PDF novo.
pub struct Item {
    pub escrito: Dictionary,
    pub aberto: bool,
    pub filhos: Vec<Item>,
    /// O lugar da página para onde leva, a partir de zero.
    pub lugar: Option<usize>,
}

/// O sumário de um PDF dentro do novo.
pub struct Capitulo {
    /// Com título, vira um item só, com o sumário do PDF dentro dele.
    pub titulo: Option<String>,
    pub primeira: usize,
    pub itens: Vec<Item>,
}

const FUNDO: usize = 500;

/// Os itens que continuam, a partir do primeiro de uma lista.
pub fn sumario(c: &mut Copia, primeiro: &Object, vistos: &mut HashSet<ObjectId>, fundo: usize) -> Vec<Item> {
    let de = c.de;
    let (mut itens, mut antes): (Vec<Item>, Option<usize>) = (Vec::new(), None);
    let mut em_ordem = true;
    let mut agora = Some(primeiro);
    while let Some(o) = agora {
        if fundo > FUNDO || o.as_reference().is_ok_and(|id| !vistos.insert(id)) {
            break;
        }
        let Some(d) = de.dicionario(o) else { break };
        agora = d.get(b"Next").ok();

        let filhos = d.get(b"First").map(|f| sumario(c, f, vistos, fundo + 1)).unwrap_or_default();
        let mut novo = c.dicionario(d, &["Parent", "Prev", "Next", "First", "Last", "Count", "Dest", "A", "SE"]);
        // O sumário do PDF de onde veio estava na ordem das páginas?
        let velho = indice_do_destino(c, d);
        em_ordem &= velho.is_none_or(|v| antes.is_none_or(|a| a <= v));
        antes = velho.or(antes);

        let destino = destino_escrito(c, d);
        let achado = destino.and_then(|o| c.destino(o));
        let acao = if destino.is_none() { d.get(b"A").ok().and_then(|a| c.acao(a)) } else { None };
        let mut lugar = achado.as_ref().map(|(_, lugar)| *lugar);
        if let Some((destino, _)) = achado {
            novo.set("Dest", destino);
        } else if let Some(acao) = acao {
            novo.set("A", acao);
        } else {
            // A página dele saiu. O título de um grupo fica enquanto houver algo dentro dele.
            if filhos.is_empty() && !c.inteira {
                continue;
            }
            if let (Some(_), Some(Ok(destino))) = (destino, filhos.first().map(|f| f.escrito.get(b"Dest"))) {
                novo.set("Dest", destino.clone());
            }
            lugar = filhos.iter().find_map(|f| f.lugar);
        }
        let aberto = de.campo(d, "Count").and_then(|n| n.as_i64().ok()).unwrap_or(0) > 0;
        itens.push(Item { escrito: novo, aberto, filhos, lugar });
    }
    if c.fora_de_ordem && em_ordem {
        // As páginas mudaram de lugar, e o sumário vai atrás delas.
        let mut ultimo = 0;
        let mut com_lugar: Vec<(usize, Item)> = itens.into_iter().map(|i| {
            ultimo = i.lugar.unwrap_or(ultimo);
            (ultimo, i)
        }).collect();
        com_lugar.sort_by_key(|(lugar, _)| *lugar);
        return com_lugar.into_iter().map(|(_, i)| i).collect();
    }
    itens
}

fn destino_escrito<'a>(c: &Copia<'a>, d: &'a Dictionary) -> Option<&'a Object> {
    d.get(b"Dest").ok().or_else(|| {
        let acao = c.de.dicionario(d.get(b"A").ok()?)?;
        (c.nome(acao, "S") == b"GoTo").then(|| acao.get(b"D").ok()).flatten()
    })
}

/// A página para onde o item levava no PDF de onde veio.
fn indice_do_destino(c: &Copia, d: &Dictionary) -> Option<usize> {
    let mut o = destino_escrito(c, d)?;
    for _ in 0..8 {
        match c.de.seguir(o)? {
            Object::Name(nome) | Object::String(nome, _) => o = c.nomes.get(nome)?,
            Object::Dictionary(d) => o = d.get(b"D").ok()?,
            Object::Array(v) => return c.indices.get(&v.first()?.as_reference().ok()?).copied(),
            _ => return None,
        }
    }
    None
}

/// O sumário do PDF novo, com o de cada um dos que entraram. `None` se nenhum tinha.
pub fn escrever_sumario(novos: &mut Objetos, mut capitulos: Vec<Capitulo>, paginas: &[ObjectId]) -> Option<ObjectId> {
    capitulos.sort_by_key(|c| c.primeira);
    let mut itens: Vec<Item> = Vec::new();
    let (com_titulo, soltos): (Vec<_>, Vec<_>) = capitulos.into_iter().partition(|c| c.titulo.is_some());
    itens.extend(soltos.into_iter().flat_map(|c| c.itens));
    for c in com_titulo {
        let mut d = Dictionary::new();
        d.set("Title", escrito(&c.titulo.unwrap_or_default()));
        d.set("Dest", vec![paginas[c.primeira].into(), Object::Name(b"Fit".to_vec())]);
        let item = Item { escrito: d, aberto: false, filhos: c.itens, lugar: Some(c.primeira) };
        // Entre os capítulos do outro PDF, no lugar em que as páginas dele entraram.
        let onde = itens.iter().position(|i| i.lugar.is_some_and(|l| l > c.primeira)).unwrap_or(itens.len());
        itens.insert(onde, item);
    }
    if itens.is_empty() {
        return None;
    }
    let raiz = novos.numero();
    let (primeiro, ultimo, quantos) = ligar(novos, itens, raiz)?;
    let mut d = Dictionary::new();
    d.set("Type", Object::Name(b"Outlines".to_vec()));
    d.set("First", primeiro);
    d.set("Last", ultimo);
    d.set("Count", quantos);
    novos.todos.insert(raiz, d.into());
    Some(raiz)
}

/// Devolve o primeiro, o último e quantos aparecem quando a lista está aberta.
fn ligar(novos: &mut Objetos, itens: Vec<Item>, mae: ObjectId) -> Option<(ObjectId, ObjectId, i64)> {
    let ids: Vec<ObjectId> = itens.iter().map(|_| novos.numero()).collect();
    let mut quantos = itens.len() as i64;
    for (i, item) in itens.into_iter().enumerate() {
        let mut d = item.escrito;
        d.set("Parent", mae);
        if i > 0 {
            d.set("Prev", ids[i - 1]);
        }
        if let Some(seguinte) = ids.get(i + 1) {
            d.set("Next", *seguinte);
        }
        if let Some((primeiro, ultimo, dentro)) = ligar(novos, item.filhos, ids[i]) {
            d.set("First", primeiro);
            d.set("Last", ultimo);
            d.set("Count", if item.aberto { dentro } else { -dentro });
            quantos += if item.aberto { dentro } else { 0 };
        }
        novos.todos.insert(ids[i], d.into());
    }
    Some((*ids.first()?, *ids.last()?, quantos))
}
