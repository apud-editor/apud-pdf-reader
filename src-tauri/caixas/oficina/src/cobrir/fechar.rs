//! O fim do trabalho: juntar o que se fez de novo com o que não mudou, num PDF em que cada objeto ganha outro número.

use super::dado::Cobertos;
use super::geometria::{Caixa, Tarja};
use super::limpo::{Link, Titulo};
use super::linhas::Faixa;
use crate::diminuir::em_paralelo;
use crate::inteiro::{apertar, Inteiro};
use lopdf::{text_string, Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap, VecDeque};

/// O que se alcança a partir do começo do documento. `trocas`: os objetos que mudaram e os que não havia.
pub fn juntar(base: &Inteiro, mut trocas: BTreeMap<ObjectId, Object>) -> Inteiro {
    fn renumerar(o: &mut Object, visto: &mut impl FnMut(ObjectId) -> ObjectId) {
        match o {
            Object::Reference(id) => *id = visto(*id),
            Object::Array(v) => v.iter_mut().for_each(|o| renumerar(o, visto)),
            Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| renumerar(o, visto)),
            Object::Stream(s) => s.dict.iter_mut().for_each(|(_, o)| renumerar(o, visto)),
            _ => {}
        }
    }
    let mut numeros: HashMap<ObjectId, ObjectId> = HashMap::new();
    let mut fila: VecDeque<ObjectId> = VecDeque::new();
    let mut visto = |id: ObjectId, fila: &mut VecDeque<ObjectId>| {
        let seguinte = (numeros.len() as u32 + 1, 0);
        *numeros.entry(id).or_insert_with(|| {
            fila.push_back(id);
            seguinte
        })
    };
    let raiz = visto(base.raiz(), &mut fila);
    let paginas: Vec<ObjectId> = base.paginas().iter().map(|id| visto(*id, &mut fila)).collect();
    let mut objetos = BTreeMap::new();
    while let Some(id) = fila.pop_front() {
        let numero = visto(id, &mut fila);
        // Uma referência a um objeto que não há vale o mesmo que nada.
        let mut o = trocas.remove(&id).or_else(|| base.objetos().get(&id).cloned()).unwrap_or(Object::Null);
        renumerar(&mut o, &mut |id| visto(id, &mut fila));
        objetos.insert(numero, o);
    }
    Inteiro::feito(objetos, raiz, paginas, base)
}

/// A página com outro desenho.
pub fn com_outro_desenho(base: &Inteiro, id: ObjectId, desenho: ObjectId, recursos: Dictionary) -> Dictionary {
    let mut p = base.objetos().get(&id).and_then(|o| o.as_dict().ok()).cloned().unwrap_or_default();
    p.set("Contents", desenho);
    p.set("Resources", recursos);
    p
}

/// Os links que a cópia pode ter: nem o que estava em cima de uma tarja, nem o que leva o dado no endereço.
pub fn links(links: &[Link], tarjas: &[Tarja], faixas: &[Faixa], cobertos: &Cobertos) -> Vec<Object> {
    links.iter().filter(|l| !tarjas.iter().any(|t| t.caixa().toca(&l.caixa)) && !l.endereco.as_ref().is_some_and(|e| cobertos.no_endereco(e))).map(|l| {
        let mut d = l.escrito.clone();
        // O quadro de um link tem a medida exata das palavras dele: se elas andaram, ele anda.
        if let Some(f) = faixas.iter().filter(|f| !f.parada()).find(|f| f.caixa().toca(&l.caixa)) {
            const FOLGA: f64 = 0.6;
            let c = if f.tem(&l.caixa.cantos(), FOLGA) {
                Caixa::de(l.caixa.cantos().map(|p| f.levar(p))).unwrap_or(l.caixa)
            } else {
                // Passa por mais de uma linha.
                Caixa { x1: (l.caixa.x1 / 8.0).floor() * 8.0, x2: (l.caixa.x2 / 8.0).ceil() * 8.0, ..l.caixa }
            };
            d.set("Rect", Object::Array([c.x1, c.y1, c.x2, c.y2].map(Object::Real).to_vec()));
            d.remove(b"QuadPoints");
        }
        d.into()
    }).collect()
}

/// O sumário, com "…" no lugar dos dados. Devolve o objeto que o começa.
pub fn sumario(titulos: &[Titulo], cobertos: &Cobertos, mut estrear: impl FnMut() -> ObjectId) -> Option<(ObjectId, Vec<(ObjectId, Object)>)> {
    if titulos.is_empty() {
        return None;
    }
    let raiz = estrear();
    let ids: Vec<ObjectId> = titulos.iter().map(|_| estrear()).collect();
    let mut itens: Vec<Dictionary> = titulos.iter().map(|t| {
        let mut d = t.escrito.clone();
        if t.endereco.as_ref().is_some_and(|e| cobertos.no_endereco(e)) {
            d.remove(b"A");
        }
        d.set("Title", text_string(&cobertos.sem_os_dados(&t.texto)));
        d
    }).collect();
    let mut cabeca = Dictionary::new();
    cabeca.set("Type", Object::Name(b"Outlines".to_vec()));
    // De cada nível aberto: de quem ele é e o último item dele.
    let mut abertos: Vec<(Option<usize>, Option<usize>)> = vec![(None, None)];
    for (i, t) in titulos.iter().enumerate() {
        let nivel = t.nivel.min(abertos.len());
        if nivel == abertos.len() {
            abertos.push((Some(i - 1), None));
        }
        abertos.truncate(nivel + 1);
        let (mae, anterior) = abertos[nivel];
        itens[i].set("Parent", mae.map_or(raiz, |m| ids[m]));
        match anterior {
            Some(a) => {
                itens[a].set("Next", ids[i]);
                itens[i].set("Prev", ids[a]);
            }
            None => mae.map_or(&mut cabeca, |m| &mut itens[m]).set("First", ids[i]),
        }
        mae.map_or(&mut cabeca, |m| &mut itens[m]).set("Last", ids[i]);
        abertos[nivel].1 = Some(i);
    }
    // Quantos aparecem embaixo de cada um; com sinal de menos, quando ele começa fechado.
    let mut a_vista = vec![0i64; titulos.len()];
    let mut na_raiz = 0;
    for i in (0..titulos.len()).rev() {
        let filhos: i64 = (i + 1..titulos.len()).take_while(|&k| titulos[k].nivel > titulos[i].nivel).filter(|&k| titulos[k].nivel == titulos[i].nivel + 1).map(|k| 1 + a_vista[k].max(0)).sum();
        if filhos > 0 {
            a_vista[i] = if titulos[i].aberto { filhos } else { -filhos };
            itens[i].set("Count", a_vista[i]);
        }
        if titulos[i].nivel == 0 {
            na_raiz += 1 + a_vista[i].max(0);
        }
    }
    cabeca.set("Count", na_raiz);
    let objetos = std::iter::once((raiz, cabeca.into())).chain(ids.into_iter().zip(itens.into_iter().map(Object::Dictionary))).collect();
    Some((raiz, objetos))
}

pub fn rotulos(rotulos: &[(i64, Dictionary, String)], cobertos: &Cobertos) -> Option<Dictionary> {
    if rotulos.is_empty() {
        return None;
    }
    let pares = rotulos.iter().flat_map(|(n, estilo, comeco)| {
        let mut d = estilo.clone();
        let comeco = cobertos.sem_os_dados(comeco);
        if !comeco.is_empty() {
            d.set("P", text_string(&comeco));
        }
        [Object::Integer(*n), d.into()]
    });
    let mut d = Dictionary::new();
    d.set("Nums", Object::Array(pares.collect()));
    Some(d)
}

/// Aperta tudo o que ainda está aberto, menos a ficha: há quem a procure sem entender de PDF.
pub fn apertar_tudo(pdf: &mut Inteiro) {
    let abertos: Vec<(&ObjectId, &Stream)> = pdf.objetos().iter().filter_map(|(id, o)| Some((id, o.as_stream().ok()?))).filter(|(_, s)| !s.dict.has(b"Filter") && !s.dict.has_type(b"Metadata")).collect();
    let novos = em_paralelo(&abertos, |(id, s)| {
        let mut d = s.dict.clone();
        d.set("Filter", Object::Name(b"FlateDecode".to_vec()));
        Some((**id, Stream::new(d, apertar(&s.content))))
    });
    for (id, s) in novos.into_iter().flatten() {
        pdf.objetos_mut().insert(id, s.into());
    }
}
