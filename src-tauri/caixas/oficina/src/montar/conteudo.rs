//! O desenho de uma página, lido só o bastante para saber o que ele usa e para escrever por cima dele.

use super::copia::{Copia, Objetos};
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{HashMap, HashSet};

/// Um desenho comum tem alguns milhares de bytes. Passou disto, não se olha.
const MAIOR_DESENHO: usize = 256 << 20;

#[derive(Default)]
pub struct Visto {
    /// Todos os nomes escritos no desenho. Pode haver algum a mais (um nome dentro de uma imagem), nunca a menos.
    pub nomes: HashSet<Vec<u8>>,
    /// Quantos estados gráficos ele guardou ("q") e não devolveu ("Q").
    pub abertos: usize,
    /// Onde está cada "Q" que não devolve nada: quem mostra o PDF passa por ele sem fazer nada.
    sobram: Vec<usize>,
    /// Quantos trechos marcados ("BDC" ou "BMC") ele não fechou ("EMC"). Um deles pode ser de uma camada oculta.
    marcados: usize,
    /// Um texto começado ("BT") e não acabado ("ET").
    em_texto: bool,
}

impl Visto {
    /// O que falta escrever para o desenho acabar como começou.
    fn fecho(&self) -> String {
        let texto = if self.em_texto { "ET\n" } else { "" };
        format!("{texto}{}{}", "EMC\n".repeat(self.marcados), "Q\n".repeat(self.abertos))
    }
}

const fn separa(b: u8) -> bool {
    matches!(b, 0 | b'\t' | b'\n' | 12 | b'\r' | b' ')
}

const fn delimita(b: u8) -> bool {
    matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

pub fn olhar(b: &[u8], visto: &mut Visto) {
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' => i += b[i..].iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(b.len() - i),
            b'(' => i = fim_do_texto(b, i),
            b'/' => {
                let fim = fim_da_palavra(b, i + 1);
                visto.nomes.insert(sem_escape(&b[i + 1..fim]));
                i = fim;
            }
            c if separa(c) || delimita(c) => i += 1,
            _ => {
                let fim = fim_da_palavra(b, i);
                match &b[i..fim] {
                    b"q" => visto.abertos += 1,
                    b"Q" if visto.abertos == 0 => visto.sobram.push(i),
                    b"Q" => visto.abertos -= 1,
                    b"BDC" | b"BMC" => visto.marcados += 1,
                    b"EMC" => visto.marcados = visto.marcados.saturating_sub(1),
                    b"BT" => visto.em_texto = true,
                    b"ET" => visto.em_texto = false,
                    // Uma imagem escrita ali mesmo: os bytes dela não são desenho.
                    b"ID" => {
                        i = fim_da_imagem(b, fim);
                        continue;
                    }
                    _ => {}
                }
                i = fim;
            }
        }
    }
}

fn fim_da_palavra(b: &[u8], de: usize) -> usize {
    de + b[de..].iter().position(|c| separa(*c) || delimita(*c)).unwrap_or(b.len() - de)
}

fn fim_do_texto(b: &[u8], de: usize) -> usize {
    let (mut i, mut fundo) = (de, 0usize);
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            b'(' => fundo += 1,
            b')' => fundo -= 1,
            _ => {}
        }
        i += 1;
        if fundo == 0 {
            break;
        }
    }
    i.min(b.len())
}

fn fim_da_imagem(b: &[u8], de: usize) -> usize {
    let acaba = |i: &usize| b[*i..].starts_with(b"EI") && separa(b[i - 1]) && b.get(i + 2).is_none_or(|c| separa(*c));
    (de + 1..b.len()).find(acaba).map_or(b.len(), |i| i + 2)
}

fn sem_escape(nome: &[u8]) -> Vec<u8> {
    let (mut saida, mut i) = (Vec::with_capacity(nome.len()), 0);
    while i < nome.len() {
        let codigo = (nome[i] == b'#').then(|| nome.get(i + 1..i + 3)).flatten();
        match codigo.and_then(|c| std::str::from_utf8(c).ok()).and_then(|c| u8::from_str_radix(c, 16).ok()) {
            Some(c) => {
                saida.push(c);
                i += 3;
            }
            None => {
                saida.push(nome[i]);
                i += 1;
            }
        }
    }
    saida
}

fn decodificar(s: &Stream) -> Option<Vec<u8>> {
    // Os filtros escritos noutro objeto a lopdf não segue, e devolveria os bytes ainda fechados.
    let a_vista = |chave: &[u8]| match s.dict.get(chave) {
        Ok(Object::Reference(_)) => false,
        Ok(Object::Array(v)) => !v.iter().any(|o| matches!(o, Object::Reference(_))),
        _ => true,
    };
    (a_vista(b"Filter") && a_vista(b"DecodeParms")).then(|| s.get_plain_content_with_limit(MAIOR_DESENHO).ok()).flatten()
}

/// `None` quando algum pedaço do desenho não se lê.
fn desenho<'o>(contents: Option<&'o Object>, seguir: impl Fn(&'o Object) -> Option<&'o Object>) -> Option<Vec<u8>> {
    let mut tudo = Vec::new();
    let pedacos: Vec<&Object> = match contents.and_then(&seguir) {
        Some(Object::Array(v)) => v.iter().filter_map(&seguir).collect(),
        Some(o) => vec![o],
        None => return Some(tudo),
    };
    for p in pedacos {
        let Object::Stream(s) = p else { continue };
        tudo.extend(decodificar(s)?);
        tudo.push(b'\n');
    }
    Some(tudo)
}

/// Os recursos da página: as letras, as imagens e o resto que o desenho dela chama pelo nome. Muitos programas dão a
/// todas as páginas a mesma lista; quando alguma página não vai, só vai da lista o que esta usa. Senão a imagem da página
/// apagada continuaria no arquivo.
#[derive(Default)]
pub struct Recursos {
    ja: HashMap<(ObjectId, Vec<Vec<u8>>), ObjectId>,
}

impl Recursos {
    pub fn da_pagina(&mut self, c: &mut Copia, pagina: &Dictionary) -> Object {
        let de = c.de;
        let Some(recursos) = de.herdado(pagina, "Resources").and_then(|o| de.dicionario(o)) else {
            return Object::Dictionary(Dictionary::new());
        };
        let onde = onde_esta(c, pagina);
        let inteiros = |c: &mut Copia| match onde {
            Some(id) => c.referencia(id),
            None => Object::Dictionary(c.dicionario(recursos, &[])),
        };
        if c.inteira {
            return inteiros(c);
        }
        let Some(desenho) = desenho(pagina.get(b"Contents").ok(), |o| de.seguir(o)) else { return inteiros(c) };
        let mut visto = Visto::default();
        olhar(&desenho, &mut visto);
        nomes_de_dentro(c, recursos, &mut visto.nomes);
        let mut nomes: Vec<_> = visto.nomes.iter().cloned().collect();
        nomes.sort();
        if let Some(ja) = onde.and_then(|id| self.ja.get(&(id, nomes.clone()))) {
            return Object::Reference(*ja);
        }
        let so_os_usados = Object::Dictionary(podados(c, recursos, &visto.nomes));
        let id = c.novos.por_repetivel(so_os_usados);
        if let Some(onde) = onde {
            self.ja.insert((onde, nomes), id);
        }
        Object::Reference(id)
    }
}

/// O número do objeto dos recursos, se eles não estão escritos dentro da página.
fn onde_esta(c: &Copia, pagina: &Dictionary) -> Option<ObjectId> {
    let mut d = pagina;
    for _ in 0..64 {
        if c.de.campo(d, "Resources").is_some() {
            return d.get(b"Resources").ok()?.as_reference().ok();
        }
        d = c.de.dicionario(d.get(b"Parent").ok()?)?;
    }
    None
}

/// Um desenho dentro do desenho que não tem a sua lista usa a da página.
fn nomes_de_dentro(c: &Copia, recursos: &Dictionary, nomes: &mut HashSet<Vec<u8>>) {
    let de = c.de;
    let mut vistos: HashSet<ObjectId> = HashSet::new();
    let mut por_ver: Vec<Vec<u8>> = nomes.iter().cloned().collect();
    while let Some(nome) = por_ver.pop() {
        let mut fluxos: Vec<&Object> = Vec::new();
        for grupo in ["XObject", "Pattern", "Font", "ExtGState"] {
            let Some(o) = de.campo(recursos, grupo).and_then(|g| de.dicionario(g)).and_then(|g| g.get(&nome).ok()) else { continue };
            let Some(d) = de.dicionario(o) else { continue };
            match grupo {
                "Font" if !d.has(b"Resources") => {
                    let letras = de.campo(d, "CharProcs").and_then(|p| de.dicionario(p));
                    fluxos.extend(letras.into_iter().flat_map(|p| p.iter().map(|(_, o)| o)));
                }
                "ExtGState" => fluxos.extend(de.campo(d, "SMask").and_then(|m| de.dicionario(m)).and_then(|m| m.get(b"G").ok())),
                _ => fluxos.push(o),
            }
        }
        for o in fluxos {
            if o.as_reference().is_ok_and(|id| !vistos.insert(id)) {
                continue;
            }
            let Some(Object::Stream(s)) = de.seguir(o) else { continue };
            if s.dict.has(b"Resources") || matches!(de.campo(&s.dict, "Subtype"), Some(Object::Name(n)) if n == b"Image") {
                continue;
            }
            let mut visto = Visto::default();
            olhar(&decodificar(s).unwrap_or_default(), &mut visto);
            por_ver.extend(visto.nomes.into_iter().filter(|n| nomes.insert(n.clone())));
        }
    }
}

fn podados(c: &mut Copia, recursos: &Dictionary, nomes: &HashSet<Vec<u8>>) -> Dictionary {
    let de = c.de;
    let mut novos = Dictionary::new();
    for (grupo, lista) in recursos.iter() {
        let Some(Object::Dictionary(itens)) = de.seguir(lista) else {
            let valor = c.valor(lista);
            if !valor.is_null() {
                novos.set(grupo.clone(), valor);
            }
            continue;
        };
        let mut ficam = Dictionary::new();
        for (nome, item) in itens.iter() {
            // As cores de sempre valem sem ninguém as chamar.
            if nomes.contains(nome) || nome.starts_with(b"Default") {
                ficam.set(nome.clone(), c.valor(item));
            }
        }
        if !ficam.is_empty() {
            novos.set(grupo.clone(), ficam);
        }
    }
    novos
}

/// Desenha por cima de uma página do PDF novo. O que já havia vai cercado, para o estado em que ele deixa as coisas não
/// mudar o que vem depois. `recursos`: de cada peça usada, o grupo, o nome e o objeto. O desenho a chama por `{0}`, `{1}`…
pub fn estampar(novos: &mut Objetos, pagina: ObjectId, por_cima: &str, recursos: &[(&str, &str, ObjectId)]) {
    let Some(Object::Dictionary(mut d)) = novos.todos.get(&pagina).cloned() else { return };
    let mut lista = match novos.campo(&d, "Resources") {
        Some(Object::Dictionary(r)) => r.clone(),
        _ => Dictionary::new(),
    };
    let mut por_cima = por_cima.to_string();
    for (i, (grupo, nome, objeto)) in recursos.iter().enumerate() {
        let mut itens = match novos.campo(&lista, grupo) {
            Some(Object::Dictionary(g)) => g.clone(),
            _ => Dictionary::new(),
        };
        let livre = |n: &String| itens.get(n.as_bytes()).is_err();
        let nome = std::iter::once(nome.to_string()).chain((2..).map(|n| format!("{nome}{n}"))).find(livre).unwrap_or_default();
        itens.set(nome.as_bytes(), *objeto);
        lista.set(*grupo, itens);
        por_cima = por_cima.replace(&format!("{{{i}}}"), &format!("/{nome}"));
    }

    let mut visto = Visto::default();
    let mut havia = desenho(d.get(b"Contents").ok(), |o| novos.seguir(o)).unwrap_or_default();
    olhar(&havia, &mut visto);
    if !visto.sobram.is_empty() {
        // Sozinho, um "Q" a mais não faz nada. Cercado, ele abriria a cerca, e o que vem depois dele mudaria de lugar.
        visto.sobram.iter().for_each(|i| havia[*i] = b' ');
        let mut limpo = Stream::new(Dictionary::new(), havia);
        // Se não encolher, vai como está.
        let _ = limpo.compress();
        d.set("Contents", novos.por_repetivel(limpo));
    }
    let mut pedacos = match d.get(b"Contents") {
        Ok(o) => match novos.seguir(o) {
            Some(Object::Array(v)) => v.clone(),
            Some(_) => vec![o.clone()],
            None => Vec::new(),
        },
        Err(_) => Vec::new(),
    };
    let antes = novos.por_repetivel(Stream::new(Dictionary::new(), b"q\n".to_vec()));
    let fecho = visto.fecho();
    let depois = novos.por_repetivel(Stream::new(Dictionary::new(), format!("\n{fecho}Q\nq\n{por_cima}\nQ\n").into_bytes()));
    pedacos.insert(0, antes.into());
    pedacos.push(depois.into());
    d.set("Contents", pedacos);
    let lista = novos.por_repetivel(lista);
    d.set("Resources", lista);
    novos.todos.insert(pagina, d.into());
}

#[cfg(test)]
mod testes {
    use super::*;

    fn visto(b: &[u8]) -> (Vec<String>, usize) {
        let mut v = Visto::default();
        olhar(b, &mut v);
        let mut nomes: Vec<_> = v.nomes.iter().map(|n| String::from_utf8_lossy(n).into_owned()).collect();
        nomes.sort();
        (nomes, v.abertos)
    }

    #[test]
    fn acha_os_nomes_e_o_que_ficou_aberto() {
        let desenho = b"q /F1 12 Tf (um \\) /Nao q (dentro) ) Tj % /Comentario q\n/OC /Camada#20Dois BDC/Im0 Do q Q [/A]TJ <</MCID 1>>BDC";
        assert_eq!(visto(desenho), (vec!["A", "Camada Dois", "F1", "Im0", "MCID", "OC"].into_iter().map(String::from).collect(), 1));
        assert_eq!(visto(b"Q Q q q Q").1, 1);
    }

    #[test]
    fn acha_o_que_sobra_e_o_que_falta_fechar() {
        let ver = |b: &[u8]| {
            let mut v = Visto::default();
            olhar(b, &mut v);
            (v.sobram.clone(), v.fecho())
        };
        assert_eq!(ver(b"Q q Q (Q) Tj Q q"), (vec![0, 13], "Q\n".into()));
        assert_eq!(ver(b"/OC /Oculta BDC q BT /P BMC EMC ET EMC EMC /A BMC /B BMC BT"), (vec![], "ET\nEMC\nEMC\nQ\n".into()));
        assert_eq!(ver(b"q BT ET Q /A <</MCID 0>> BDC EMC"), (vec![], String::new()));
    }

    #[test]
    fn os_bytes_de_uma_imagem_nao_sao_desenho() {
        let desenho = b"q BI /W 2 /CS /Cs1 ID \x00(q EIq q /X\xff EI Q q /F2 1 Tf";
        assert_eq!(visto(desenho), (vec!["CS".into(), "Cs1".into(), "F2".into(), "W".into()], 1));
        // Um texto ou uma imagem sem fim não travam nem derrubam.
        assert_eq!(visto(b"/A (sem fim \\").0, ["A"]);
        assert_eq!(visto(b"/A BI ID").0, ["A"]);
        assert_eq!(visto(b"/").0, [""]);
    }
}
