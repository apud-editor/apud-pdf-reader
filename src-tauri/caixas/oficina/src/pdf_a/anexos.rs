//! Os anexos: num PDF/A-2 só cabe anexo que também seja PDF/A. Os outros saem, e a pessoa fica sabendo quais.

use super::conferir::conferir;
use super::Ficou;
use crate::cobrir::limpo::{aberto, folhas, texto};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId};
use std::collections::HashMap;

pub fn arrumar(pdf: &mut Inteiro, ficou: &mut Ficou) {
    let mut julgados: HashMap<ObjectId, bool> = HashMap::new();
    let mut nomes: Vec<String> = Vec::new();
    let ids: Vec<ObjectId> = pdf.objetos().keys().copied().collect();
    for id in ids {
        let com_anexo = |o: &Object| tem(o);
        if !com_anexo(&pdf.objetos()[&id]) {
            continue;
        }
        let mut o = pdf.objetos()[&id].clone();
        em(pdf, &mut o, &mut julgados, &mut nomes);
        pdf.objetos_mut().insert(id, o);
    }
    if nomes.is_empty() {
        return;
    }
    // A lista dos anexos fica só com os que ficaram, e a apresentação deles não faz mais sentido.
    let raiz = pdf.raiz();
    let Some(mut c) = pdf.catalogo().cloned() else { return };
    c.remove(b"Collection");
    if let Some(mut n) = pdf.dicionario(&c, "Names").cloned() {
        let ficam: Vec<Object> = n.get(b"EmbeddedFiles").map(|e| folhas(pdf, e, "Names")).unwrap_or_default().into_iter()
            .filter(|(_, f)| pdf.seguir(f).and_then(|f| f.as_dict().ok()).is_some_and(|f| f.has(b"EF")))
            .flat_map(|(n, f)| [n.clone(), f.clone()]).collect();
        match ficam.is_empty() {
            true => drop(n.remove(b"EmbeddedFiles")),
            false => n.set("EmbeddedFiles", Dictionary::from_iter([(b"Names".to_vec(), Object::Array(ficam))])),
        }
        c.set("Names", n);
    }
    pdf.objetos_mut().insert(raiz, c.into());
    nomes.sort();
    nomes.dedup();
    ficou.anexos = nomes;
}

fn tem(o: &Object) -> bool {
    match o {
        Object::Dictionary(d) => d.has(b"EF") || d.iter().any(|(_, o)| tem(o)),
        Object::Stream(s) => s.dict.iter().any(|(_, o)| tem(o)),
        Object::Array(v) => v.iter().any(tem),
        _ => false,
    }
}

fn em(pdf: &Inteiro, o: &mut Object, julgados: &mut HashMap<ObjectId, bool>, nomes: &mut Vec<String>) {
    let d = match o {
        Object::Dictionary(d) => d,
        Object::Stream(s) => &mut s.dict,
        Object::Array(v) => return v.iter_mut().for_each(|o| em(pdf, o, julgados, nomes)),
        _ => return,
    };
    if d.has(b"EF") {
        let bom = pdf.dicionario(d, "EF").is_some_and(|e| !e.is_empty() && e.iter().all(|(_, f)| {
            let Ok(id) = f.as_reference() else { return false };
            *julgados.entry(id).or_insert_with(|| {
                matches!(pdf.seguir(f), Some(Object::Stream(s)) if aberto(pdf, s).is_some_and(|b| b.starts_with(b"%PDF") && conferir(&b).is_empty()))
            })
        }));
        let nome = ["UF", "F", "Unix", "DOS", "Mac"].iter().find_map(|k| match pdf.campo(d, k) {
            Some(Object::String(t, _)) => Some(texto(t)),
            _ => None,
        }).unwrap_or_default();
        if bom {
            for k in ["F", "UF"] {
                if !d.has(k.as_bytes()) {
                    d.set(k, lopdf::text_string(&nome));
                }
            }
        } else {
            d.remove(b"EF");
            d.remove(b"RF");
            // O nome pode vir com a pasta em que estava.
            nomes.push(nome.rsplit(['/', '\\']).next().unwrap_or_default().to_string());
        }
    }
    d.iter_mut().for_each(|(_, o)| em(pdf, o, julgados, nomes));
}
