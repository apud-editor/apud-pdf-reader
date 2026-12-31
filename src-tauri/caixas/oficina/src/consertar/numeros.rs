//! Um algarismo trocado, e o campo de uma página aponta para outra coisa: a página fica em branco, ou perde uma letra, e o
//! arquivo continua bem escrito. Aqui se vê se cada campo aponta para o que devia. Se o que ele perdeu está no arquivo, com um
//! número quase igual, e só uma coisa cabe ali, volta para o lugar.

use super::elos;
use super::fora::Fora;
use super::mapa::Mapa;
use super::salvar::{e_letra, FIGURA, LETRA, OUTRA, PEDACO};
use lopdf::{Dictionary, Object};
use std::collections::{BTreeMap, BTreeSet};

/// O que um campo espera achar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Tipo {
    Pagina,
    Conteudo,
    Recursos,
    /// Uma lista de nomes, cada um com a sua letra.
    Letras,
    Letra,
    Composta,
    Descricao,
    Arquivo,
    Nomes,
    Figuras,
    Figura,
    Aparencia,
    /// A lista deles, guardada à parte.
    Comentarios,
    Comentario,
    Jeitos,
    Jeito,
    Marcas,
    /// Uma camada, ou uma marca do texto.
    Marca,
    Camada,
}

use Tipo::*;

struct Ligacao<'m> {
    dono: u32,
    chave: &'m [u8],
    para: u32,
    tipo: Tipo,
}

const DE_RECURSOS: [&[u8]; 9] = [b"Font", b"XObject", b"ExtGState", b"ColorSpace", b"Pattern", b"Shading", b"Properties", b"ProcSet", b"ProcSets"];

/// O que há num campo, pelo nome dele e pela coisa em que ele está.
fn quer(d: &Dictionary, eu: Option<Tipo>, chave: &[u8]) -> Option<Tipo> {
    match (eu, chave) {
        (Some(Letras), _) => Some(Letra),
        (Some(Figuras), _) => Some(Figura),
        (Some(Jeitos), _) => Some(Jeito),
        (Some(Marcas), _) => Some(Marca),
        (Some(Recursos), b"Font") => Some(Letras),
        (Some(Recursos), b"XObject") => Some(Figuras),
        (Some(Recursos), b"ExtGState") => Some(Jeitos),
        (Some(Recursos), b"Properties") => Some(Marcas),
        (Some(Aparencia), _) if !d.has(b"BBox") => Some(Aparencia),
        (_, b"Kids") if tem_tipo(d, b"Pages") => Some(Pagina),
        (_, b"Contents") if tem_tipo(d, b"Page") => Some(Conteudo),
        (_, b"Annots") if tem_tipo(d, b"Page") => Some(if d.get(chave).is_ok_and(|o| o.as_reference().is_ok()) { Comentarios } else { Comentario }),
        (_, b"Resources" | b"DR") => Some(Recursos),
        (_, b"OCGs" | b"OFF" | b"ON") => Some(Camada),
        (_, b"DescendantFonts") => Some(Composta),
        (_, b"FontDescriptor") => Some(Descricao),
        (_, b"FontFile" | b"FontFile2" | b"FontFile3") => Some(Arquivo),
        (_, b"ToUnicode") => Some(Nomes),
        (_, b"SMask") if tem_tipo_de(d, b"Subtype", b"Image") => Some(Figura),
        _ => None,
    }
}

pub fn tem_tipo_de(d: &Dictionary, chave: &[u8], tipo: &[u8]) -> bool {
    d.get(chave).and_then(Object::as_name).is_ok_and(|t| t == tipo)
}

pub fn tem_tipo(d: &Dictionary, tipo: &[u8]) -> bool {
    tem_tipo_de(d, b"Type", tipo)
}

fn ligacoes<'m>(o: &'m Object, dono: u32, eu: Option<Tipo>, chave: &'m [u8], saem: &mut Vec<Ligacao<'m>>) {
    match o {
        Object::Reference((para, _)) => saem.extend(eu.map(|tipo| Ligacao { dono, chave, para: *para, tipo })),
        Object::Array(v) => {
            let eu = eu.map(|t| if t == Comentarios { Comentario } else { t }).filter(|t| matches!(t, Pagina | Conteudo | Composta | Comentario | Camada));
            v.iter().for_each(|o| ligacoes(o, dono, eu, chave, saem));
        }
        Object::Dictionary(d) => d.iter().for_each(|(c, v)| {
            if c != b"AP" {
                ligacoes(v, dono, quer(d, eu, c), c, saem);
            } else if let Object::Dictionary(d) = v {
                d.iter().for_each(|(c, v)| ligacoes(v, dono, Some(Aparencia), c, saem));
            }
        }),
        _ => {}
    }
}

/// A coisa deste número é o que o campo espera.
fn serve(m: &Mapa, n: u32, tipo: Tipo) -> bool {
    let Some(c) = m.coisas.get(&n) else { return false };
    let fluxo = c.dados.is_some();
    if let Object::Array(v) = &c.objeto {
        let tipo = if tipo == Comentarios { Comentario } else { tipo };
        return matches!(tipo, Conteudo | Comentario | Composta | Pagina | Camada) && v.iter().all(|o| o.as_reference().map_or(tipo == Comentario, |(n, _)| m.coisas.get(&n).is_some_and(|c| !matches!(c.objeto, Object::Array(_))) && serve(m, n, tipo)));
    }
    let Ok(d) = c.objeto.as_dict() else { return false };
    let nome = |chave: &[u8]| m.campo(d, chave).and_then(|o| o.as_name().ok());
    let lista = |de: Tipo| !fluxo && !d.has(b"Type") && d.iter().all(|(_, o)| match o {
        Object::Reference((n, _)) => serve(m, *n, de),
        Object::Dictionary(d) => de != Letra || e_letra(d),
        Object::Null => true,
        _ => false,
    });
    let comeco = || m.comeco(n, 4096).unwrap_or_default();
    let de_nomes = |b: &[u8]| memchr::memmem::find(b, b"begincmap").or(memchr::memmem::find(b, b"/CIDInit")).is_some();
    match tipo {
        Pagina => !fluxo && (tem_tipo(d, b"Page") || tem_tipo(d, b"Pages") || d.has(b"Kids") || d.has(b"Contents") || d.has(b"MediaBox")),
        Conteudo => fluxo && ![&b"Subtype"[..], b"Length1", b"N", b"S", b"FunctionType", b"PatternType", b"ShadingType"].iter().any(|c| d.has(c)) && nome(b"Type").is_none_or(|t| !matches!(t, b"ObjStm" | b"XRef" | b"CMap" | b"EmbeddedFile" | b"XObject")) && !de_nomes(&comeco()),
        // Há quem ponha ali só um recado, ou um número seu.
        Recursos => !fluxo && nome(b"Type").is_none_or(|t| t == b"Resources") && (d.iter().any(|(c, _)| DE_RECURSOS.contains(&&c[..])) || !d.has(b"Producer") && !d.has(b"Creator") && d.iter().all(|(_, o)| matches!(o, Object::String(..) | Object::Real(_)))),
        Letras => lista(Letra),
        Figuras => lista(Figura),
        Jeitos => lista(Jeito),
        Marcas => lista(Marca),
        Jeito => !fluxo && (tem_tipo(d, b"ExtGState") || !d.has(b"Type") && !d.has(b"Subtype")),
        Marca => !fluxo && !nome(b"Type").is_some_and(|t| matches!(t, b"Font" | b"FontDescriptor" | b"Page" | b"Pages" | b"Catalog" | b"Annot" | b"StructElem" | b"ExtGState" | b"Outlines" | b"Encoding")),
        Camada => !fluxo && (tem_tipo(d, b"OCG") || tem_tipo(d, b"OCMD")),
        Letra => !fluxo && e_letra(d) && !nome(b"Subtype").is_some_and(|t| t.starts_with(b"CIDFont")),
        Composta => !fluxo && nome(b"Subtype").is_some_and(|t| t.starts_with(b"CIDFont")),
        Descricao => !fluxo && (tem_tipo(d, b"FontDescriptor") || d.has(b"FontName") || d.has(b"Flags")),
        Arquivo => fluxo && !nome(b"Subtype").is_some_and(|t| matches!(t, b"Image" | b"Form")) && (d.has(b"Length1") || d.has(b"Subtype") || {
            let b = comeco();
            [&[0, 1, 0, 0][..], b"OTTO", b"true", b"ttcf", b"%!", &[0x80, 1], &[1, 0]].iter().any(|c| b.starts_with(c))
        }),
        Nomes => fluxo && !nome(b"Subtype").is_some_and(|t| matches!(t, b"Image" | b"Form")) && {
            let b = comeco();
            memchr::memmem::find(&b, b"begin").is_some() || !d.has(b"Length1") && b.iter().take(64).any(|c| !c.is_ascii() || *c == 0)
        },
        Figura => fluxo && nome(b"Subtype").is_some_and(|t| matches!(t, b"Image" | b"Form" | b"PS")),
        Aparencia => if fluxo { !nome(b"Subtype").is_some_and(|t| t != b"Form") && (d.has(b"BBox") || d.has(b"Subtype")) } else { lista(Figura) },
        Comentarios => false,
        Comentario => !fluxo && d.has(b"Subtype") && !e_letra(d),
    }
}

/// Os números que por um algarismo, trocado, a mais ou a menos, seriam este.
pub fn quase(n: u32) -> BTreeSet<u32> {
    let t = n.to_string();
    let mut v = BTreeSet::new();
    let mut por = |t: String| v.extend(t.parse::<u32>().ok().filter(|m| *m != n && *m > 0 && !t.starts_with('0')));
    for i in 0..=t.len() {
        for c in '0'..='9' {
            por(format!("{}{c}{}", &t[..i], &t[i..]));
            if i < t.len() {
                por(format!("{}{c}{}", &t[..i], &t[i + 1..]));
            }
        }
        if i < t.len() {
            por(format!("{}{}", &t[..i], &t[i + 1..]));
        }
    }
    v
}

/// Sem `para`, o campo fica vazio: o que está lá não serve, e há leitores que não abrem a página por causa dele.
fn trocar(o: &mut Object, de: u32, para: Option<u32>, chave: &[u8], aqui: bool) {
    let e_ele = |o: &Object| aqui && o.as_reference().is_ok_and(|r| r.0 == de);
    match o {
        o if e_ele(o) => *o = para.map_or(Object::Null, |n| Object::Reference((n, 0))),
        Object::Array(v) => {
            v.retain(|o| para.is_some() || !e_ele(o));
            v.iter_mut().for_each(|o| trocar(o, de, para, chave, aqui));
        }
        Object::Dictionary(d) => {
            if para.is_none() && d.get(chave).is_ok_and(|o| o.as_reference().is_ok_and(|r| r.0 == de)) {
                d.remove(chave);
            }
            d.iter_mut().for_each(|(c, o)| trocar(o, de, para, chave, c == chave));
        }
        _ => {}
    }
}

fn falta(tipo: Tipo) -> u8 {
    match tipo {
        Conteudo | Aparencia | Marcas | Marca | Camada => PEDACO,
        Letras | Letra | Composta | Descricao | Arquivo | Nomes => LETRA,
        Figuras | Figura => FIGURA,
        Pagina | Recursos | Comentarios | Comentario | Jeitos | Jeito => OUTRA,
    }
}

#[derive(Default)]
pub struct Arrumado {
    /// Onde um campo apontava para outra coisa, e o que falta lá.
    pub faltam: BTreeMap<u32, u8>,
    /// Uma página voltou à lista.
    pub mudou: bool,
    /// O que falta fora das páginas.
    pub fora: Fora,
    /// Voltou, e o lugar dela é o que parece mais certo.
    pub sem_ordem: bool,
    /// Uma página aparece duas vezes, e outra ficou de fora: pode ter sido apagada, ou ter-se perdido.
    pub duvida: bool,
    /// No lugar de uma página está outra, que se tinha apagado.
    pub voltou: bool,
}

/// Quantas vezes se aponta para cada coisa. Um filho que aponta para a mãe não conta.
fn contar(o: &Object, v: &mut BTreeSet<u32>) {
    match o {
        Object::Reference((n, _)) => drop(v.insert(*n)),
        Object::Array(l) => l.iter().for_each(|o| contar(o, v)),
        Object::Dictionary(d) => d.iter().filter(|(c, _)| !matches!(&c[..], b"Parent" | b"P")).for_each(|(_, o)| contar(o, v)),
        _ => {}
    }
}

/// As ligações do documento, e quais delas apontam para cada coisa, em cada papel.
struct Rede<'m> {
    saem: Vec<Ligacao<'m>>,
    quem: BTreeMap<(Tipo, u32), Vec<usize>>,
    /// Tudo aquilo de que alguém fala.
    usados: BTreeSet<u32>,
}

/// De quem, em que campo, de que número para qual, se há um só que cabe.
pub type Troca = (u32, Vec<u8>, u32, Option<u32>);

impl<'m> Rede<'m> {
    fn nova(m: &'m Mapa) -> Self {
        let (mut saem, mut usados) = (Vec::new(), BTreeSet::new());
        for (&n, c) in &m.coisas {
            ligacoes(&c.objeto, n, None, b"", &mut saem);
            contar(&c.objeto, &mut usados);
        }
        m.finais.iter().for_each(|d| d.iter().for_each(|(_, o)| contar(o, &mut usados)));
        // O que uma lista tem só se sabe por quem aponta para ela.
        let mut ja: BTreeSet<(u32, Tipo)> = BTreeSet::new();
        let mut i = 0;
        while i < saem.len() {
            let (para, tipo) = (saem[i].para, saem[i].tipo);
            i += 1;
            let Some(c) = m.coisas.get(&para) else { continue };
            let lista = matches!(tipo, Recursos | Letras | Figuras | Jeitos | Marcas | Aparencia) || matches!(c.objeto, Object::Array(_));
            if lista && ja.insert((para, tipo)) && serve(m, para, tipo) {
                ligacoes(&c.objeto, para, Some(tipo), b"", &mut saem);
            }
        }
        let mut quem: BTreeMap<(Tipo, u32), Vec<usize>> = BTreeMap::new();
        for (i, l) in saem.iter().enumerate() {
            quem.entry((l.tipo, l.para)).or_default().push(i);
        }
        Self { saem, quem, usados }
    }

    /// Os campos que apontam para o que não é o que eles esperam.
    fn erradas(&self, m: &Mapa, feito: &mut Arrumado, trocas: &mut Vec<Troca>) {
        let nome = |n: u32, chave: &[u8]| m.dicionario(n).and_then(|d| m.campo(d, chave)?.as_name().ok());
        // Para onde vai o mesmo nome nas outras páginas.
        let mut chamados: BTreeMap<(Tipo, &[u8]), BTreeSet<u32>> = BTreeMap::new();
        for l in self.saem.iter().filter(|l| matches!(l.tipo, Letra | Figura | Jeito | Marca)) {
            chamados.entry((l.tipo, l.chave)).or_default().insert(l.para);
        }
        for (&(tipo, para), v) in &self.quem {
            // Da lista das páginas cuida quem a lê, e quem vê se cada página diz ser dela.
            if tipo == Pagina {
                continue;
            }
            let certa = serve(m, para, tipo);
            let sumiu = !m.coisas.contains_key(&para);
            // Quem apaga um comentário ou uma camada nem sempre apaga quem aponta para eles.
            if certa && tipo != Descricao || sumiu && (m.existiam.contains(&para) || !m.tem_indice || matches!(tipo, Marcas | Marca | Camada)) {
                continue;
            }
            let mut cabem: Vec<u32> = quase(para).into_iter().filter(|n| serve(m, *n, tipo) && !m.dicionario(*n).is_some_and(Dictionary::is_empty)).collect();
            if cabem.iter().any(|n| !self.usados.contains(n)) {
                cabem.retain(|n| !self.usados.contains(n));
            } else if sumiu && matches!(tipo, Comentarios | Comentario | Aparencia) {
                continue;
            }
            for l in v.iter().map(|i| &self.saem[*i]) {
                // A letra diz o nome dela, e a descrição da letra também.
                let dela = |n: &u32| nome(l.dono, b"BaseFont").is_some_and(|dito| nome(*n, b"FontName") == Some(dito));
                let mesmas: Vec<u32> = if tipo == Descricao { quase(para).into_iter().filter(|n| serve(m, *n, tipo) && dela(n)).collect() } else { Vec::new() };
                if certa && (dela(&para) || mesmas.is_empty()) {
                    continue;
                }
                let nas_outras = || {
                    let mut v = chamados.get(&(tipo, l.chave))?.iter().filter(|n| **n != para);
                    v.next().copied().filter(|n| v.next().is_none() && cabem.contains(n))
                };
                let unico = if let [so] = if mesmas.is_empty() { &cabem[..] } else { &mesmas[..] } { Some(*so) } else { nas_outras() };
                // O que está lá pode ser o certo, com um defeito.
                if !m.coisas.get(&para).is_some_and(|c| c.estrago) && (unico.is_some() || !certa) {
                    trocas.push((l.dono, l.chave.to_vec(), para, unico));
                }
                feito.falta(l.dono, tipo);
            }
        }
    }

    /// Uma coisa de que ninguém fala, e outra do mesmo tipo, de número quase igual, de que se fala duas vezes. Diz as páginas
    /// que estão assim: de quem, a que aparece duas vezes, e a que falta.
    fn dobradas(&self, m: &Mapa, feito: &mut Arrumado) -> Vec<(u32, u32, u32)> {
        let mut paginas = Vec::new();
        for (&n, c) in m.coisas.iter().filter(|(n, _)| !m.apagados.contains(n)) {
            let Ok(d) = c.objeto.as_dict() else { continue };
            let de_lista = match () {
                () if tem_tipo(d, b"Page") => Some(Pagina),
                () if tem_tipo(d, b"OCG") => Some(Camada),
                () if d.has(b"Rect") && serve(m, n, Comentario) => Some(Comentario),
                () => None,
            };
            // De uma página ou de um comentário falam também os links e as respostas.
            if de_lista.map_or_else(|| self.usados.contains(&n), |t| self.quem.contains_key(&(t, n))) {
                continue;
            }
            let da_figura = tem_tipo_de(d, b"Subtype", b"Image");
            let janelinha = tem_tipo_de(d, b"Subtype", b"Popup");
            let tipos: &[Tipo] = de_lista.as_ref().map_or(&[Conteudo, Recursos, Letras, Letra, Composta, Descricao, Arquivo, Nomes, Figuras, Figura], std::slice::from_ref);
            for (outra, &tipo) in quase(n).into_iter().flat_map(|n| tipos.iter().map(move |t| (n, t))) {
                let Some(v) = self.quem.get(&(tipo, outra)).filter(|v| v.len() > 1) else { continue };
                let na_mesma = || {
                    let mut ja = BTreeSet::new();
                    !v.iter().map(|i| &self.saem[*i]).all(|l| ja.insert((l.dono, l.chave)))
                };
                // O desenho de um comentário se guarda de novo a cada mudança, e o de antes fica. A janelinha dele nem sempre está na lista.
                if !serve(m, n, tipo) || tipo == Figura && !da_figura || (tipo == Camada || janelinha) && !na_mesma() {
                    continue;
                }
                if tipo == Pagina {
                    paginas.push((self.saem[v[0]].dono, outra, n));
                } else {
                    v.iter().for_each(|i| feito.falta(self.saem[*i].dono, tipo));
                }
            }
        }
        paginas
    }

    /// Há programas em que cada letra tem um nome só no documento inteiro. Neles, o nome que uma vez aponta para outra está errado.
    fn nomes(&self, tipo: Tipo, feito: &mut Arrumado, trocas: &mut Vec<Troca>) {
        let mut nomes: BTreeMap<&[u8], BTreeMap<u32, Vec<u32>>> = BTreeMap::new();
        for l in self.saem.iter().filter(|l| l.tipo == tipo) {
            nomes.entry(l.chave).or_default().entry(l.para).or_default().push(l.dono);
        }
        let mut varios = nomes.iter().filter(|(_, v)| v.len() > 1);
        let (Some((nome, v)), None) = (varios.next(), varios.next()) else { return };
        let mut dois = v.iter();
        let (Some(a), Some(b), None) = (dois.next(), dois.next(), dois.next()) else { return };
        let tem_outro_nome = |para: &u32| nomes.iter().any(|(n, v)| n != nome && v.contains_key(para));
        let ((errado, donos), (certo, muitos)) = if tem_outro_nome(a.0) { (a, b) } else { (b, a) };
        // Uma vez de cada, só num documento em que outro nome já se viu em várias páginas.
        let vezes = nomes.values().filter(|v| v.len() == 1).flat_map(BTreeMap::values).map(Vec::len).max().unwrap_or(0);
        // Dois nomes da mesma lista apontam para a mesma letra, e noutra página cada um tem a sua.
        let na_mesma = self.saem.iter().any(|l| l.tipo == tipo && l.para == *errado && l.chave != *nome && donos[..] == [l.dono]);
        let sabido = na_mesma || vezes > if muitos.len() > 1 { 1 } else { 3 };
        if let ([dono], true) = (&donos[..], sabido && tem_outro_nome(errado) && !tem_outro_nome(certo) && quase(*errado).contains(certo)) {
            trocas.push((*dono, nome.to_vec(), *errado, Some(*certo)));
            feito.falta(*dono, tipo);
        }
    }
}

impl Arrumado {
    fn falta(&mut self, dono: u32, tipo: Tipo) {
        *self.faltam.entry(dono).or_default() |= falta(tipo);
        self.fora.camadas |= tipo == Camada;
    }

    /// O que falta numa lista de páginas falta em cada uma delas que o herda.
    fn herdar(&mut self, m: &Mapa) {
        let mae = |n: &u32| m.dicionario(*n)?.get(b"Parent").ok()?.as_reference().ok().map(|r| r.0);
        for (&n, _) in m.coisas.iter().filter(|(_, c)| c.objeto.as_dict().is_ok_and(|d| tem_tipo(d, b"Page") && !d.has(b"Resources"))) {
            let falta = std::iter::successors(mae(&n), mae).take(64).filter_map(|n| self.faltam.get(&n)).fold(0, |a, b| a | b);
            if falta > 0 {
                *self.faltam.entry(n).or_default() |= falta;
            }
        }
    }
}

/// Põe no lugar o que se sabe qual é.
pub fn arrumar(m: &mut Mapa) -> Arrumado {
    let (mut feito, mut trocas) = (Arrumado::default(), Vec::new());
    let rede = Rede::nova(m);
    rede.erradas(m, &mut feito, &mut trocas);
    let paginas = rede.dobradas(m, &mut feito);
    rede.nomes(Letra, &mut feito, &mut trocas);
    rede.nomes(Jeito, &mut feito, &mut trocas);
    let orfas = m.coisas.iter().filter(|(n, c)| c.objeto.as_dict().is_ok_and(|d| tem_tipo(d, b"Page")) && !rede.quem.contains_key(&(Pagina, **n))).count();
    elos::ver(m, &mut feito, &mut trocas, orfas);
    feito.herdar(m);
    for (dono, chave, de, para) in trocas {
        trocar(&mut m.coisas.get_mut(&dono).expect("ele aponta").objeto, de, para, &chave, chave.is_empty());
    }
    if let ([(dono, de, para)], 1) = (&paginas[..], orfas) {
        feito.duvida = !voltar(m, *dono, *de, *para);
        feito.sem_ordem |= !feito.duvida;
    }
    feito.duvida |= paginas.len() > 1 || !paginas.is_empty() && orfas > 1;
    feito.mudou |= feito.duvida || feito.sem_ordem || feito.voltou;
    feito.fora.resto |= elos::sobre(m);
    feito
}

/// A lista tem duas vezes a mesma página, e falta uma. As páginas costumam estar no arquivo na ordem em que se leem.
fn voltar(m: &mut Mapa, dono: u32, de: u32, para: u32) -> bool {
    let onde = |n: u32| m.coisas.get(&n).map_or(0, |c| c.primeiro);
    let filha = m.dicionario(para).and_then(|d| d.get(b"Parent").ok()?.as_reference().ok()).is_some_and(|r| r.0 == dono);
    let Some(filhos) = m.dicionario(dono).and_then(|d| m.campo(d, b"Kids")?.as_array().ok()).filter(|_| filha) else { return false };
    let numeros: Vec<u32> = filhos.iter().map(|o| o.as_reference().map_or(0, |r| r.0)).collect();
    // Quanto a troca neste lugar tira as páginas da ordem.
    let fora = |i: usize| {
        let com = |n: u32| i32::from(i > 0 && onde(numeros[i - 1]) > onde(n)) + i32::from(numeros.get(i + 1).is_some_and(|depois| onde(n) > onde(*depois)));
        com(para) - com(de)
    };
    let mut lugares: Vec<(i32, usize)> = numeros.iter().enumerate().filter(|(_, n)| **n == de).map(|(i, _)| (fora(i), i)).collect();
    lugares.sort_unstable();
    let [(_, lugar), _, ..] = lugares[..] else { return false };
    let de_fora = m.dicionario(dono).and_then(|d| d.get(b"Kids").ok()?.as_reference().ok()).map(|r| r.0);
    let lista = match de_fora {
        Some(n) => m.coisas.get_mut(&n).map(|c| &mut c.objeto),
        None => m.coisas.get_mut(&dono).and_then(|c| c.objeto.as_dict_mut().ok()?.get_mut(b"Kids").ok()),
    };
    let Some(Object::Array(v)) = lista else { return false };
    v[lugar] = Object::Reference((para, 0));
    true
}
