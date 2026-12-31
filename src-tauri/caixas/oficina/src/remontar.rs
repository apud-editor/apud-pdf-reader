//! Remontar: de um arquivo com o índice ou alguma página estragada, um PDF que o leitor abre inteiro. Só na memória;
//! o arquivo da pessoa fica como está.

use crate::consertar;
use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::pdfium::Motor;
use lopdf::{dictionary, Dictionary, Object, ObjectId};
use std::collections::BTreeMap;

pub struct Remontado {
    pub pdf: Vec<u8>,
    /// As páginas que se perderam e estão em branco, a partir de 1.
    pub perdidas: Vec<u32>,
}

pub fn remontar(motor: &Motor, bytes: &[u8], senha: &str) -> Result<Remontado, Falha> {
    // O conserto de verdade vem primeiro: é o que mais recupera, e o único que sabe se o desenho de uma página se lê.
    if let Some((c, pdf)) = consertar::na_memoria(motor, bytes, senha) {
        return Ok(Remontado { pdf, perdidas: c.faltas.iter().filter(|f| f.em_branco).map(|f| f.pagina).collect() });
    }
    // O arquivo que só o PDFium entende. O conserto pequeno guarda tudo o que ele ainda tem, também o sumário e os links.
    let consertado = Documento::abrir(bytes, senha, false)
        .and_then(|doc| conserto(motor, &doc, bytes, senha))
        .or_else(|_| Documento::abrir(bytes, senha, true).and_then(|doc| conserto(motor, &doc, bytes, senha)));
    if let Ok(Some(pronto)) = consertado {
        return Ok(pronto);
    }
    // Se não serviu, o PDFium escreve de novo o que conseguiu ler.
    let pdf = motor.abrir(bytes, Some(senha))?;
    let perdidas = (0..pdf.paginas()).filter(|i| pdf.pagina(*i).is_none()).map(|i| i as u32 + 1).collect();
    let refeito = pdf.refazer()?;
    motor.abrir(&refeito, Some(senha))?;
    Ok(Remontado { pdf: refeito, perdidas })
}

/// `None` quando não há o que consertar aqui.
fn conserto(motor: &Motor, doc: &Documento, bytes: &[u8], senha: &str) -> Result<Option<Remontado>, Falha> {
    let mut perdidas = Vec::new();
    let mut trocadas: BTreeMap<ObjectId, Object> = BTreeMap::new();
    for (i, id) in doc.paginas().iter().enumerate() {
        if doc.pagina(i).is_none() {
            perdidas.push(i as u32 + 1);
            trocadas.insert(*id, Object::Dictionary(em_branco(doc, i)));
        }
    }
    if trocadas.is_empty() && !doc.indice_foi_refeito() {
        return Ok(None);
    }
    let pdf = [bytes, &doc.final_novo(&trocadas)?].concat();
    let conferido = motor.abrir(&pdf, Some(senha))?;
    let abrem = (0..conferido.paginas()).filter(|i| conferido.pagina(*i).is_some()).count();
    drop(conferido);
    if abrem != doc.paginas().len() {
        return Err(Falha::nova(Motivo::Estrutura, "o conserto não bastou"));
    }
    Ok(Some(Remontado { pdf, perdidas }))
}

/// Uma página vazia, do tamanho da vizinha.
fn em_branco(doc: &Documento, indice: usize) -> Dictionary {
    let id = doc.paginas()[indice];
    let mut d = dictionary! { "Type" => "Page", "Resources" => Dictionary::new() };
    let vizinha = (0..indice).rev().chain(indice + 1..doc.paginas().len()).find_map(|i| doc.pagina(i));
    for chave in ["MediaBox", "Rotate"] {
        if let Some(valor) = vizinha.and_then(|p| doc.herdado(p, chave)) {
            d.set(chave, valor.clone());
        }
    }
    let da_pagina = |o: &Object| matches!(o, Object::Reference(r) if *r == id);
    let mae = doc.objetos().find(|(_, o)| {
        let filhas = doc.dicionario(o).and_then(|d| doc.campo(d, "Kids"));
        matches!(filhas, Some(Object::Array(v)) if v.iter().any(da_pagina))
    });
    if let Some((&mae, _)) = mae {
        d.set("Parent", mae);
    }
    d
}
