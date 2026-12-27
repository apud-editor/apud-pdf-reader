//! Os campos de formulário. No PDF, os campos formam uma árvore à parte, e cada um aparece numa página por meio de uma
//! anotação. Ficam os que aparecem nas páginas que continuam. O campo assinado é outra coisa: a assinatura vale para o
//! arquivo como ele era; aqui fica só o desenho dela.

use super::copia::{escrito, Copia, Objetos};
use crate::ler::texto_de;
use lopdf::{Dictionary, Object, ObjectId, StringFormat};
use std::collections::{HashMap, HashSet};

const FUNDO: usize = 64;

/// O que se decidiu dos campos de um PDF, antes de copiar as páginas.
#[derive(Default)]
pub struct Plano {
    vivos: Vec<ObjectId>,
    /// Os vivos que não são, eles mesmos, uma anotação numa página: quem os escreve é [`escrever`].
    nos: Vec<ObjectId>,
    raizes: Vec<ObjectId>,
    /// O nome novo de cada campo que mudou de nome.
    nomes_novos: HashMap<ObjectId, String>,
    /// As anotações dos campos assinados, por página: vai só o desenho.
    pub assinados: HashMap<usize, Vec<ObjectId>>,
}

/// Os campos de um PDF, já no novo.
pub struct Formulario {
    raizes: Vec<ObjectId>,
    /// Todos os que dizem com que letra se escreve neles.
    com_letra: Vec<ObjectId>,
    recursos: Dictionary,
    letra: Option<Object>,
    alinhamento: Option<Object>,
    contas: Vec<ObjectId>,
    /// O PDF pede a quem o abre que desenhe os campos de novo, com o que está escrito neles.
    pub refazer_o_desenho: bool,
}

fn mae(c: &Copia, id: ObjectId) -> Option<ObjectId> {
    let mae = c.de.dicionario(c.de.objeto(id)?)?.get(b"Parent").ok()?.as_reference().ok()?;
    c.de.objeto(mae).and_then(|o| c.de.dicionario(o)).map(|_| mae)
}

/// Do campo até a raiz da árvore.
fn linhagem(c: &Copia, id: ObjectId) -> Vec<ObjectId> {
    let mut v = vec![id];
    while let Some(m) = mae(c, v[v.len() - 1]).filter(|m| v.len() < FUNDO && !v.contains(m)) {
        v.push(m);
    }
    v
}

/// `da_pagina`: as anotações de cada página que continua, com a posição dela.
pub fn planejar(c: &mut Copia, da_pagina: &[(usize, Vec<ObjectId>)], usados: &mut HashSet<String>) -> Plano {
    let mut plano = Plano::default();
    let de = c.de;
    let formulario = de.catalogo().and_then(|k| de.campo(k, "AcroForm")).and_then(|f| de.dicionario(f));

    let (mut vivos, mut vistos) = (Vec::new(), HashSet::new());
    let mut nas_paginas = HashSet::new();
    for (indice, anotacoes) in da_pagina {
        for id in anotacoes {
            let Some(d) = de.objeto(*id).and_then(|o| de.dicionario(o)).filter(|d| c.nome(d, "Subtype") == b"Widget") else { continue };
            let linhagem = linhagem(c, *id);
            if assinado(c, d) {
                c.deixar(*id);
                plano.assinados.entry(*indice).or_default().push(*id);
                continue;
            }
            nas_paginas.insert(*id);
            vivos.extend(linhagem.into_iter().filter(|n| vistos.insert(*n)));
        }
    }

    let campos: Vec<ObjectId> = formulario.map(|f| c.lista(f, "Fields")).unwrap_or_default().iter().filter_map(|o| o.as_reference().ok()).collect();
    // Os que não aparecem em página nenhuma só vão quando vai o PDF inteiro.
    let (mut por_ver, mut na_arvore) = (campos.clone(), HashSet::new());
    while let Some(id) = por_ver.pop() {
        let Some(d) = de.objeto(id).and_then(|o| de.dicionario(o)) else { continue };
        if !na_arvore.insert(id) {
            continue;
        }
        por_ver.extend(c.lista(d, "Kids").iter().filter_map(|o| o.as_reference().ok()));
        let solto = !vistos.contains(&id) && !c.ja_decidido(id);
        if solto && c.inteira && !d.has(b"Kids") && !assinado(c, d) {
            vivos.extend(linhagem(c, id).into_iter().filter(|n| vistos.insert(*n)));
        }
    }
    for id in &na_arvore {
        if !vistos.contains(id) {
            c.deixar(*id);
        }
    }

    for id in &vivos {
        if !nas_paginas.contains(id) {
            c.reservar(*id);
            plano.nos.push(*id);
        }
    }
    let e_raiz = |id: &ObjectId| mae(c, *id).is_none_or(|m| !vistos.contains(&m));
    let ordem: HashMap<ObjectId, usize> = campos.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    plano.raizes = vivos.iter().copied().filter(e_raiz).collect();
    plano.raizes.sort_by_key(|id| ordem.get(id).copied().unwrap_or(usize::MAX));

    plano.vivos = vivos;

    trocar_nomes(c, &mut plano, &vistos, usados);
    plano
}

/// Dois campos com o mesmo nome são o mesmo campo: preencher um preenche o outro. O que já tem dono ganha outro nome.
fn trocar_nomes(c: &mut Copia, plano: &mut Plano, vivos: &HashSet<ObjectId>, usados: &mut HashSet<String>) {
    let de = c.de;
    let (mut nomes, mut por_ver, mut vistos): (Vec<(ObjectId, String)>, Vec<ObjectId>, HashSet<ObjectId>) = (Vec::new(), plano.raizes.iter().rev().copied().collect(), HashSet::new());
    while let Some(id) = por_ver.pop() {
        let Some(d) = de.objeto(id).and_then(|o| de.dicionario(o)).filter(|_| vistos.insert(id)) else { continue };
        match d.get(b"T") {
            Ok(t) => nomes.push((id, texto_de(de, t))),
            // Sem nome, quem dá o nome são os de baixo.
            Err(_) => por_ver.extend(c.lista(d, "Kids").iter().rev().filter_map(|o| o.as_reference().ok()).filter(|k| vivos.contains(k))),
        }
    }
    let daqui: HashSet<String> = nomes.iter().map(|(_, n)| n.clone()).collect();
    for nome in &daqui {
        if usados.contains(nome) {
            let livre = |n: &String| !usados.contains(n) && !daqui.contains(n);
            if let Some(novo) = (2..).map(|n| format!("{nome}_{n}")).find(livre) {
                c.campos_trocados.insert(nome.clone(), novo);
            }
        }
    }
    for (id, nome) in nomes {
        if let Some(novo) = c.campos_trocados.get(&nome) {
            plano.nomes_novos.insert(id, novo.clone());
        }
    }
    usados.extend(daqui.into_iter().map(|n| c.campos_trocados.get(&n).cloned().unwrap_or(n)));
}

/// Um campo de assinatura já assinado. O valor pode estar no campo ou em quem está acima dele.
fn assinado(c: &Copia, d: &Dictionary) -> bool {
    let tipo = c.de.herdado(d, "FT").and_then(|o| o.as_name().ok());
    tipo == Some(b"Sig") && c.de.herdado(d, "V").is_some_and(|v| c.de.dicionario(v).is_some())
}

/// Depois das páginas: os nós da árvore, os nomes e o que vale para o formulário inteiro.
pub fn escrever(c: &mut Copia, plano: Plano) -> Option<Formulario> {
    if plano.raizes.is_empty() {
        return None;
    }
    let de = c.de;
    for id in &plano.nos {
        let Some(d) = de.objeto(*id).and_then(|o| de.dicionario(o)) else { continue };
        let mut novo = c.dicionario(d, &["P", "A", "AA", "Kids", "Parent"]);
        acoes(c, d, &mut novo);
        if let Some(id) = c.novo(*id) {
            c.novos.todos.insert(id, novo.into());
        }
    }
    // As ligações para cima e para baixo, também nos campos que são a própria anotação.
    let raizes: HashSet<ObjectId> = plano.raizes.iter().copied().collect();
    let mut filhos: HashMap<ObjectId, Vec<ObjectId>> = HashMap::new();
    for id in &plano.vivos {
        if let Some(m) = mae(c, *id).filter(|_| !raizes.contains(id)) {
            filhos.entry(m).or_default().push(*id);
        }
    }
    let mut com_letra = Vec::new();
    for id in &plano.vivos {
        let (Some(novo), Some(d)) = (c.novo(*id), de.objeto(*id).and_then(|o| de.dicionario(o))) else { continue };
        let mut dele = filhos.remove(id).unwrap_or_default();
        let ordem: HashMap<ObjectId, usize> = c.lista(d, "Kids").iter().enumerate().filter_map(|(i, o)| Some((o.as_reference().ok()?, i))).collect();
        dele.sort_by_key(|k| ordem.get(k).copied().unwrap_or(usize::MAX));
        let dele: Vec<Object> = dele.iter().filter_map(|k| c.novo(*k)).map(Object::Reference).collect();
        let acima = if raizes.contains(id) { None } else { mae(c, *id).and_then(|m| c.novo(m)) };
        let Some(novo_d) = c.novos.dicionario(novo) else { continue };
        if !dele.is_empty() {
            novo_d.set("Kids", dele);
        }
        if let Some(m) = acima {
            novo_d.set("Parent", m);
        }
        if let Some(nome) = plano.nomes_novos.get(id) {
            novo_d.set("T", escrito(nome));
        }
        if novo_d.has(b"DA") {
            com_letra.push(novo);
        }
    }

    let formulario = de.catalogo().and_then(|k| de.campo(k, "AcroForm")).and_then(|f| de.dicionario(f));
    let mut campo = |chave: &str| formulario.and_then(|f| de.campo(f, chave)).map(|o| c.valor(o));
    let (recursos, letra, alinhamento) = (campo("DR"), campo("DA"), campo("Q"));
    let contas = match (c.campos_trocados.is_empty(), formulario) {
        (true, Some(f)) => c.lista(f, "CO").iter().filter_map(|o| c.novo(o.as_reference().ok()?)).collect(),
        _ => Vec::new(),
    };
    Some(Formulario {
        raizes: plano.raizes.iter().filter_map(|id| c.novo(*id)).collect(),
        com_letra,
        recursos: match recursos {
            Some(Object::Dictionary(d)) => d,
            _ => Dictionary::new(),
        },
        letra,
        alinhamento,
        contas,
        refazer_o_desenho: matches!(formulario.and_then(|f| de.campo(f, "NeedAppearances")), Some(Object::Boolean(true))),
    })
}

/// O que acontece ao clicar e ao passar por cima, num campo ou em qualquer anotação.
pub fn acoes(c: &mut Copia, d: &Dictionary, novo: &mut Dictionary) {
    if let Some(a) = d.get(b"A").ok().and_then(|a| c.acao(a)) {
        novo.set("A", a);
    }
    let Some(quando) = c.de.campo(d, "AA").and_then(|o| c.de.dicionario(o)) else { return };
    // As contas de um campo chamam os outros pelo nome. Se os nomes mudaram, elas fariam a conta com os do outro PDF.
    if !c.campos_trocados.is_empty() && (d.has(b"FT") || c.nome(d, "Subtype") == b"Widget") {
        return;
    }
    let mut novas = Dictionary::new();
    for (q, a) in quando.iter() {
        if let Some(a) = c.acao(a) {
            novas.set(q.clone(), a);
        }
    }
    if !novas.is_empty() {
        novo.set("AA", novas);
    }
}

/// O formulário do PDF novo, com os campos de todos.
pub fn juntar(novos: &mut Objetos, mut todos: Vec<Formulario>) -> Option<ObjectId> {
    let primeiro = todos.first_mut()?;
    let mut d = Dictionary::new();
    let mut recursos = std::mem::take(&mut primeiro.recursos);
    for (chave, valor) in [("DA", &primeiro.letra), ("Q", &primeiro.alinhamento)] {
        if let Some(v) = valor {
            d.set(chave, v.clone());
        }
    }
    let varios = todos.len() > 1;
    let (mut campos, mut contas, mut refazer) = (Vec::new(), Vec::new(), false);
    for (i, f) in todos.into_iter().enumerate() {
        // O que cada PDF dizia para todos os seus campos passa a estar escrito em cada um.
        let mut com_letra = f.com_letra;
        if varios {
            for id in &f.raizes {
                let Some(campo) = novos.dicionario(*id) else { continue };
                for (chave, valor) in [("DA", &f.letra), ("Q", &f.alinhamento)] {
                    if let (false, Some(v)) = (campo.has(chave.as_bytes()), valor) {
                        campo.set(chave, v.clone());
                        if chave == "DA" {
                            com_letra.push(*id);
                        }
                    }
                }
            }
        }
        if i > 0 {
            let trocadas = juntar_recursos(novos, &mut recursos, &f.recursos);
            for id in com_letra {
                let Some(campo) = novos.dicionario(id) else { continue };
                if let Ok(Object::String(da, _)) = campo.get(b"DA") {
                    let da = com_outra_letra(da, &trocadas);
                    campo.set("DA", Object::String(da, StringFormat::Literal));
                }
            }
        }
        campos.extend(f.raizes.into_iter().map(Object::Reference));
        contas.extend(f.contas.into_iter().map(Object::Reference));
        refazer |= f.refazer_o_desenho;
    }
    d.set("Fields", campos);
    if !recursos.is_empty() {
        d.set("DR", recursos);
    }
    if !contas.is_empty() {
        d.set("CO", contas);
    }
    if refazer {
        d.set("NeedAppearances", true);
    }
    Some(novos.por(d))
}

/// Põe as letras (e o resto) de um formulário junto das que já estão lá. Devolve as que tiveram de mudar de nome.
fn juntar_recursos(novos: &Objetos, em: &mut Dictionary, outros: &Dictionary) -> HashMap<Vec<u8>, Vec<u8>> {
    let mut trocadas = HashMap::new();
    for (grupo, lista) in outros.iter() {
        let Some(Object::Dictionary(lista)) = novos.seguir(lista) else {
            if !em.has(grupo) {
                em.set(grupo.clone(), lista.clone());
            }
            continue;
        };
        let mut ja = match em.get(grupo).ok().and_then(|o| novos.seguir(o)) {
            Some(Object::Dictionary(d)) => d.clone(),
            _ => Dictionary::new(),
        };
        for (nome, item) in lista.iter() {
            match ja.get(nome) {
                Err(_) => ja.set(nome.clone(), item.clone()),
                Ok(outro) if iguais(novos, outro, item, 0) => {}
                Ok(_) => {
                    let livre = |n: &Vec<u8>| !ja.has(n) && !lista.has(n);
                    let Some(novo) = (2..).map(|n| [&nome[..], format!("_{n}").as_bytes()].concat()).find(livre) else { continue };
                    ja.set(novo.clone(), item.clone());
                    if grupo == b"Font" {
                        trocadas.insert(nome.clone(), novo);
                    }
                }
            }
        }
        em.set(grupo.clone(), ja);
    }
    trocadas
}

/// O mesmo conteúdo, até o fundo.
fn iguais(novos: &Objetos, a: &Object, b: &Object, fundo: usize) -> bool {
    let dicionarios = |a: &Dictionary, b: &Dictionary| a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_ok_and(|w| iguais(novos, v, w, fundo + 1)));
    match (novos.seguir(a), novos.seguir(b)) {
        _ if fundo > 16 => false,
        (Some(Object::Dictionary(a)), Some(Object::Dictionary(b))) => dicionarios(a, b),
        (Some(Object::Array(a)), Some(Object::Array(b))) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| iguais(novos, a, b, fundo + 1)),
        (Some(Object::Stream(a)), Some(Object::Stream(b))) => a.content == b.content && dicionarios(&a.dict, &b.dict),
        (a, b) => a == b,
    }
}

/// "/Helv 12 Tf 0 g" com o nome novo da letra.
fn com_outra_letra(da: &[u8], trocadas: &HashMap<Vec<u8>, Vec<u8>>) -> Vec<u8> {
    let (mut saida, mut i) = (Vec::with_capacity(da.len() + 4), 0);
    while i < da.len() {
        saida.push(da[i]);
        i += 1;
        if da[i - 1] == b'/' {
            let fim = i + da[i..].iter().position(|b| b.is_ascii_whitespace() || matches!(b, b'/' | b'[' | b'(' | b'<')).unwrap_or(da.len() - i);
            let nome = &da[i..fim];
            saida.extend_from_slice(trocadas.get(nome).map_or(nome, |n| n));
            i = fim;
        }
    }
    saida
}

/// Onde e como se desenha uma anotação que vai virar parte da página: o desenho dela e a conta que o põe no quadro.
pub fn desenho_na_pagina(c: &mut Copia, id: ObjectId) -> Option<(ObjectId, String)> {
    let de = c.de;
    let d = de.dicionario(de.objeto(id)?)?;
    let bandeiras = de.campo(d, "F").and_then(|o| o.as_i64().ok()).unwrap_or(0);
    // Escondida, ou fora da tela.
    if bandeiras & (2 | 32) != 0 {
        return None;
    }
    let mut normal = de.campo(d, "AP").and_then(|a| de.dicionario(a))?.get(b"N").ok()?;
    if let Some(Object::Dictionary(estados)) = de.seguir(normal) {
        normal = estados.get(c.nome(d, "AS")).ok()?;
    }
    let Some(Object::Stream(s)) = de.seguir(normal) else { return None };
    let numeros = |o: Option<&Object>, quantos: usize| -> Option<Vec<f64>> {
        let Some(Object::Array(v)) = o else { return None };
        let v: Vec<f64> = v.iter().filter_map(|n| de.seguir(n)?.as_float_f64().ok()).filter(|n| n.is_finite()).collect();
        (v.len() == quantos).then_some(v)
    };
    let (r, b) = (numeros(de.campo(d, "Rect"), 4)?, numeros(de.campo(&s.dict, "BBox"), 4)?);
    let conta = no_quadro(&r, &b, numeros(de.campo(&s.dict, "Matrix"), 6))?;
    let desenho = c.valor(normal).as_reference().ok()?;
    Some((desenho, conta))
}

/// A conta que põe o desenho no quadro da anotação: a caixa dele, depois da matriz dele, tem de cair ali (ISO 32000, 12.5.5).
pub fn no_quadro(r: &[f64], b: &[f64], matriz: Option<Vec<f64>>) -> Option<String> {
    let m = matriz.unwrap_or_else(|| vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
    let cantos = [(b[0], b[1]), (b[2], b[1]), (b[0], b[3]), (b[2], b[3])].map(|(x, y)| (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
    let pontas = |f: fn(&(f64, f64)) -> f64| cantos.iter().map(f).fold((f64::MAX, f64::MIN), |(a, b), n| (a.min(n), b.max(n)));
    let ((x1, x2), (y1, y2)) = (pontas(|p| p.0), pontas(|p| p.1));
    let (rx, ry) = (r[0].min(r[2]), r[1].min(r[3]));
    let escala = |r: f64, d: f64| if d.abs() < 1e-6 { 1.0 } else { r / d };
    let (ex, ey) = (escala((r[2] - r[0]).abs(), x2 - x1), escala((r[3] - r[1]).abs(), y2 - y1));
    (ex != 0.0 && ey != 0.0).then(|| format!("{ex:.5} 0 0 {ey:.5} {:.4} {:.4} cm {{0}} Do", rx - x1 * ex, ry - y1 * ey))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn troca_so_o_nome_da_letra() {
        let trocadas = HashMap::from([(b"Helv".to_vec(), b"Helv_2".to_vec())]);
        assert_eq!(com_outra_letra(b"0 g /Helv 12 Tf", &trocadas), b"0 g /Helv_2 12 Tf");
        assert_eq!(com_outra_letra(b"/HelvBold 0 Tf /Helv", &trocadas), b"/HelvBold 0 Tf /Helv_2");
        assert_eq!(com_outra_letra(b"/", &trocadas), b"/");
    }
}
