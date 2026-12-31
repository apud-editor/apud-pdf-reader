//! Levar objetos de um PDF para o PDF novo. Cada objeto leva junto tudo de que depende (a página leva as letras, as
//! letras levam o arquivo da fonte…), menos o que não pode ir: a página que saiu e o que é só dela.

use crate::documento::Documento;
use crate::ler::texto_de;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Os objetos do PDF novo.
#[derive(Default)]
pub struct Objetos {
    pub todos: BTreeMap<ObjectId, Object>,
    /// Os que podem ser um só quando saem iguais: letras, imagens, cores… Uma página ou uma anotação, não.
    pub repetiveis: HashSet<ObjectId>,
    ultimo: u32,
}

impl Objetos {
    /// Os de um PDF já lido, para se desenhar nele mesmo.
    pub fn de(todos: BTreeMap<ObjectId, Object>) -> Self {
        let ultimo = todos.keys().map(|id| id.0).max().unwrap_or(0);
        Self { todos, repetiveis: HashSet::new(), ultimo }
    }

    pub fn numero(&mut self) -> ObjectId {
        self.ultimo += 1;
        (self.ultimo, 0)
    }

    pub fn por(&mut self, objeto: impl Into<Object>) -> ObjectId {
        let id = self.numero();
        self.todos.insert(id, objeto.into());
        id
    }

    /// Um objeto igual a outro que já esteja lá vai ser o mesmo.
    pub fn por_repetivel(&mut self, objeto: impl Into<Object>) -> ObjectId {
        let id = self.por(objeto);
        self.repetiveis.insert(id);
        id
    }

    pub fn seguir<'o>(&'o self, o: &'o Object) -> Option<&'o Object> {
        match o {
            Object::Reference(id) => self.todos.get(id),
            Object::Null => None,
            _ => Some(o),
        }
    }

    pub fn campo<'o>(&'o self, d: &'o Dictionary, chave: &str) -> Option<&'o Object> {
        d.get(chave.as_bytes()).ok().and_then(|o| self.seguir(o))
    }

    pub fn dicionario(&mut self, id: ObjectId) -> Option<&mut Dictionary> {
        match self.todos.get_mut(&id)? {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&mut s.dict),
            _ => None,
        }
    }

    pub fn lista(&self, d: &Dictionary, chave: &str) -> Vec<Object> {
        match self.campo(d, chave) {
            Some(Object::Array(v)) => v.clone(),
            _ => Vec::new(),
        }
    }
}

/// Uma página que continua: o número do objeto novo e o lugar dela no PDF novo, a partir de zero.
#[derive(Clone, Copy)]
pub struct Nova {
    pub id: ObjectId,
    pub lugar: usize,
}

/// A cópia do que interessa de um dos PDFs.
pub struct Copia<'a> {
    pub de: &'a Documento<'static>,
    pub novos: &'a mut Objetos,
    /// Os destinos com nome do PDF de onde se copia.
    pub nomes: &'a HashMap<Vec<u8>, Object>,
    /// O que foi feito de cada página dele, na ordem dele.
    pub novas: Vec<Option<Nova>>,
    /// Do objeto da página para a posição dela.
    pub indices: HashMap<ObjectId, usize>,
    /// Vão todas as páginas dele.
    pub inteira: bool,
    /// As páginas dele saem noutra ordem.
    pub fora_de_ordem: bool,
    /// Os campos que mudaram de nome, para não se confundirem com os de outro PDF.
    pub campos_trocados: HashMap<String, String>,
    /// O começo dos endereços da internet escritos pela metade, quando o PDF novo não pode dizer isso por todos.
    pub base_dos_links: Option<Vec<u8>>,
    mapa: HashMap<ObjectId, Option<ObjectId>>,
    fila: Vec<(ObjectId, ObjectId)>,
}

impl<'a> Copia<'a> {
    pub fn nova(de: &'a Documento<'static>, novos: &'a mut Objetos, nomes: &'a HashMap<Vec<u8>, Object>, novas: Vec<Option<Nova>>) -> Self {
        let mut indices = HashMap::new();
        for (i, id) in de.paginas().iter().enumerate() {
            // A mesma página pode aparecer duas vezes: vale a primeira que continua.
            let vale = novas[i].is_some() && indices.get(id).is_none_or(|outra: &usize| novas[*outra].is_none());
            if vale || !indices.contains_key(id) {
                indices.insert(*id, i);
            }
        }
        let mapa = indices.iter().map(|(id, i)| (*id, novas[*i].map(|n| n.id))).collect();
        let lugares: Vec<usize> = novas.iter().flatten().map(|n| n.lugar).collect();
        Self {
            de,
            novos,
            nomes,
            inteira: novas.iter().all(Option::is_some),
            fora_de_ordem: !lugares.is_sorted(),
            novas,
            indices,
            campos_trocados: HashMap::new(),
            base_dos_links: None,
            mapa,
            fila: Vec::new(),
        }
    }

    /// Este objeto não vai: quem aponta para ele passa a apontar para nada.
    pub fn deixar(&mut self, id: ObjectId) {
        self.mapa.insert(id, None);
    }

    /// Dá um número novo a um objeto que quem chama vai escrever.
    pub fn reservar(&mut self, id: ObjectId) -> ObjectId {
        let novo = self.novos.numero();
        self.mapa.insert(id, Some(novo));
        novo
    }

    /// O número novo do que já se copiou ou reservou.
    pub fn novo(&self, id: ObjectId) -> Option<ObjectId> {
        self.mapa.get(&id).copied().flatten()
    }

    pub fn ja_decidido(&self, id: ObjectId) -> bool {
        self.mapa.contains_key(&id)
    }

    pub fn referencia(&mut self, id: ObjectId) -> Object {
        if let Some(novo) = self.mapa.get(&id) {
            return novo.map_or(Object::Null, Object::Reference);
        }
        let vai = self.de.objeto(id).is_some_and(|o| !e_do_esqueleto(o));
        if !vai {
            self.deixar(id);
            return Object::Null;
        }
        let novo = self.reservar(id);
        self.fila.push((id, novo));
        Object::Reference(novo)
    }

    pub fn valor(&mut self, o: &Object) -> Object {
        match o {
            Object::Reference(id) => self.referencia(*id),
            Object::Array(v) => Object::Array(v.iter().map(|o| self.valor(o)).collect()),
            Object::Dictionary(d) => Object::Dictionary(self.dicionario(d, &[])),
            Object::Stream(s) => Object::Stream(self.fluxo(s)),
            outro => outro.clone(),
        }
    }

    /// O dicionário sem estas chaves, e sem as que apontam para o que não foi.
    pub fn dicionario(&mut self, d: &Dictionary, menos: &[&str]) -> Dictionary {
        let mut novo = Dictionary::new();
        for (chave, valor) in d.iter() {
            // Os números da estrutura mudam: quem os escreve de novo é `estrutura.rs`.
            if matches!(&chave[..], b"StructParent" | b"StructParents") || menos.iter().any(|m| m.as_bytes() == chave) {
                continue;
            }
            let valor = self.valor(valor);
            if !valor.is_null() {
                novo.set(chave.clone(), valor);
            }
        }
        novo
    }

    fn fluxo(&mut self, s: &Stream) -> Stream {
        let mut dict = self.dicionario(&s.dict, &["Length", "DL"]);
        sem_a_cifra(&mut dict);
        dict.set("Length", s.content.len() as i64);
        Stream { dict, content: s.content.clone(), allows_compression: s.allows_compression, start_position: None }
    }

    /// Copia tudo o que se prometeu até aqui.
    pub fn esvaziar(&mut self) {
        while let Some((velho, novo)) = self.fila.pop() {
            let de = self.de;
            let Some(objeto) = de.objeto(velho) else { continue };
            let copiado = self.valor(objeto);
            if !tem_dono(&copiado) {
                self.novos.repetiveis.insert(novo);
            }
            self.novos.todos.insert(novo, copiado);
        }
    }

    pub fn lista(&self, d: &'a Dictionary, chave: &str) -> &'a [Object] {
        match self.de.campo(d, chave) {
            Some(Object::Array(v)) => v,
            _ => &[],
        }
    }

    pub fn nome(&self, d: &'a Dictionary, chave: &str) -> &'a [u8] {
        self.de.campo(d, chave).and_then(|o| o.as_name().ok()).unwrap_or_default()
    }

    /// O nome completo de um campo de formulário, como os botões o escrevem, já com a troca.
    pub fn nome_de_campo(&mut self, o: &Object) -> Object {
        let Some(Object::String(..)) = self.de.seguir(o) else { return self.valor(o) };
        let nome = texto_de(self.de, o);
        let (raiz, resto) = nome.split_once('.').map_or((&nome[..], None), |(a, b)| (a, Some(b)));
        match self.campos_trocados.get(raiz) {
            Some(novo) => escrito(&resto.map_or_else(|| novo.clone(), |r| format!("{novo}.{r}"))),
            None => self.valor(o),
        }
    }
}

/// Um texto como o PDF o guarda.
pub fn escrito(texto: &str) -> Object {
    lopdf::text_string(texto)
}

/// O que liga o PDF de onde se copia. Só vai para o novo pela mão de quem cuida de cada parte.
fn e_do_esqueleto(o: &Object) -> bool {
    let d = match o {
        Object::Dictionary(d) => d,
        Object::Stream(s) => &s.dict,
        _ => return false,
    };
    matches!(d.get_type(), Ok(b"Page" | b"Pages" | b"Template" | b"Catalog" | b"StructElem" | b"StructTreeRoot" | b"Outlines" | b"Bead" | b"Thread" | b"ObjStm" | b"XRef"))
}

/// Uma camada, uma anotação e um campo são o que são, e não o que está escrito neles.
fn tem_dono(o: &Object) -> bool {
    match o {
        Object::Dictionary(d) => matches!(d.get_type(), Ok(b"OCG" | b"Annot" | b"Page")) || d.has(b"Parent") || d.has(b"Kids"),
        _ => false,
    }
}

/// O arquivo novo sai sem senha: o que dizia como decifrar perde o sentido.
fn sem_a_cifra(d: &mut Dictionary) {
    let e_cifra = |o: &Object| matches!(o, Object::Name(n) if n == b"Crypt");
    match d.get(b"Filter") {
        Ok(f) if e_cifra(f) => {
            d.remove(b"Filter");
            d.remove(b"DecodeParms");
        }
        Ok(Object::Array(v)) if v.first().is_some_and(e_cifra) => {
            let resto = v[1..].to_vec();
            d.set("Filter", resto);
            if let Ok(Object::Array(p)) = d.get(b"DecodeParms") {
                let resto = p.get(1..).unwrap_or_default().to_vec();
                d.set("DecodeParms", resto);
            }
        }
        _ => {}
    }
}
