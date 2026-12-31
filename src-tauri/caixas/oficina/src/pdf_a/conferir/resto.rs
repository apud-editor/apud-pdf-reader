//! O catálogo do arquivo: ações, formulário, camadas e o que mais não é desenho nem letra.

use super::Olhar;
use crate::cobrir::limpo::{folhas, nome, texto};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object};
use std::collections::HashSet;

const ACOES: [&[u8]; 7] = [b"GoTo", b"GoToR", b"GoToE", b"Thread", b"URI", b"Named", b"SubmitForm"];
const COM_NOME: [&[u8]; 4] = [b"NextPage", b"PrevPage", b"FirstPage", b"LastPage"];

pub fn e_acao_boa(pdf: &Inteiro, a: &Dictionary) -> bool {
    ACOES.contains(&nome(pdf, a, "S")) && (nome(pdf, a, "S") != b"Named" || COM_NOME.contains(&nome(pdf, a, "N")))
}

/// Uma ação e as que vêm depois dela.
pub fn acao(o: &mut Olhar, pdf: &Inteiro, a: Option<&Object>) {
    let mut por_ver: Vec<&Object> = a.into_iter().collect();
    let mut vistas = HashSet::new();
    while let Some(a) = por_ver.pop() {
        match pdf.seguir(a) {
            Some(Object::Dictionary(d)) if vistas.insert(std::ptr::from_ref(d)) => {
                o.se(!e_acao_boa(pdf, d), if nome(pdf, d, "S") == b"Named" { "6.5.1-2" } else { "6.5.1-1" });
                por_ver.extend(d.get(b"Next"));
            }
            Some(Object::Array(v)) if vistas.len() < 10_000 => {
                // Um lugar da página também é uma lista, e não tem ação dentro.
                por_ver.extend(v.iter().filter(|o| matches!(pdf.seguir(o), Some(Object::Dictionary(d)) if d.has(b"S"))));
            }
            Some(Object::Stream(_)) => o.falta("6.5.1-1"),
            _ => {}
        }
    }
}

pub fn catalogo(o: &mut Olhar, bytes: &[u8], pdf: &Inteiro, c: &Dictionary) {
    acao(o, pdf, c.get(b"OpenAction").ok());
    o.se(c.has(b"AA"), "6.5.2-1");
    o.se(c.has(b"Requirements"), "6.11-1");
    o.se(!matches!(pdf.campo(c, "NeedsRendering"), None | Some(Object::Boolean(false))), "6.4.2-2");
    if let Some(p) = pdf.dicionario(c, "Perms") {
        o.se(p.iter().any(|(k, _)| k != b"UR3" && k != b"DocMDP"), "6.1.12-1");
    }
    if let Some(n) = pdf.dicionario(c, "Names") {
        o.se(n.has(b"AlternatePresentations"), "6.10-1");
        // O veraPDF não olha aqui, mas um programa que roda sozinho ao abrir não cabe num PDF/A.
        o.se(n.get(b"JavaScript").is_ok_and(|j| !folhas(pdf, j, "Names").is_empty()), "6.5.1-1");
    }
    titulos(pdf, c).into_iter().for_each(|d| acao(o, pdf, d.get(b"A").ok()));
    if let Some(f) = pdf.dicionario(c, "AcroForm") {
        o.se(!matches!(pdf.campo(f, "NeedAppearances"), None | Some(Object::Boolean(false))), "6.4.1-3");
        o.se(f.has(b"XFA"), "6.4.2-1");
        campos(o, pdf, f.get(b"Fields").ok());
    }
    camadas(o, pdf, c);
    if pdf.assinado() {
        super::assinaturas::conferir(o, bytes, pdf);
    }
}

/// Todos os títulos do sumário.
pub fn titulos<'a>(pdf: &'a Inteiro, c: &'a Dictionary) -> Vec<&'a Dictionary> {
    let mut por_ver: Vec<&Object> = pdf.dicionario(c, "Outlines").and_then(|d| d.get(b"First").ok()).into_iter().collect();
    let (mut vistos, mut todos) = (HashSet::new(), Vec::new());
    while let Some(i) = por_ver.pop() {
        let Some(d) = pdf.seguir(i).and_then(|i| i.as_dict().ok()).filter(|d| vistos.insert(std::ptr::from_ref(*d))) else { continue };
        todos.push(d);
        por_ver.extend(["First", "Next"].iter().filter_map(|k| d.get(k.as_bytes()).ok()));
    }
    todos
}

fn campos(o: &mut Olhar, pdf: &Inteiro, todos: Option<&Object>) {
    let mut por_ver: Vec<&Object> = todos.into_iter().collect();
    let mut vistos = HashSet::new();
    while let Some(c) = por_ver.pop() {
        match pdf.seguir(c) {
            Some(Object::Array(v)) => por_ver.extend(v),
            Some(Object::Dictionary(d)) if vistos.insert(std::ptr::from_ref(d)) => {
                o.se(d.has(b"AA"), "6.4.1-2");
                por_ver.extend(d.get(b"Kids"));
            }
            _ => {}
        }
    }
}

fn camadas(o: &mut Olhar, pdf: &Inteiro, c: &Dictionary) {
    let Some(oc) = pdf.dicionario(c, "OCProperties") else { return };
    let lista = |d: &Dictionary, chave: &str| -> Vec<Object> {
        match pdf.campo(d, chave) {
            Some(Object::Array(v)) => v.clone(),
            _ => Vec::new(),
        }
    };
    // Uma camada sem nome não se acha na lista da tela.
    let tem_nome = |g: &Object| matches!(pdf.seguir(g), Some(Object::Dictionary(d)) if matches!(pdf.campo(d, "Name"), Some(Object::String(..))));
    o.se(!lista(oc, "OCGs").iter().all(|g| g.as_reference().is_ok() && tem_nome(g)), "6.9-3");
    let todas: HashSet<_> = lista(oc, "OCGs").iter().filter_map(|g| g.as_reference().ok()).collect();
    let mut configs: Vec<&Dictionary> = pdf.dicionario(oc, "D").into_iter().collect();
    o.se(configs.is_empty(), "6.9-1");
    let outras = lista(oc, "Configs");
    configs.extend(outras.iter().filter_map(|d| pdf.seguir(d)?.as_dict().ok()));
    let mut nomes = HashSet::new();
    for d in configs {
        let nome = match pdf.campo(d, "Name") {
            Some(Object::String(n, _)) => texto(n),
            _ => String::new(),
        };
        o.se(nome.is_empty(), "6.9-1");
        o.se(!nome.is_empty() && !nomes.insert(nome), "6.9-2");
        o.se(d.has(b"AS"), "6.9-4");
        if d.has(b"Order") {
            let mut na_ordem = HashSet::new();
            let mut por_ver = lista(d, "Order");
            while let Some(i) = por_ver.pop() {
                match i {
                    Object::Array(v) => por_ver.extend(v),
                    Object::Reference(id) => {
                        if let Some(Object::Array(v)) = pdf.seguir(&i).filter(|_| na_ordem.insert(id)) {
                            por_ver.extend(v.iter().cloned());
                        }
                    }
                    _ => {}
                }
            }
            o.se(!todas.is_subset(&na_ordem), "6.9-3");
        }
    }
}
