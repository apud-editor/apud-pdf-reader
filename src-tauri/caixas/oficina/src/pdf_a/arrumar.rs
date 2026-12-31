//! A faxina: sai de cada objeto o que o PDF/A não aceita e ninguém vê, e o que estava escrito de um jeito proibido se
//! escreve de outro. O que a pessoa usaria e não vai entra em [`Ficou`].

use super::conferir::desenhos::{e_intencao, e_mistura, Jpx};
use super::conferir::objetos::{em_utf8, em_utf8_na_letra, sem_acentos, FILTROS};
use super::conferir::resto::e_acao_boa;
use super::conferir::tipos;
use super::{conferir, Ficou};
use crate::cobrir::figuras::{medidas, pelo_pdfium};
use crate::cobrir::limpo::{aberto, abrir_com, inteiro, nome, numeros, resolvido, texto};
use crate::inteiro::{apertar, Inteiro};
use crate::pdfium::Motor;
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};
use std::collections::{HashMap, HashSet};

/// As ações do PDF, também as que não se aceitam.
const ACOES: [&[u8]; 20] = [
    b"GoTo", b"GoToR", b"GoToE", b"GoToDp", b"Launch", b"Thread", b"URI", b"Sound", b"Movie", b"Hide", b"Named", b"SubmitForm", b"ResetForm", b"ImportData", b"SetOCGState",
    b"Rendition", b"Trans", b"GoTo3DView", b"RichMediaExecute", b"JavaScript",
];

pub fn arrumar(motor: &Motor, pdf: &mut Inteiro, ficou: &mut Ficou) {
    ficou.assinatura = pdf.assinado();
    ficou.contas = tem_contas(pdf);
    ficou.links = links_que_param(pdf);
    ficou.papel = camada_muda_no_papel(pdf);
    ficou.comandos = tem_comandos(pdf);
    soltar_letras(pdf);
    let estados = estados(pdf);
    let ids: Vec<ObjectId> = pdf.objetos().keys().copied().collect();
    for id in ids {
        // De um conteúdo, só se copia o que ele diz de si.
        let novo = match &pdf.objetos()[&id] {
            Object::Stream(s) => {
                let mut d = s.dict.clone();
                dicionario(pdf, &mut d, &estados, estados.contains(&id));
                Novo::Fluxo(fluxo(motor, pdf, s, &mut d), d)
            }
            o => {
                let mut o = o.clone();
                valor(pdf, &mut o, &estados, estados.contains(&id));
                Novo::Outro(o)
            }
        };
        match (novo, pdf.objetos_mut().get_mut(&id)) {
            (Novo::Fluxo(conteudo, d), Some(Object::Stream(s))) => {
                s.dict = d;
                if let Some(c) = conteudo {
                    s.content = c;
                }
            }
            (Novo::Outro(o), Some(lugar)) => *lugar = o,
            _ => {}
        }
    }
    catalogo(pdf);
    paginas(pdf);
}

enum Novo {
    Fluxo(Option<Vec<u8>>, Dictionary),
    Outro(Object),
}

/// O formulário que faz contas, confere o que se escreve ou tem botão que faz algo além de ir a um lugar: nada disso
/// cabe num PDF/A.
fn tem_contas(pdf: &Inteiro) -> bool {
    if pdf.catalogo().and_then(|c| pdf.dicionario(c, "AcroForm")).is_some_and(|f| f.has(b"XFA")) {
        return true;
    }
    pdf.objetos().values().filter_map(|o| o.as_dict().ok()).any(|d| {
        let campo = d.has(b"FT") || nome(pdf, d, "Subtype") == b"Widget";
        campo && (d.has(b"AA") || d.has(b"A"))
    })
}

/// O que o PDF mandava fazer sem ninguém pedir: ao abrir, ao virar a página, ao passar por cima.
fn tem_comandos(pdf: &Inteiro) -> bool {
    let cheio = |d: &Dictionary, k: &str| pdf.dicionario(d, k).is_some_and(|a| !a.is_empty());
    let Some(c) = pdf.catalogo() else { return false };
    let ao_abrir = matches!(pdf.campo(c, "OpenAction"), Some(a @ Object::Dictionary(_)) if que_fica(pdf, a).is_none());
    ao_abrir || cheio(c, "AA") || pdf.dicionario(c, "Names").is_some_and(|n| cheio(n, "JavaScript")) || (0..pdf.paginas().len()).filter_map(|i| pdf.pagina(i)).any(|p| {
        let das_anotacoes = || matches!(pdf.campo(p, "Annots"), Some(Object::Array(v)) if v.iter().filter_map(|a| pdf.seguir(a)?.as_dict().ok()).any(|a| nome(pdf, a, "Subtype") != b"Widget" && cheio(a, "AA")));
        cheio(p, "AA") || das_anotacoes()
    })
}

fn links_que_param(pdf: &Inteiro) -> Vec<usize> {
    let para = |d: &Dictionary| d.get(b"A").is_ok_and(|a| que_fica(pdf, a).is_none());
    let da_pagina = |i: usize| {
        let Some(Object::Array(v)) = pdf.pagina(i).and_then(|p| pdf.campo(p, "Annots")) else { return 0 };
        v.iter().filter_map(|a| pdf.seguir(a)?.as_dict().ok()).filter(|d| nome(pdf, d, "Subtype") == b"Link" && para(d)).count()
    };
    let do_sumario = pdf.catalogo().map_or(0, |c| conferir::resto::titulos(pdf, c).into_iter().filter(|d| para(d)).count());
    std::iter::repeat_n(0, do_sumario).chain((0..pdf.paginas().len()).flat_map(|i| std::iter::repeat_n(i + 1, da_pagina(i)))).collect()
}

/// De uma ação e das que vêm depois dela, a primeira que um PDF/A aceita.
fn que_fica(pdf: &Inteiro, a: &Object) -> Option<Object> {
    let mut a = a;
    for _ in 0..20 {
        let d = pdf.seguir(a)?.as_dict().ok()?;
        if e_acao_boa(pdf, d) {
            return Some(d.clone().into());
        }
        a = match d.get(b"Next").ok()? {
            Object::Array(v) => v.first()?,
            o => o,
        };
    }
    None
}

/// Há uma camada que se liga ou desliga na hora de imprimir. Num PDF/A, ela fica como está na tela.
fn camada_muda_no_papel(pdf: &Inteiro) -> bool {
    let lista = |d: &Dictionary, k: &str| match pdf.campo(d, k) {
        Some(Object::Array(v)) => v.clone(),
        _ => Vec::new(),
    };
    let Some(d) = pdf.catalogo().and_then(|c| pdf.dicionario(pdf.dicionario(c, "OCProperties")?, "D")) else { return false };
    let (ligadas, desligadas, desligar) = (lista(d, "ON"), lista(d, "OFF"), nome(pdf, d, "BaseState") == b"OFF");
    lista(d, "AS").iter().filter_map(|e| pdf.seguir(e)?.as_dict().ok()).filter(|e| nome(pdf, e, "Event") == b"Print").flat_map(|e| lista(e, "OCGs")).any(|g| {
        let na_tela = if desligar { ligadas.contains(&g) } else { !desligadas.contains(&g) };
        let no_papel = pdf.seguir(&g).and_then(|g| g.as_dict().ok()).and_then(|g| pdf.dicionario(pdf.dicionario(g, "Usage")?, "Print")).map_or(&b""[..], |p| nome(pdf, p, "PrintState"));
        matches!((na_tela, no_papel), (true, b"OFF") | (false, b"ON"))
    })
}

/// Cada letra num objeto só dela, para se poder trocar.
fn soltar_letras(pdf: &mut Inteiro) {
    fn no_dicionario(d: &mut Dictionary, novas: &mut Vec<(ObjectId, Object)>, livre: &mut u32) {
        for (k, o) in d.iter_mut() {
            if k == b"Font" {
                if let Object::Dictionary(letras) = o {
                    for (_, f) in letras.iter_mut() {
                        if let Object::Dictionary(_) = f {
                            *livre += 1;
                            let id = (*livre, 0);
                            novas.push((id, std::mem::replace(f, id.into())));
                        }
                    }
                    continue;
                }
            }
            em(o, novas, livre);
        }
    }
    fn em(o: &mut Object, novas: &mut Vec<(ObjectId, Object)>, livre: &mut u32) {
        match o {
            Object::Dictionary(d) => no_dicionario(d, novas, livre),
            Object::Stream(s) => no_dicionario(&mut s.dict, novas, livre),
            Object::Array(v) => v.iter_mut().for_each(|o| em(o, novas, livre)),
            _ => {}
        }
    }
    // A lista de letras pode ser um objeto à parte, sem nada que diga o que ela é.
    let listas: HashSet<ObjectId> = dicionarios(pdf).filter_map(|d| d.get(b"Font").ok()?.as_reference().ok()).collect();
    let mut livre = pdf.objetos().keys().map(|id| id.0).max().unwrap_or(0);
    let mut novas = Vec::new();
    for (id, o) in pdf.objetos_mut() {
        match o {
            Object::Dictionary(d) if listas.contains(id) && !d.has_type(b"Font") => {
                for (_, f) in d.iter_mut().filter(|(_, f)| matches!(f, Object::Dictionary(_))) {
                    livre += 1;
                    novas.push(((livre, 0), std::mem::replace(f, Object::Reference((livre, 0)))));
                }
            }
            o => em(o, &mut novas, &mut livre),
        }
    }
    pdf.objetos_mut().extend(novas);
}

/// Todos os dicionários do arquivo, também os de dentro de outros.
fn dicionarios(pdf: &Inteiro) -> impl Iterator<Item = &Dictionary> {
    let mut por_ver: Vec<&Object> = pdf.objetos().values().collect();
    std::iter::from_fn(move || {
        while let Some(o) = por_ver.pop() {
            let d = match o {
                Object::Dictionary(d) => d,
                Object::Stream(s) => &s.dict,
                Object::Array(v) => {
                    por_ver.extend(v);
                    continue;
                }
                _ => continue,
            };
            por_ver.extend(d.iter().map(|(_, o)| o));
            return Some(d);
        }
        None
    })
}

/// Os objetos que são um estado do desenho (transparência, mistura, trama).
fn estados(pdf: &Inteiro) -> HashSet<ObjectId> {
    let mut achados = HashSet::new();
    for d in dicionarios(pdf) {
        let Ok(o) = d.get(b"ExtGState") else { continue };
        // Num padrão é o próprio estado; nos recursos, a lista deles.
        achados.extend(o.as_reference().ok());
        if let Some(Object::Dictionary(lista)) = pdf.seguir(o) {
            achados.extend(lista.iter().filter_map(|(_, o)| o.as_reference().ok()));
        }
    }
    achados
}

fn valor(pdf: &Inteiro, o: &mut Object, estados: &HashSet<ObjectId>, e_estado: bool) {
    match o {
        Object::Array(v) => v.iter_mut().for_each(|o| valor(pdf, o, estados, false)),
        Object::Dictionary(d) => dicionario(pdf, d, estados, e_estado),
        Object::Integer(n) => *n = (*n).clamp(-2_147_483_648, 2_147_483_647),
        Object::Real(n) if !n.is_finite() || (*n != 0.0 && n.abs() < 1.2e-38) => *n = 0.0,
        Object::Real(n) => *n = n.clamp(-3.4e38, 3.4e38),
        _ => {}
    }
}

fn dicionario(pdf: &Inteiro, d: &mut Dictionary, estados: &HashSet<ObjectId>, e_estado: bool) {
    let trocados: Vec<Vec<u8>> = tipos::trocados(pdf, d, e_estado).cloned().collect();
    for k in trocados {
        // Tirado, vale o que o leitor supõe quando não há nada ali.
        if let Some(certo) = d.remove(&k).as_ref().and_then(|o| tipos::inteiro(pdf.seguir(o)?)) {
            d.set(k, certo);
        }
    }
    let tipo = nome(pdf, d, "Subtype").to_vec();
    for k in [&b"Metadata"[..], b"PieceInfo", b"AA", b"CharSet", b"CIDSet", b"AF"] {
        d.remove(k);
    }
    // No sumário, "Next" é o título seguinte.
    let titulo = d.has(b"Title");
    for k in [&b"A"[..], b"PA", b"OpenAction", b"Next"].into_iter().filter(|k| !titulo || *k != b"Next") {
        // Na estrutura do texto, "A" é outra coisa.
        let com_certeza = k != b"A" || !tipo.is_empty() || d.has(b"Title");
        let acao = |o: &Object| matches!(pdf.seguir(o), Some(Object::Stream(_))) || pdf.seguir(o).and_then(|o| o.as_dict().ok()).is_some_and(|a| (com_certeza || ACOES.contains(&nome(pdf, a, "S"))) && !e_acao_boa(pdf, a));
        match d.get(k).ok().map(|o| (acao(o), pdf.seguir(o))) {
            Some((true, _)) => {
                if let Some(boa) = d.remove(k).and_then(|o| que_fica(pdf, &o)) {
                    d.set(k, boa);
                }
            }
            Some((_, Some(Object::Array(v)))) if v.iter().any(acao) => {
                let boas: Vec<Object> = v.iter().filter(|o| !acao(o)).cloned().collect();
                d.set(k, boas);
            }
            _ => {}
        }
    }
    if tipo == b"Widget" {
        d.remove(b"A");
    }
    for k in ["BaseFont", "FontName"] {
        if !em_utf8_na_letra(nome(pdf, d, k)) {
            d.set(k, Object::Name(sem_acentos(nome(pdf, d, k))));
        }
    }
    if nome(pdf, d, "Type") == b"StructElem" && !em_utf8(nome(pdf, d, "S")) {
        d.set("S", Object::Name(sem_acentos(nome(pdf, d, "S"))));
    }
    if let Some(m) = pdf.dicionario(d, "RoleMap").filter(|m| m.iter().any(|(c, v)| [c, v.as_name().unwrap_or_default()].iter().any(|n| !em_utf8(n)))) {
        let certo = |n: &[u8]| if em_utf8(n) { n.to_vec() } else { sem_acentos(n) };
        let novo: Dictionary = m.iter().map(|(c, v)| (certo(c), Object::Name(certo(v.as_name().unwrap_or_default())))).collect();
        d.set("RoleMap", novo);
    }
    match &tipo[..] {
        b"Image" => {
            for k in [&b"Alternates"[..], b"OPI", b"Interpolate"] {
                d.remove(k);
            }
            if !e_intencao(nome(pdf, d, "Intent")) {
                d.remove(b"Intent");
            }
            let e_mascara = |d: &Dictionary| matches!(pdf.campo(d, "ImageMask"), Some(Object::Boolean(true)));
            if e_mascara(d) {
                d.set("BitsPerComponent", 1);
                for k in [&b"Mask"[..], b"SMask", b"ColorSpace"] {
                    d.remove(k);
                }
            }
            // A máscara que tapa ou não tapa é de um jeito, e a que tapa aos poucos, de outro.
            if let Some(Object::Stream(m)) = pdf.campo(d, "Mask").filter(|m| matches!(m, Object::Stream(m) if !e_mascara(&m.dict))) {
                let aos_poucos = nome(pdf, &m.dict, "ColorSpace") == b"DeviceGray" && !d.has(b"SMask");
                if let Some(m) = d.remove(b"Mask").filter(|_| aos_poucos) {
                    d.set("SMask", m);
                }
            }
        }
        b"Form" => [&b"PS"[..], b"Subtype2", b"OPI", b"Ref"].iter().for_each(|k| drop(d.remove(k))),
        // Na lista dos desenhos de uma letra só há desenhos.
        b"Type3" => {
            if let Some(todos) = pdf.dicionario(d, "CharProcs") {
                let bom = |o: &Object| matches!(pdf.seguir(o), Some(Object::Stream(_)));
                if !todos.iter().all(|(_, o)| bom(o)) {
                    d.set("CharProcs", todos.iter().filter(|(_, o)| bom(o)).map(|(k, o)| (k.clone(), o.clone())).collect::<Dictionary>());
                }
            }
        }
        b"CIDFontType2" if !d.has(b"CIDToGIDMap") => d.set("CIDToGIDMap", Object::Name(b"Identity".to_vec())),
        _ => {}
    }
    if e_estado {
        estado(pdf, d);
    }
    for (k, o) in d.iter_mut() {
        // Os estados escritos ali mesmo: o de um padrão, e os da lista dos recursos.
        if let (b"ExtGState", Object::Dictionary(lista)) = (&k[..], &mut *o) {
            let sozinho = lista.iter().any(|(_, o)| !matches!(o, Object::Dictionary(_) | Object::Reference(_)));
            if sozinho {
                dicionario(pdf, lista, estados, true);
            } else {
                lista.iter_mut().for_each(|(_, o)| valor(pdf, o, estados, true));
            }
            continue;
        }
        valor(pdf, o, estados, false);
    }
}

fn estado(pdf: &Inteiro, d: &mut Dictionary) {
    for k in [&b"TR"[..], b"TR2", b"HTP", b"HT"] {
        d.remove(k);
    }
    if !e_intencao(nome(pdf, d, "RI")) {
        d.remove(b"RI");
    }
    let mistura = match pdf.campo(d, "BM") {
        None => None,
        Some(Object::Name(n)) if e_mistura(n) => None,
        // Dos jeitos que ela dá para escolher, o primeiro que existe; e nenhum quer dizer nenhum.
        Some(Object::Array(v)) => Some(v.iter().filter_map(|n| pdf.seguir(n)?.as_name().ok()).find(|n| e_mistura(n)).unwrap_or(b"Normal").to_vec()),
        Some(_) => Some(b"Normal".to_vec()),
    };
    if let Some(m) = mistura {
        d.set("BM", Object::Name(m));
    }
    // A tinta por cima da tinta só existe na gráfica, e com um perfil ela tem de ser do jeito comum.
    if d.has(b"OPM") {
        d.set("OPM", 0);
    }
}

/// O conteúdo novo, quando o jeito de o guardar não serve. `d`: o que ele diz de si, já limpo.
fn fluxo(motor: &Motor, pdf: &Inteiro, s: &Stream, d: &mut Dictionary) -> Option<Vec<u8>> {
    if nome(pdf, d, "Subtype") == b"PS" && nome(pdf, d, "Type") != b"Font" {
        // Um pedaço de programa de impressora, que na tela não desenha nada.
        *d = forma_vazia();
        return Some(Vec::new());
    }
    for k in [&b"FFilter"[..], b"FDecodeParms"] {
        d.remove(k);
    }
    if d.has(b"F") && (d.has(b"Filter") || !matches!(pdf.campo(d, "F"), Some(Object::Name(_) | Object::Array(_)))) {
        d.remove(b"F");
    }
    if nome(pdf, d, "Subtype") == b"Image" {
        if let Some(novo) = foto(motor, pdf, s, d) {
            return Some(novo);
        }
    }
    let (e_letra, e_figura) = (["Length1", "Length2"].iter().any(|k| d.has(k.as_bytes())) || matches!(nome(pdf, d, "Subtype"), b"Type1C" | b"CIDFontType0C" | b"OpenType"), nome(pdf, d, "Subtype") == b"Image");
    if !e_letra && !e_figura && !inteiro(pdf, s) {
        // Cortado ou com um byte trocado: fica o que ainda se lê, que é o que os leitores mostram. A letra assim se refaz.
        ["Filter", "DecodeParms", "F", "DP"].iter().for_each(|k| drop(d.remove(k.as_bytes())));
        return Some(aberto(pdf, s).unwrap_or_default());
    }
    // As letras e os textos delas se leem sempre abertos.
    let filtros = |k: &str| match pdf.campo(d, k) {
        Some(Object::Array(v)) => v.iter().map(|o| resolvido(pdf, o, 0)).collect(),
        Some(o) => vec![resolvido(pdf, o, 0)],
        None => Vec::new(),
    };
    let mut nomes: Vec<Object> = filtros("Filter");
    let mut parametros = filtros("DecodeParms");
    if nomes.is_empty() && d.has(b"F") {
        nomes = filtros("F");
        parametros = filtros("DP");
    }
    let bom = |o: &Object| o.as_name().is_ok_and(|n| FILTROS.contains(&n));
    let conhecido = |o: &Object| o.as_name().is_ok_and(|n| FILTROS.contains(&n) || matches!(n, b"LZWDecode" | b"Crypt" | b"DCT" | b"CCF" | b"AHx" | b"A85" | b"LZW" | b"Fl" | b"RL"));
    if !nomes.iter().all(conhecido) {
        // Guardado de um jeito que ninguém abre: não se vê nada dele.
        ["Filter", "DecodeParms", "F", "DP"].iter().for_each(|k| drop(d.remove(k.as_bytes())));
        if nome(pdf, d, "Subtype") == b"Image" {
            *d = forma_vazia();
        }
        return Some(Vec::new());
    }
    let ultimo_ruim = nomes.iter().rposition(|n| !bom(n))?;
    parametros.resize(nomes.len(), Object::Null);
    // Abrem-se os de fora até o último que não serve. O que sobra continua como estava.
    let mut fora = Dictionary::new();
    fora.set("Filter", nomes[..=ultimo_ruim].iter().map(por_extenso).collect::<Vec<_>>());
    fora.set("DecodeParms", parametros[..=ultimo_ruim].to_vec());
    let dentro = abrir_com(fora, s.content.clone())?;
    let (nomes, parametros) = (nomes.split_off(ultimo_ruim + 1), parametros.split_off(ultimo_ruim + 1));
    ["Filter", "DecodeParms", "F", "DP"].iter().for_each(|k| drop(d.remove(k.as_bytes())));
    if nomes.is_empty() {
        d.set("Filter", Object::Name(b"FlateDecode".to_vec()));
        return Some(apertar(&dentro));
    }
    d.set("Filter", nomes.iter().map(por_extenso).collect::<Vec<_>>());
    if parametros.iter().any(|p| !p.is_null()) {
        d.set("DecodeParms", parametros);
    }
    Some(dentro)
}

fn forma_vazia() -> Dictionary {
    dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 1.into(), 1.into()] }
}

/// O nome inteiro de uma compressão que veio abreviada, como dentro de um desenho.
fn por_extenso(o: &Object) -> Object {
    let n = o.as_name().unwrap_or_default();
    Object::Name(match n {
        b"AHx" => b"ASCIIHexDecode".to_vec(),
        b"A85" => b"ASCII85Decode".to_vec(),
        b"LZW" => b"LZWDecode".to_vec(),
        b"Fl" => b"FlateDecode".to_vec(),
        b"RL" => b"RunLengthDecode".to_vec(),
        b"DCT" => b"DCTDecode".to_vec(),
        b"CCF" => b"CCITTFaxDecode".to_vec(),
        n => n.to_vec(),
    })
}

/// A foto em JPEG 2000 que diz as cores de um jeito que o PDF/A não aceita se guarda de outro, sem perder nada.
fn foto(motor: &Motor, pdf: &Inteiro, s: &Stream, d: &mut Dictionary) -> Option<Vec<u8>> {
    let do_jpx = match pdf.campo(d, "Filter")? {
        Object::Array(v) => v.last().and_then(|f| pdf.seguir(f))?.as_name().ok()?,
        f => f.as_name().ok()?,
    } == b"JPXDecode";
    if !do_jpx || Jpx::conferir(&s.content, d.has(b"ColorSpace")).0.is_empty() {
        return None;
    }
    let (largura, altura) = medidas(pdf, &s.dict)?;
    let nova = pelo_pdfium(motor, pdf, s, largura, altura, &vec![Vec::new(); altura])?;
    for k in ["Filter", "DecodeParms", "ColorSpace", "BitsPerComponent", "Decode", "SMaskInData", "Width", "Height"] {
        match nova.dict.get(k.as_bytes()) {
            Ok(v) => d.set(k, v.clone()),
            Err(_) => drop(d.remove(k.as_bytes())),
        }
    }
    Some(nova.content)
}

fn catalogo(pdf: &mut Inteiro) {
    let raiz = pdf.raiz();
    let Some(mut c) = pdf.catalogo().cloned() else { return };
    for k in ["Requirements", "NeedsRendering", "Perms", "DSS", "Extensions", "OutputIntents", "Version", "Legal", "SpiderInfo"] {
        c.remove(k.as_bytes());
    }
    if let Some(mut n) = pdf.dicionario(&c, "Names").cloned() {
        for k in ["JavaScript", "AlternatePresentations", "Renditions"] {
            n.remove(k.as_bytes());
        }
        c.set("Names", n);
    }
    if let Some(mut f) = pdf.dicionario(&c, "AcroForm").cloned() {
        for k in ["NeedAppearances", "XFA", "SigFlags", "CO"] {
            f.remove(k.as_bytes());
        }
        c.set("AcroForm", f);
    }
    if let Some(mut oc) = pdf.dicionario(&c, "OCProperties").cloned() {
        // As sem nome ganham um, e o que não é camada sai da lista.
        let todas: Vec<Object> = match pdf.campo(&oc, "OCGs") {
            Some(Object::Array(v)) => v.iter().filter(|g| g.as_reference().is_ok() && matches!(pdf.seguir(g), Some(Object::Dictionary(_)))).cloned().collect(),
            _ => Vec::new(),
        };
        for id in todas.iter().filter_map(|g| g.as_reference().ok()) {
            if let Some(Object::Dictionary(g)) = pdf.objetos().get(&id).filter(|g| g.as_dict().is_ok_and(|g| !matches!(pdf.campo(g, "Name"), Some(Object::String(..))))) {
                let mut g = g.clone();
                g.set("Name", lopdf::text_string("Camada"));
                pdf.objetos_mut().insert(id, g.into());
            }
        }
        oc.set("OCGs", todas);
        camadas(pdf, &mut oc);
        c.set("OCProperties", oc);
    }
    pdf.objetos_mut().insert(raiz, c.into());
}

/// As camadas: cada jeito de as mostrar tem nome, todas estão na lista, e nenhuma se liga e desliga sozinha.
fn camadas(pdf: &Inteiro, oc: &mut Dictionary) {
    let lista = |d: &Dictionary, k: &str| match pdf.campo(d, k) {
        Some(Object::Array(v)) => v.clone(),
        _ => Vec::new(),
    };
    let todas = lista(oc, "OCGs");
    let mut usados = HashSet::new();
    let mut arrumar = |d: &Dictionary| {
        let mut d = d.clone();
        d.remove(b"AS");
        let dito = match pdf.campo(&d, "Name") {
            Some(Object::String(n, _)) => texto(n),
            _ => String::new(),
        };
        let base = if dito.is_empty() { "Camadas".to_string() } else { dito.clone() };
        let novo = std::iter::once(base.clone()).chain((2..).map(|n| format!("{base} {n}"))).find(|n| !usados.contains(n)).unwrap_or_default();
        if novo != dito {
            d.set("Name", lopdf::text_string(&novo));
        }
        usados.insert(novo);
        if d.has(b"Order") {
            let ordem = lista(&d, "Order");
            let mut na_ordem = HashSet::new();
            let mut por_ver = ordem.clone();
            while let Some(i) = por_ver.pop().filter(|_| na_ordem.len() < 100_000) {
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
            let faltam = todas.iter().filter(|g| g.as_reference().is_ok_and(|id| !na_ordem.contains(&id))).cloned();
            let nova: Vec<Object> = ordem.into_iter().chain(faltam).collect();
            d.set("Order", nova);
        }
        d
    };
    let principal = arrumar(pdf.dicionario(oc, "D").unwrap_or(&Dictionary::new()));
    let outras: Vec<Object> = lista(oc, "Configs").iter().filter_map(|d| pdf.seguir(d)?.as_dict().ok()).map(|d| arrumar(d).into()).collect();
    oc.set("D", principal);
    match outras.is_empty() {
        true => drop(oc.remove(b"Configs")),
        false => oc.set("Configs", outras),
    }
}

/// A lista de páginas só com as páginas que se veem, cada uma na sua ordem.
fn arvore(pdf: &mut Inteiro) {
    if pdf.catalogo().is_some_and(|c| conferir::arvore(pdf, c)) {
        return;
    }
    pdf.separar_repetidas();
    let folhas: Vec<ObjectId> = pdf.paginas().to_vec();
    // A lista estava quebrada: uma nova, e cada página leva o que recebia da antiga.
    let raiz = pdf.por(dictionary! { "Type" => "Pages", "Count" => folhas.len() as i64, "Kids" => folhas.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>() });
    for id in folhas {
        let Some(Object::Dictionary(d)) = pdf.objetos().get(&id) else { continue };
        let mut novo = d.clone();
        for k in ["MediaBox", "CropBox", "Rotate", "Resources"] {
            if let Some(v) = pdf.herdado(d, k).filter(|_| !d.has(k.as_bytes())) {
                novo.set(k, v.clone());
            }
        }
        novo.set("Type", "Page");
        novo.set("Parent", raiz);
        pdf.objetos_mut().insert(id, novo.into());
    }
    let catalogo = pdf.raiz();
    if let Some(Object::Dictionary(c)) = pdf.objetos_mut().get_mut(&catalogo) {
        c.set("Pages", raiz);
    }
}

fn paginas(pdf: &mut Inteiro) {
    arvore(pdf);
    // Uma lista de recursos que era de todas continua uma só.
    let mut soltos: HashMap<Vec<u8>, ObjectId> = HashMap::new();
    for i in 0..pdf.paginas().len() {
        let id = pdf.paginas()[i];
        let Some(mut p) = pdf.pagina(i).cloned() else { continue };
        for k in ["PresSteps", "Thumb", "SeparationInfo"] {
            p.remove(k.as_bytes());
        }
        for k in ["BleedBox", "TrimBox", "ArtBox"] {
            let boa = matches!(numeros(pdf, p.get(k.as_bytes()).ok())[..], [x1, y1, x2, y2] if [x2 - x1, y2 - y1].iter().all(|l| (3.0..=14400.0).contains(&l.abs())));
            if !boa {
                p.remove(k.as_bytes());
            }
        }
        if pdf.campo(&p, "Resources").is_none() {
            let de = de_cima(pdf, &p);
            let r = match de {
                Some(Object::Reference(id)) => id,
                outro => {
                    let d = outro.unwrap_or(Object::Dictionary(Dictionary::new()));
                    let chave = format!("{d:?}").into_bytes();
                    match soltos.get(&chave) {
                        Some(id) => *id,
                        None => {
                            let id = pdf.por(d);
                            soltos.insert(chave, id);
                            id
                        }
                    }
                }
            };
            p.set("Resources", r);
        }
        pdf.objetos_mut().insert(id, p.into());
    }
}

/// Os recursos que a página herda, como estão escritos lá.
fn de_cima(pdf: &Inteiro, p: &Dictionary) -> Option<Object> {
    let mut d = p;
    for _ in 0..64 {
        d = pdf.dicionario(d, "Parent")?;
        if pdf.campo(d, "Resources").is_some() {
            return d.get(b"Resources").ok().cloned();
        }
    }
    None
}

/// Os textos das letras, abertos: quem as lê não abre todas as compressões.
pub fn abrir_mapas(pdf: &mut Inteiro) {
    let mut ids: HashSet<ObjectId> = HashSet::new();
    for d in pdf.objetos().values().filter_map(|o| o.as_dict().ok()).filter(|d| nome(pdf, d, "Type") == b"Font" || d.has(b"BaseFont")) {
        ids.extend(["ToUnicode", "Encoding"].iter().filter_map(|k| d.get(k.as_bytes()).ok()?.as_reference().ok()));
    }
    for id in ids {
        let Some(Object::Stream(s)) = pdf.objetos().get(&id) else { continue };
        let Some(b) = aberto(pdf, s) else { continue };
        let mut d = s.dict.clone();
        ["Filter", "DecodeParms"].iter().for_each(|k| drop(d.remove(k.as_bytes())));
        pdf.objetos_mut().insert(id, Stream::new(d, b).into());
    }
}
