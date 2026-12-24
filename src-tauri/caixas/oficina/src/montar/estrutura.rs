//! A estrutura para leitor de tela: a árvore que diz o que é título, parágrafo, lista ou figura, e em que ordem se lê.
//! Cada ramo aponta para pedaços do desenho das páginas, e cada pedaço, pelo número dele, para o ramo. Ficam os ramos
//! que têm alguma coisa nas páginas que continuam, e os números se escrevem de novo.

use super::copia::{Copia, Objetos};
use super::destinos::arvore;
use lopdf::{Dictionary, Object, ObjectId, StringFormat};
use std::collections::{BTreeMap, HashMap, HashSet};

const FUNDO: usize = 1000;
/// Um pedaço com número maior que isto só aparece em arquivo forjado.
const MAIOR_PEDACO: i64 = 1 << 20;

/// A estrutura do PDF novo, com a de todos os que entraram.
pub struct Estrutura {
    raiz: ObjectId,
    /// De quantos PDFs.
    quantas: usize,
    ramos: Vec<(Option<usize>, Object)>,
    pedacos: Vec<(Object, Object)>,
    papeis: Dictionary,
    classes: Dictionary,
    codigos: BTreeMap<Vec<u8>, ObjectId>,
    espacos: Vec<Object>,
    marcas: Dictionary,
}

/// O que se vai juntando ao percorrer a árvore de um PDF.
#[derive(Default)]
struct Andando {
    vistos: HashSet<ObjectId>,
    /// De cada página nova, que ramo tem cada pedaço.
    das_paginas: BTreeMap<ObjectId, BTreeMap<i64, ObjectId>>,
    /// O mesmo, para os pedaços que estão num desenho dentro da página.
    dos_desenhos: BTreeMap<ObjectId, BTreeMap<i64, ObjectId>>,
    /// Links, campos e outras peças inteiras.
    das_pecas: BTreeMap<ObjectId, ObjectId>,
    papeis: HashMap<Vec<u8>, Vec<u8>>,
    classes: HashMap<Vec<u8>, Vec<u8>>,
    codigos: HashMap<Vec<u8>, Vec<u8>>,
    novos_ramos: HashMap<ObjectId, ObjectId>,
    /// Os ramos que apontam para outros ramos ("ver a nota 3").
    apontam: Vec<(ObjectId, Vec<ObjectId>)>,
}

enum Ramo {
    /// Com o lugar da primeira página em que aparece.
    Vivo(Object, Option<usize>),
    /// Nada diz de que página é: uma célula vazia, por exemplo. Vai se o ramo em que está for.
    Neutro(Object),
    Morto,
}

impl Estrutura {
    pub fn nova(novos: &mut Objetos) -> Self {
        Self {
            raiz: novos.numero(),
            quantas: 0,
            ramos: Vec::new(),
            pedacos: Vec::new(),
            papeis: Dictionary::new(),
            classes: Dictionary::new(),
            codigos: BTreeMap::new(),
            espacos: Vec::new(),
            marcas: Dictionary::new(),
        }
    }

    /// Junta a estrutura de um PDF. Vem depois das páginas dele, que já têm de estar no PDF novo. `lingua`: a dele, quando
    /// o PDF novo diz outra.
    pub fn juntar(&mut self, c: &mut Copia, lingua: Option<Object>) {
        let de = c.de;
        let Some(catalogo) = de.catalogo() else { return };
        let Some(raiz) = de.campo(catalogo, "StructTreeRoot").and_then(|o| de.dicionario(o)) else { return };
        let mut a = Andando::default();
        self.sem_confundir(c, raiz, &mut a);

        let mut filhos = Vec::new();
        for k in soltos(c, raiz) {
            if let Ramo::Vivo(o, lugar) = self.ramo(c, &mut a, k, self.raiz, None, 0) {
                filhos.push((lugar, o));
            }
        }
        if filhos.is_empty() {
            return;
        }
        if let Some(lingua) = lingua {
            for (_, o) in &filhos {
                if let Some(d) = o.as_reference().ok().and_then(|id| c.novos.dicionario(id)).filter(|d| !d.has(b"Lang")) {
                    d.set("Lang", lingua.clone());
                }
            }
        }
        self.ramos.extend(filhos);
        self.quantas += 1;
        for (ramo, outros) in &a.apontam {
            let outros: Vec<Object> = outros.iter().filter_map(|id| a.novos_ramos.get(id)).map(|id| (*id).into()).collect();
            if let Some(d) = c.novos.dicionario(*ramo).filter(|_| !outros.is_empty()) {
                d.set("Ref", outros);
            }
        }
        for (onde, pedacos) in a.das_paginas.into_iter().chain(a.dos_desenhos) {
            let ate = pedacos.keys().next_back().map_or(0, |n| n + 1);
            let lista: Vec<Object> = (0..ate).map(|n| pedacos.get(&n).map_or(Object::Null, |id| (*id).into())).collect();
            let lista = c.novos.por(lista);
            self.numerar(c.novos, onde, "StructParents", lista);
        }
        for (peca, ramo) in a.das_pecas {
            self.numerar(c.novos, peca, "StructParent", ramo);
        }
        if let Some(m) = de.campo(catalogo, "MarkInfo").and_then(|o| de.dicionario(o)) {
            if self.marcas.is_empty() {
                self.marcas = c.dicionario(m, &[]);
            }
        }
    }

    fn numerar(&mut self, novos: &mut Objetos, onde: ObjectId, chave: &str, ramo: ObjectId) {
        if let Some(d) = novos.dicionario(onde) {
            d.set(chave, self.pedacos.len() as i64);
            self.pedacos.push(((self.pedacos.len() as i64).into(), ramo.into()));
        }
    }

    /// Dois PDFs podem dar o mesmo nome a coisas diferentes: um papel, uma classe, um código de célula.
    fn sem_confundir(&mut self, c: &mut Copia, raiz: &Dictionary, a: &mut Andando) {
        let de = c.de;
        for (chave, juntos, trocados) in [("RoleMap", &mut self.papeis, &mut a.papeis), ("ClassMap", &mut self.classes, &mut a.classes)] {
            let Some(dele) = de.campo(raiz, chave).and_then(|o| de.dicionario(o)) else { continue };
            for (nome, valor) in dele.iter() {
                let valor = c.valor(valor);
                match juntos.get(nome) {
                    Ok(ja) if *ja == valor => {}
                    Ok(_) => {
                        let livre = |n: &Vec<u8>| !juntos.has(n) && !dele.has(n);
                        let Some(novo) = (2..).map(|n| [&nome[..], format!("_{n}").as_bytes()].concat()).find(livre) else { continue };
                        juntos.set(novo.clone(), valor);
                        trocados.insert(nome.clone(), novo);
                    }
                    Err(_) => juntos.set(nome.clone(), valor),
                }
            }
        }
        // Um papel pode ser explicado por outro que mudou de nome.
        for novo in a.papeis.values() {
            let alvo = self.papeis.get(novo).ok().and_then(|o| o.as_name().ok()).and_then(|n| a.papeis.get(n));
            if let Some(alvo) = alvo.cloned() {
                self.papeis.set(novo.clone(), Object::Name(alvo));
            }
        }
        for (codigo, _) in super::destinos::folhas(de, raiz.get(b"IDTree").ok(), "Names") {
            let Object::String(codigo, _) = codigo else { continue };
            if self.codigos.contains_key(codigo) {
                let livre = |n: &Vec<u8>| !self.codigos.contains_key(n);
                if let Some(novo) = (2..).map(|n| [&codigo[..], format!("_{n}").as_bytes()].concat()).find(livre) {
                    a.codigos.insert(codigo.clone(), novo);
                }
            }
        }
    }

    fn ramo(&mut self, c: &mut Copia, a: &mut Andando, o: &Object, mae: ObjectId, pagina: Option<usize>, fundo: usize) -> Ramo {
        let de = c.de;
        let nova_pagina = |c: &Copia, p: Option<usize>| p.and_then(|p| c.novas[p]);
        if let Some(Object::Integer(n)) = de.seguir(o) {
            let Some(nova) = nova_pagina(c, pagina).filter(|_| (0..MAIOR_PEDACO).contains(n)) else { return Ramo::Morto };
            a.das_paginas.entry(nova.id).or_default().insert(*n, mae);
            return Ramo::Vivo((*n).into(), Some(nova.lugar));
        }
        let Some(d) = de.dicionario(o) else { return Ramo::Morto };
        let dele = d.get(b"Pg").ok().and_then(|p| p.as_reference().ok()).and_then(|p| c.indices.get(&p).copied());
        let pagina = dele.or(pagina);
        let com_pagina = |c: &mut Copia, tipo: &str, menos: &[&str]| {
            let mut novo = c.dicionario(d, menos);
            novo.set("Type", Object::Name(tipo.into()));
            novo
        };
        match c.nome(d, "Type") {
            b"MCR" => {
                let numero = de.campo(d, "MCID").and_then(|n| n.as_i64().ok()).filter(|n| (0..MAIOR_PEDACO).contains(n));
                let (Some(nova), Some(numero)) = (nova_pagina(c, pagina), numero) else { return Ramo::Morto };
                match d.get(b"Stm").ok().and_then(|s| s.as_reference().ok()) {
                    Some(desenho) => {
                        let Some(desenho) = c.novo(desenho) else { return Ramo::Morto };
                        a.dos_desenhos.entry(desenho).or_default().insert(numero, mae);
                    }
                    None => {
                        a.das_paginas.entry(nova.id).or_default().insert(numero, mae);
                    }
                }
                let mut novo = com_pagina(c, "MCR", &["Pg"]);
                novo.set("Pg", nova.id);
                Ramo::Vivo(novo.into(), Some(nova.lugar))
            }
            b"OBJR" => {
                let peca = d.get(b"Obj").ok().and_then(|p| p.as_reference().ok()).and_then(|p| c.novo(p));
                let (Some(nova), Some(peca)) = (nova_pagina(c, pagina), peca) else { return Ramo::Morto };
                a.das_pecas.insert(peca, mae);
                let mut novo = com_pagina(c, "OBJR", &["Pg"]);
                novo.set("Pg", nova.id);
                Ramo::Vivo(novo.into(), Some(nova.lugar))
            }
            _ => self.elemento(c, a, (o, d), mae, (dele, pagina), fundo),
        }
    }

    fn elemento(&mut self, c: &mut Copia, a: &mut Andando, (o, d): (&Object, &Dictionary), mae: ObjectId, (dele, pagina): (Option<usize>, Option<usize>), fundo: usize) -> Ramo {
        let de = c.de;
        let velho = o.as_reference().ok();
        if fundo > FUNDO || !d.has(b"S") || velho.is_some_and(|id| !a.vistos.insert(id)) {
            return Ramo::Morto;
        }
        let id = c.novos.numero();
        let (mut filhos, mut vivo, mut morreu, mut lugar) = (Vec::new(), false, false, None);
        let mut de_antes = 0;
        let originais = soltos(c, d);
        let sem_filhos = originais.is_empty();
        for k in originais {
            match self.ramo(c, a, k, id, pagina, fundo + 1) {
                Ramo::Vivo(o, onde) => {
                    vivo = true;
                    de_antes = onde.unwrap_or(de_antes);
                    lugar = [lugar, onde].into_iter().flatten().min();
                    filhos.push((de_antes, o));
                }
                Ramo::Neutro(o) => filhos.push((de_antes, o)),
                Ramo::Morto => morreu = true,
            }
        }
        // O que ele diz por escrito, no lugar do que se vê: pode ser o texto da página que saiu.
        let fala = ["Alt", "ActualText", "E", "T"].iter().any(|k| d.has(k.as_bytes()));
        if !vivo {
            let da_pagina = dele.map(|p| c.novas[p]);
            match da_pagina {
                Some(None) => return Ramo::Morto,
                Some(Some(nova)) if sem_filhos => (vivo, lugar) = (true, Some(nova.lugar)),
                _ if c.inteira => {}
                _ if morreu || fala => return Ramo::Morto,
                _ => {}
            }
        }
        if c.fora_de_ordem {
            filhos.sort_by_key(|(onde, _)| *onde);
        }

        let mut novo = c.dicionario(d, &["P", "K", "Pg", "S", "C", "ID", "Ref", "A"]);
        if morreu && !c.inteira {
            for k in ["Alt", "ActualText", "E"] {
                novo.remove(k.as_bytes());
            }
        }
        novo.set("P", mae);
        if let Some(nova) = dele.and_then(|p| c.novas[p]) {
            novo.set("Pg", nova.id);
        }
        let com_outro_nome = |trocados: &HashMap<Vec<u8>, Vec<u8>>, o: &Object| match o {
            Object::Name(n) => Object::Name(trocados.get(n).unwrap_or(n).clone()),
            outro => outro.clone(),
        };
        if let Some(papel) = de.campo(d, "S") {
            novo.set("S", com_outro_nome(&a.papeis, papel));
        }
        match de.campo(d, "C") {
            Some(Object::Array(v)) => {
                let v: Vec<Object> = v.iter().filter_map(|o| de.seguir(o)).map(|o| com_outro_nome(&a.classes, o)).collect();
                novo.set("C", v);
            }
            Some(classe) => novo.set("C", com_outro_nome(&a.classes, classe)),
            None => {}
        }
        if let Some(Object::String(codigo, _)) = de.campo(d, "ID") {
            let codigo = a.codigos.get(codigo).unwrap_or(codigo).clone();
            self.codigos.entry(codigo.clone()).or_insert(id);
            novo.set("ID", Object::String(codigo, StringFormat::Literal));
        }
        if let Ok(atributos) = d.get(b"A") {
            let atributos = if a.codigos.is_empty() { c.valor(atributos) } else { com_outros_codigos(c, &a.codigos, atributos, 0) };
            if !atributos.is_null() {
                novo.set("A", atributos);
            }
        }
        if let Some(espaco) = novo.get(b"NS").ok().filter(|n| !self.espacos.contains(n)) {
            self.espacos.push(espaco.clone());
        }
        let outros: Vec<ObjectId> = c.lista(d, "Ref").iter().filter_map(|o| o.as_reference().ok()).collect();
        if !outros.is_empty() {
            a.apontam.push((id, outros));
        }
        let mut filhos: Vec<Object> = filhos.into_iter().map(|(_, o)| o).collect();
        match filhos.len() {
            0 => {}
            1 => novo.set("K", filhos.remove(0)),
            _ => novo.set("K", filhos),
        }
        c.novos.todos.insert(id, novo.into());
        if let Some(velho) = velho {
            a.novos_ramos.insert(velho, id);
        }
        if vivo { Ramo::Vivo(id.into(), lugar) } else { Ramo::Neutro(id.into()) }
    }

    /// Escreve a raiz e devolve o que o catálogo diz dela. `None` quando nenhum PDF tinha estrutura.
    pub fn acabar(mut self, novos: &mut Objetos) -> Option<(ObjectId, Dictionary)> {
        if self.ramos.is_empty() {
            return None;
        }
        self.ramos.sort_by_key(|(lugar, _)| lugar.unwrap_or(usize::MAX));
        let mut ramos: Vec<Object> = self.ramos.into_iter().map(|(_, o)| o).collect();
        if self.quantas > 1 {
            // Um documento só, com o de cada PDF dentro dele.
            let id = novos.numero();
            for d in &ramos {
                if let Some(d) = d.as_reference().ok().and_then(|id| novos.dicionario(id)) {
                    d.set("P", id);
                }
            }
            let mut d = Dictionary::new();
            d.set("Type", Object::Name(b"StructElem".to_vec()));
            d.set("S", Object::Name(b"Document".to_vec()));
            d.set("P", self.raiz);
            d.set("K", std::mem::take(&mut ramos));
            novos.todos.insert(id, d.into());
            ramos.push(id.into());
        }
        let mut d = Dictionary::new();
        d.set("Type", Object::Name(b"StructTreeRoot".to_vec()));
        d.set("K", ramos);
        d.set("ParentTreeNextKey", self.pedacos.len() as i64);
        d.set("ParentTree", arvore(novos, self.pedacos, "Nums"));
        if !self.papeis.is_empty() {
            d.set("RoleMap", self.papeis);
        }
        if !self.classes.is_empty() {
            d.set("ClassMap", self.classes);
        }
        if !self.espacos.is_empty() {
            d.set("Namespaces", self.espacos);
        }
        if !self.codigos.is_empty() {
            let codigos = self.codigos.into_iter().map(|(c, id)| (Object::String(c, StringFormat::Literal), id.into())).collect();
            d.set("IDTree", arvore(novos, codigos, "Names"));
        }
        novos.todos.insert(self.raiz, d.into());
        if !self.marcas.has(b"Marked") {
            self.marcas.set("Marked", true);
        }
        Some((self.raiz, self.marcas))
    }
}

/// Os filhos de um ramo: nenhum, um só ou uma lista.
fn soltos<'a>(c: &Copia<'a>, d: &'a Dictionary) -> Vec<&'a Object> {
    match (d.get(b"K").ok(), c.de.campo(d, "K")) {
        (_, Some(Object::Array(v))) => v.iter().collect(),
        (Some(k), Some(_)) => vec![k],
        _ => Vec::new(),
    }
}

/// Uma célula de tabela diz quais são os títulos dela pelos códigos deles.
fn com_outros_codigos(c: &mut Copia, codigos: &HashMap<Vec<u8>, Vec<u8>>, o: &Object, fundo: usize) -> Object {
    let de = c.de;
    match de.seguir(o) {
        Some(Object::Array(v)) if fundo < 4 => Object::Array(v.iter().map(|o| com_outros_codigos(c, codigos, o, fundo + 1)).collect()),
        Some(Object::Dictionary(d)) if d.has(b"Headers") => {
            let mut novo = c.dicionario(d, &["Headers"]);
            let titulos = c.lista(d, "Headers").iter().filter_map(|o| match de.seguir(o)? {
                Object::String(s, f) => Some(Object::String(codigos.get(s).unwrap_or(s).clone(), *f)),
                _ => None,
            });
            novo.set("Headers", titulos.collect::<Vec<_>>());
            novo.into()
        }
        _ => c.valor(o),
    }
}
