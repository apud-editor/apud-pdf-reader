//! O arquivo final sem sobras: letras e imagens iguais viram uma só, e o que ninguém usa não vai.

use super::copia::Objetos;
use lopdf::{Dictionary, Object, ObjectId};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

type Resumo = [u8; 32];

/// Dois objetos são iguais quando dizem a mesma coisa e apontam para coisas iguais. Por isso se começa pelos que não
/// apontam para nada (o arquivo da letra) e se vai subindo (a letra, a lista de letras).
pub fn juntar_iguais(novos: &mut Objetos) {
    let mut vale: HashMap<ObjectId, ObjectId> = HashMap::new();
    let mut primeiros: HashMap<Resumo, ObjectId> = HashMap::new();
    let mut vistos: HashSet<ObjectId> = HashSet::new();
    let mut ids: Vec<ObjectId> = novos.repetiveis.iter().copied().collect();
    ids.sort_unstable();
    for id in ids {
        // Um caminho por vez, com os de baixo antes. O que forma um círculo fica como está.
        let mut pilha = vec![(id, false)];
        while let Some((id, desceu)) = pilha.pop() {
            let Some(objeto) = novos.todos.get(&id) else { continue };
            if desceu {
                let mut conta = Sha256::new();
                somar(&mut conta, objeto, &vale);
                let primeiro = *primeiros.entry(conta.finalize().into()).or_insert(id);
                vale.insert(id, primeiro);
            } else if vistos.insert(id) {
                pilha.push((id, true));
                referencias(objeto, &mut |r| {
                    if novos.repetiveis.contains(&r) && !vistos.contains(&r) {
                        pilha.push((r, false));
                    }
                });
            }
        }
    }
    vale.retain(|de, para| de != para);
    if vale.is_empty() {
        return;
    }
    novos.todos.retain(|id, _| !vale.contains_key(id));
    for objeto in novos.todos.values_mut() {
        trocar(objeto, &vale);
    }
}

/// Tira o que não se alcança a partir do catálogo.
pub fn varrer(novos: &mut Objetos, raizes: &[ObjectId]) {
    let mut usados: HashSet<ObjectId> = HashSet::new();
    let mut por_ver = raizes.to_vec();
    while let Some(id) = por_ver.pop() {
        if let Some(objeto) = novos.todos.get(&id).filter(|_| usados.insert(id)) {
            referencias(objeto, &mut |r| por_ver.push(r));
        }
    }
    novos.todos.retain(|id, _| usados.contains(id));
}

/// Números seguidos, do 1 em diante, sem os buracos do que saiu. Devolve o novo de cada um dos pedidos.
pub fn numerar_de_novo<const N: usize>(novos: &mut Objetos, quais: [ObjectId; N]) -> [ObjectId; N] {
    let velhos = std::mem::take(&mut novos.todos);
    let vale: HashMap<ObjectId, ObjectId> = velhos.keys().zip(1..).map(|(id, n)| (*id, (n, 0))).collect();
    novos.todos = velhos.into_iter().map(|(id, mut o)| {
        trocar(&mut o, &vale);
        (vale[&id], o)
    }).collect();
    quais.map(|id| *vale.get(&id).unwrap_or(&id))
}

fn referencias(o: &Object, achou: &mut impl FnMut(ObjectId)) {
    match o {
        Object::Reference(id) => achou(*id),
        Object::Array(v) => v.iter().for_each(|o| referencias(o, achou)),
        Object::Dictionary(d) => d.iter().for_each(|(_, o)| referencias(o, achou)),
        Object::Stream(s) => s.dict.iter().for_each(|(_, o)| referencias(o, achou)),
        _ => {}
    }
}

fn trocar(o: &mut Object, vale: &HashMap<ObjectId, ObjectId>) {
    match o {
        Object::Reference(id) => *id = *vale.get(id).unwrap_or(id),
        Object::Array(v) => v.iter_mut().for_each(|o| trocar(o, vale)),
        Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| trocar(o, vale)),
        Object::Stream(s) => s.dict.iter_mut().for_each(|(_, o)| trocar(o, vale)),
        _ => {}
    }
}

fn somar(conta: &mut Sha256, o: &Object, vale: &HashMap<ObjectId, ObjectId>) {
    let mut bytes = |tipo: u8, b: &[u8]| {
        conta.update([tipo]);
        conta.update((b.len() as u64).to_le_bytes());
        conta.update(b);
    };
    match o {
        Object::Null => bytes(0, &[]),
        Object::Boolean(b) => bytes(1, &[*b as u8]),
        Object::Integer(n) => bytes(2, &n.to_le_bytes()),
        Object::Real(n) => bytes(3, &n.to_le_bytes()),
        Object::Name(n) => bytes(4, n),
        Object::String(s, _) => bytes(5, s),
        Object::Reference(id) => {
            let (n, g) = *vale.get(id).unwrap_or(id);
            bytes(6, &[&n.to_le_bytes()[..], &g.to_le_bytes()].concat());
        }
        Object::Array(v) => {
            bytes(7, &(v.len() as u64).to_le_bytes());
            v.iter().for_each(|o| somar(conta, o, vale));
        }
        Object::Dictionary(d) => somar_dicionario(conta, d, vale),
        Object::Stream(s) => {
            bytes(9, &s.content);
            somar_dicionario(conta, &s.dict, vale);
        }
    }
}

fn somar_dicionario(conta: &mut Sha256, d: &Dictionary, vale: &HashMap<ObjectId, ObjectId>) {
    let mut em_ordem: Vec<_> = d.iter().collect();
    em_ordem.sort_by_key(|(k, _)| *k);
    conta.update([8]);
    conta.update((em_ordem.len() as u64).to_le_bytes());
    for (chave, valor) in em_ordem {
        conta.update((chave.len() as u64).to_le_bytes());
        conta.update(chave);
        somar(conta, valor, vale);
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use lopdf::{dictionary, Stream};

    #[test]
    fn iguais_viram_um_e_o_circulo_fica() {
        let mut n = Objetos::default();
        let letra = |n: &mut Objetos, bytes: &[u8]| {
            let arquivo = n.por_repetivel(Stream::new(dictionary! {}, bytes.to_vec()));
            n.por_repetivel(dictionary! { "Type" => "Font", "Arquivo" => arquivo })
        };
        let (a, b, outra) = (letra(&mut n, b"abc"), letra(&mut n, b"abc"), letra(&mut n, b"abd"));
        let (x, y) = (n.numero(), n.numero());
        n.todos.insert(x, dictionary! { "Outro" => y }.into());
        n.todos.insert(y, dictionary! { "Outro" => x }.into());
        n.repetiveis.extend([x, y]);
        let sobra = n.por(dictionary! {});
        let raiz = n.por(vec![a.into(), b.into(), outra.into(), x.into()]);
        juntar_iguais(&mut n);
        varrer(&mut n, &[raiz]);
        assert_eq!(n.todos[&raiz], vec![a.into(), a.into(), outra.into(), x.into()].into());
        assert!(!n.todos.contains_key(&sobra) && n.todos.contains_key(&y));
        assert_eq!(n.todos.len(), 7);
    }
}
