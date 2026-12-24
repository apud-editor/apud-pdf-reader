//! O que o PDF diz de si por inteiro: os números das páginas ("iii", "A-2"), as camadas, os anexos, a língua, o título.

use super::copia::{Copia, Objetos};
use super::destinos::folhas;
use crate::documento::Documento;
use lopdf::{Dictionary, Object, StringFormat};
use std::collections::BTreeMap;

/// O número escrito de uma página: o jeito (algarismos, romanos, letras), o que vem antes e o número.
#[derive(Debug, Clone, PartialEq)]
pub struct Rotulo {
    jeito: Option<Vec<u8>>,
    antes: Option<Object>,
    numero: i64,
}

impl Rotulo {
    /// O de um PDF que não diz nada: 1, 2, 3…
    fn comum(indice: usize) -> Self {
        Self { jeito: Some(b"D".to_vec()), antes: None, numero: indice as i64 + 1 }
    }

    fn seguinte(&self) -> Self {
        Self { numero: self.numero.saturating_add(1), ..self.clone() }
    }
}

/// `None` quando o PDF não tem rótulos.
pub fn rotulos(de: &Documento) -> Option<Vec<Rotulo>> {
    let trechos: BTreeMap<i64, &Dictionary> = folhas(de, de.catalogo()?.get(b"PageLabels").ok(), "Nums")
        .into_iter()
        .filter_map(|(n, d)| Some((n.as_i64().ok()?, de.dicionario(d)?)))
        .collect();
    if trechos.is_empty() {
        return None;
    }
    let rotulo = |i: usize| {
        let Some((comeco, d)) = trechos.range(..=i as i64).next_back() else { return Rotulo::comum(i) };
        let primeiro = de.campo(d, "St").and_then(|n| n.as_i64().ok()).unwrap_or(1);
        Rotulo {
            jeito: de.campo(d, "S").and_then(|n| n.as_name().ok()).map(Vec::from),
            antes: de.campo(d, "P").filter(|p| matches!(p, Object::String(..))).cloned(),
            numero: primeiro.saturating_add(i as i64 - comeco),
        }
    };
    Some((0..de.paginas().len()).map(rotulo).collect())
}

pub fn rotulo_comum(indice: usize) -> Rotulo {
    Rotulo::comum(indice)
}

/// Junta os seguidos: o PDF guarda só onde cada trecho começa.
pub fn escrever_rotulos(todos: &[Rotulo]) -> Dictionary {
    let mut trechos: Vec<Object> = Vec::new();
    let mut esperado: Option<Rotulo> = None;
    for (i, r) in todos.iter().enumerate() {
        // Sem número escrito, todos do trecho são iguais.
        let continua = esperado.as_ref().is_some_and(|e| e == r || (r.jeito.is_none() && e.jeito.is_none() && e.antes == r.antes));
        if !continua {
            let mut d = Dictionary::new();
            if let Some(jeito) = &r.jeito {
                d.set("S", Object::Name(jeito.clone()));
            }
            if let Some(antes) = &r.antes {
                d.set("P", antes.clone());
            }
            if r.jeito.is_some() && r.numero != 1 {
                d.set("St", r.numero);
            }
            trechos.extend([(i as i64).into(), d.into()]);
        }
        esperado = Some(r.seguinte());
    }
    let mut d = Dictionary::new();
    d.set("Nums", trechos);
    d
}

/// As camadas (o que se mostra e se esconde) de vários PDFs numa lista só. Cada um diz do seu jeito quais começam
/// escondidas; aqui todos dizem do mesmo.
pub fn juntar_camadas(novos: &mut Objetos, mut todas: Vec<Dictionary>) -> Option<Dictionary> {
    if todas.len() < 2 {
        return todas.pop();
    }
    let mut camadas = Vec::new();
    let mut escolhas: BTreeMap<&str, Vec<Object>> = BTreeMap::new();
    for t in &todas {
        let dele = novos.lista(t, "OCGs");
        let Some(Object::Dictionary(d)) = novos.campo(t, "D").cloned() else {
            camadas.extend(dele);
            continue;
        };
        if matches!(novos.campo(&d, "BaseState"), Some(Object::Name(n)) if n == b"OFF") {
            let acesas = novos.lista(&d, "ON");
            escolhas.entry("OFF").or_default().extend(dele.iter().filter(|c| !acesas.contains(c)).cloned());
        }
        for chave in ["Order", "OFF", "RBGroups", "Locked", "AS"] {
            escolhas.entry(chave).or_default().extend(novos.lista(&d, chave));
        }
        camadas.extend(dele);
    }
    let mut d = Dictionary::new();
    for (chave, lista) in escolhas.into_iter().filter(|(_, l)| !l.is_empty()) {
        d.set(chave, lista);
    }
    let mut juntas = Dictionary::new();
    juntas.set("OCGs", camadas);
    juntas.set("D", d);
    Some(juntas)
}

/// Os arquivos anexados ao PDF. Dois com o mesmo nome ficam os dois.
pub fn anexos(c: &mut Copia, em: &mut BTreeMap<Vec<u8>, Object>) {
    let de = c.de;
    let anexados = de.catalogo().and_then(|k| de.campo(k, "Names")).and_then(|n| de.dicionario(n)).and_then(|n| n.get(b"EmbeddedFiles").ok());
    for (nome, arquivo) in folhas(de, anexados, "Names") {
        let Object::String(nome, _) = nome else { continue };
        let livre = |n: &Vec<u8>| !em.contains_key(n);
        let nomes = std::iter::once(nome.clone()).chain((2..).map(|n| [&nome[..], format!(" ({n})").as_bytes()].concat()));
        let Some(nome) = nomes.into_iter().find(livre) else { continue };
        em.insert(nome, c.valor(arquivo));
    }
}

pub fn pares(nomes: BTreeMap<Vec<u8>, Object>) -> Vec<(Object, Object)> {
    nomes.into_iter().map(|(n, o)| (Object::String(n, StringFormat::Literal), o)).collect()
}

/// O que o PDF principal diz do arquivo inteiro e continua valendo para o novo.
pub fn do_principal(c: &mut Copia, catalogo: &mut Dictionary) {
    let de = c.de;
    let Some(dele) = de.catalogo() else { return };
    for chave in ["ViewerPreferences", "PageLayout", "PageMode", "Metadata", "Extensions", "OutputIntents", "AF", "Collection"] {
        if let Ok(o) = dele.get(chave.as_bytes()) {
            let valor = c.valor(o);
            if !valor.is_null() {
                catalogo.set(chave, valor);
            }
        }
    }
    // Ao abrir: uma ação ou um lugar.
    if let Ok(o) = dele.get(b"OpenAction") {
        let novo = match de.seguir(o) {
            Some(Object::Array(_)) => c.destino(o).map(|(d, _)| d),
            Some(_) => c.acao(o),
            None => None,
        };
        if let Some(novo) = novo {
            catalogo.set("OpenAction", novo);
        }
    }
    super::campos::acoes(c, dele, catalogo);
    if c.base_dos_links.is_none() {
        if let Ok(o) = dele.get(b"URI") {
            catalogo.set("URI", c.valor(o));
        }
    }
}

/// O título, quem escreveu e as datas.
pub fn sobre(c: &mut Copia) -> Option<Dictionary> {
    let de = c.de;
    let info = de.dicionario(de.fim().get(b"Info").ok()?)?;
    Some(c.dicionario(info, &[])).filter(|d| !d.is_empty())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::montar::copia::escrito;

    #[test]
    fn os_rotulos_seguidos_viram_um_trecho() {
        let r = |jeito: Option<&[u8]>, antes: Option<&str>, numero| Rotulo { jeito: jeito.map(Vec::from), antes: antes.map(escrito), numero };
        let todos = [r(Some(b"r"), None, 1), r(Some(b"r"), None, 2), r(Some(b"D"), None, 1), r(Some(b"D"), None, 3), r(None, Some("capa"), 1), r(None, Some("capa"), 1), r(Some(b"D"), Some("A-"), 2)];
        let Ok(Object::Array(v)) = escrever_rotulos(&todos).get(b"Nums").cloned() else { panic!() };
        let inicios: Vec<i64> = v.iter().step_by(2).map(|n| n.as_i64().unwrap()).collect();
        assert_eq!(inicios, [0, 2, 3, 4, 6]);
        assert_eq!(v[5].as_dict().unwrap().get(b"St").unwrap().as_i64().unwrap(), 3);
    }
}
