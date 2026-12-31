//! As anotações e os campos: todos ficam, com um desenho pronto dentro do arquivo. O que toca ou se mexe (som, vídeo,
//! 3D) e o campo já assinado não podem ficar vivos, e o desenho deles passa a ser da página.

use super::Ficou;
use crate::aparencia::{escrito, quatro};
use crate::cobrir::letra::Letra;
use crate::cobrir::limpo::{aberto, nome, numeros, texto};
use crate::inteiro::Inteiro;
use crate::letra;
use crate::montar::campos::no_quadro;
use crate::montar::conteudo::estampar;
use crate::montar::copia::Objetos;
use crate::Quadro;
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write;

const ACEITAS: [&[u8]; 22] = [
    b"Text", b"Link", b"FreeText", b"Line", b"Square", b"Circle", b"Polygon", b"PolyLine", b"Highlight", b"Underline", b"Squiggly", b"StrikeOut", b"Stamp", b"Caret", b"Ink",
    b"Popup", b"FileAttachment", b"Widget", b"PrinterMark", b"TrapNet", b"Watermark", b"Redact",
];

/// As que tocam ou se mexem.
const DE_TOCAR: [&[u8]; 5] = [b"Sound", b"Movie", b"Screen", b"3D", b"RichMedia"];

/// Os carimbos que a norma conhece pelo nome.
const CARIMBOS: [&str; 14] = [
    "Approved", "Experimental", "Not Approved", "As Is", "Expired", "Not For Public Release", "Confidential", "Final", "Sold", "Departmental", "For Comment", "Top Secret", "Draft",
    "For Public Release",
];

/// Os lugares da página em que o desenho mudou de propósito, para a comparação não os olhar.
pub type Mexidos = BTreeMap<usize, Vec<Quadro>>;

pub fn arrumar(pdf: &mut Inteiro, ficou: &mut Ficou, mexidos: &mut Mexidos) {
    let mut letra: Option<ObjectId> = None;
    let mut por_cima: Vec<(ObjectId, String, ObjectId)> = Vec::new();
    // Uma anotação pode estar em mais de uma página.
    let mut feitas: HashSet<ObjectId> = HashSet::new();
    let mut fora: HashSet<ObjectId> = HashSet::new();
    for i in 0..pdf.paginas().len() {
        let da_pagina = pdf.paginas()[i];
        let Some(p) = pdf.pagina(i) else { continue };
        let Some(Object::Array(v)) = pdf.campo(p, "Annots").cloned() else { continue };
        let mut ficam = Vec::new();
        for a in v {
            let Some(d) = pdf.seguir(&a).and_then(|o| o.as_dict().ok()) else { continue };
            let id = a.as_reference().ok();
            if id.is_some_and(|id| !feitas.insert(id)) {
                if !id.is_some_and(|id| fora.contains(&id)) {
                    ficam.push(a);
                }
                continue;
            }
            let botao = e_botao(pdf, d);
            ficou.papel |= so_no_papel(pdf, d);
            match o_que_se_perde(pdf, d) {
                Some(Escondido::Anotacao) => drop(ficou.escondidas.insert(i + 1)),
                Some(Escondido::Campo) => drop(ficou.campos_escondidos.insert(i + 1)),
                None => {}
            }
            match uma(pdf, d) {
                Feita::Fica { mut nova, desenho, calou, mexeu } => {
                    if mexeu {
                        mexidos.entry(i).or_default().extend(quadro(pdf, &nova));
                    }
                    if calou {
                        ficou.midia.insert(i + 1);
                    }
                    if let Some(desenho) = desenho {
                        if let Some(q) = quadro(pdf, &nova).filter(|_| !e_andamento(pdf, &nova)) {
                            mexidos.entry(i).or_default().push(q);
                        }
                        let s = match desenho {
                            Desenho::Pronto(s) => *s,
                            Desenho::Texto(t) => {
                                let id = *letra.get_or_insert_with(|| {
                                    let ids = [(); 5].map(|()| pdf.por(Object::Null));
                                    pdf.objetos_mut().extend(letra::pecas(ids));
                                    ids[0]
                                });
                                escrever(pdf, &nova, &t, id)
                            }
                            Desenho::Carimbo { palavras, cor } => {
                                let q = quadro(pdf, &nova).unwrap_or(UM);
                                carimbo(pdf, &q, palavras, &cor)
                            }
                        };
                        let s = pdf.por(s);
                        com_ap(&mut nova, s.into(), botao);
                    }
                    match id {
                        Some(id) => {
                            pdf.objetos_mut().insert(id, nova.into());
                            ficam.push(a);
                        }
                        None => ficam.push(nova.into()),
                    }
                }
                Feita::NaPagina { conta, desenho, midia } => {
                    if midia {
                        ficou.midia.insert(i + 1);
                    }
                    if let (Some(conta), Some(desenho)) = (conta, desenho) {
                        por_cima.push((da_pagina, conta, desenho));
                    }
                    fora.extend(id);
                }
                Feita::Sai => fora.extend(id),
            }
        }
        // A janela de um comentário que saiu sai com ele.
        ficam.retain(|a| {
            let mae = pdf.seguir(a).and_then(|o| o.as_dict().ok()).filter(|d| nome(pdf, d, "Subtype") == b"Popup").and_then(|d| d.get(b"Parent").ok()?.as_reference().ok());
            !mae.is_some_and(|m| fora.contains(&m))
        });
        if let Some(Object::Dictionary(p)) = pdf.objetos_mut().get_mut(&da_pagina) {
            match ficam.is_empty() {
                true => drop(p.remove(b"Annots")),
                false => p.set("Annots", ficam),
            }
        }
    }
    sem_assinaturas(pdf);
    if !por_cima.is_empty() {
        let mut novos = Objetos::de(std::mem::take(pdf.objetos_mut()));
        for (pagina, conta, desenho) in por_cima {
            estampar(&mut novos, pagina, &conta, &[("XObject", "Fica", desenho)]);
        }
        *pdf.objetos_mut() = novos.todos;
    }
}

enum Desenho {
    Pronto(Box<Stream>),
    Texto(String),
    Carimbo { palavras: &'static str, cor: String },
}

enum Feita {
    /// Continua, e talvez com um desenho que não tinha. `calou`: perdeu o som. `mexeu`: cada leitor a mostrava de um jeito.
    Fica { nova: Dictionary, desenho: Option<Desenho>, calou: bool, mexeu: bool },
    NaPagina { conta: Option<String>, desenho: Option<ObjectId>, midia: bool },
    Sai,
}

fn quadro(pdf: &Inteiro, d: &Dictionary) -> Option<Quadro> {
    let [x1, y1, x2, y2] = numeros(pdf, d.get(b"Rect").ok())[..] else { return None };
    Some(Quadro { x1: x1.min(x2), y1: y1.min(y2), x2: x1.max(x2), y2: y1.max(y2) })
}

/// Não se vê na tela, mas sai na impressão. Num PDF/A não pode haver, e ela sai.
fn so_no_papel(pdf: &Inteiro, d: &Dictionary) -> bool {
    let marcas = pdf.campo(d, "F").and_then(|f| f.as_i64().ok()).unwrap_or(0);
    marcas & (2 | 4 | 32) == 4 | 32 && nome(pdf, d, "Subtype") != b"Popup" && d.has(b"AP")
}

fn escondida(pdf: &Inteiro, d: &Dictionary) -> bool {
    let marcas = pdf.campo(d, "F").and_then(|f| f.as_i64().ok()).unwrap_or(0);
    marcas & (2 | 32) != 0 || marcas & 1 != 0 && !ACEITAS.contains(&nome(pdf, d, "Subtype"))
}

/// O "Aceita" ou "Concluída" que o Acrobat junta a um comentário. Vem escondido: quem mostra é a lista de comentários.
fn e_andamento(pdf: &Inteiro, d: &Dictionary) -> bool {
    d.has(b"StateModel") && nome(pdf, d, "Subtype") == b"Text"
}

enum Escondido {
    Anotacao,
    Campo,
}

/// O que não se via e sai da página com algo que alguém escreveu ou desenhou.
fn o_que_se_perde(pdf: &Inteiro, d: &Dictionary) -> Option<Escondido> {
    if e_andamento(pdf, d) {
        return None;
    }
    let tipo = nome(pdf, d, "Subtype");
    let cheio = |o: Option<&Object>| match o {
        Some(Object::String(t, _)) => !texto(t).trim().is_empty(),
        Some(Object::Name(n)) => !matches!(&n[..], b"" | b"Off"),
        Some(Object::Array(v)) => !v.is_empty(),
        Some(Object::Stream(_)) => true,
        _ => false,
    };
    let escrita = cheio(pdf.campo(d, "Contents")) || tem_formatado(pdf, d);
    if !escondida(pdf, d) {
        // De um tipo que não fica, e sem desenho: o que ela diz não aparece em lugar nenhum. O som vira uma nota.
        return (escrita && !ACEITAS.contains(&tipo) && tipo != b"Sound" && desenho_de(pdf, d).is_none()).then_some(Escondido::Anotacao);
    }
    match tipo {
        b"Popup" => None,
        b"Widget" => cheio(pdf.herdado(d, "V")).then_some(Escondido::Campo),
        _ => {
            let desenhada = || desenho_de(pdf, d).and_then(|id| pdf.objetos().get(&id)?.as_stream().ok()).is_some_and(|s| !s.content.is_empty());
            (escrita || !so_no_papel(pdf, d) && desenhada()).then_some(Escondido::Anotacao)
        }
    }
}

/// O texto com negrito e cores que uns programas escrevem ao lado do simples, e outros no lugar dele.
fn tem_formatado(pdf: &Inteiro, d: &Dictionary) -> bool {
    let escrito = match pdf.campo(d, "RC") {
        Some(Object::String(t, _)) => texto(t),
        Some(Object::Stream(s)) => aberto(pdf, s).map(|b| texto(&b)).unwrap_or_default(),
        _ => return false,
    };
    let mut numa_marca = false;
    escrito.chars().any(|c| {
        numa_marca = c == '<' || numa_marca && c != '>';
        !numa_marca && c != '>' && !c.is_whitespace()
    })
}

fn uma(pdf: &Inteiro, d: &Dictionary) -> Feita {
    let tipo = nome(pdf, d, "Subtype");
    let marcas = pdf.campo(d, "F").and_then(|f| f.as_i64().ok()).unwrap_or(0);
    let campo = tipo == b"Widget";
    let familia = pdf.herdado(d, "FT").and_then(|f| f.as_name().ok()).unwrap_or_default();
    let conhecida = ACEITAS.contains(&tipo);
    if tipo == b"Popup" {
        let mut nova = d.clone();
        // A janelinha de um comentário só abre quando se pede, e o desenho dela é de quem mostra.
        nova.remove(b"F");
        nova.remove(b"AP");
        return Feita::Fica { nova, desenho: None, calou: false, mexeu: false };
    }
    if e_andamento(pdf, d) {
        // Escondido não pode ser: fica com um desenho vazio, que dá no mesmo.
        let mut nova = d.clone();
        nova.set("F", marcas & !(1 | 2 | 32 | 256) | 4);
        nova.remove(b"AP");
        nova.remove(b"AS");
        return Feita::Fica { nova, desenho: Some(Desenho::Pronto(Box::new(com_desenho(&quadro(pdf, d).unwrap_or(UM), String::new())))), calou: false, mexeu: false };
    }
    // O que não se via continua sem se ver. O campo escondido continua a valer, fora da página.
    if escondida(pdf, d) {
        return Feita::Sai;
    }
    let assinado = campo && familia == b"Sig" && pdf.herdado(d, "V").is_some_and(|v| v.as_dict().is_ok());
    let midia = DE_TOCAR.contains(&tipo);
    if tipo == b"Sound" && matches!(pdf.campo(d, "Contents"), Some(Object::String(t, _)) if !t.is_empty()) {
        // O comentário falado que também tem algo escrito continua, só com o escrito.
        let mut nota: Dictionary = d.iter().filter(|(k, _)| *k != b"Sound").map(|(k, o)| (k.clone(), o.clone())).collect();
        nota.set("Subtype", "Text");
        nota.set("F", 4);
        return match (desenho_de(pdf, d), falta(pdf, d, b"Text")) {
            (Some(n), _) => {
                com_ap(&mut nota, n.into(), false);
                Feita::Fica { nova: nota, desenho: None, calou: true, mexeu: false }
            }
            (None, desenho) => Feita::Fica { nova: nota, desenho, calou: true, mexeu: false },
        };
    }
    if assinado || midia || !conhecida {
        let desenho = desenho_de(pdf, d);
        // Um filme, ou um tipo novo: o que ela diz continua num carimbo com o desenho dela.
        if let (false, Some(n)) = (assinado, desenho) {
            let simples = matches!(pdf.campo(d, "Contents"), Some(Object::String(t, _)) if !texto(t).trim().is_empty());
            if simples || tem_formatado(pdf, d) {
                let mut nova: Dictionary = [&b"Rect"[..], b"Contents", b"RC", b"T", b"Subj", b"M", b"CreationDate", b"NM", b"P", b"Popup", b"C", b"CA", b"IRT", b"RT"]
                    .iter().filter_map(|k| Some((k.to_vec(), d.get(k).ok()?.clone()))).collect();
                nova.set("Type", "Annot");
                nova.set("Subtype", "Stamp");
                nova.set("F", 4);
                com_ap(&mut nova, n.into(), false);
                return Feita::Fica { nova, desenho: None, calou: midia, mexeu: false };
            }
        }
        let conta = desenho.and_then(|id| {
            let s = pdf.objetos().get(&id)?.as_stream().ok()?;
            let (r, b) = (numeros(pdf, d.get(b"Rect").ok()), numeros(pdf, s.dict.get(b"BBox").ok()));
            let m = Some(numeros(pdf, s.dict.get(b"Matrix").ok())).filter(|m| m.len() == 6);
            (r.len() == 4 && b.len() == 4).then(|| no_quadro(&r, &b, m))?
        });
        return Feita::NaPagina { conta, desenho, midia };
    }

    let mut nova = d.clone();
    nova.set("F", marcas & !(1 | 2 | 32 | 256) | 4);
    if campo {
        nova.remove(b"A");
    }
    let botao = e_botao(pdf, d);
    let ap = pdf.dicionario(d, "AP");
    let (mut desenho, mut mexeu) = (None, false);
    match ap.and_then(|ap| Some((ap.get(b"N").ok()?, pdf.campo(ap, "N")?))) {
        Some((n, Object::Stream(_))) => {
            // Uma caixa de marcar tem de ter um desenho para cada jeito. Sem isso, há leitor que desenha a sua.
            let de_apertar = pdf.herdado(d, "Ff").and_then(|f| f.as_i64().ok()).unwrap_or(0) & (1 << 16) != 0;
            mexeu = botao && !de_apertar;
            com_ap(&mut nova, n.clone(), botao);
        }
        Some((_, Object::Dictionary(estados))) => {
            let mut bons = estados.iter().filter(|(_, o)| matches!(pdf.seguir(o), Some(Object::Stream(_)))).map(|(k, o)| (k.clone(), o.clone())).peekable();
            let atual = nome(pdf, d, "AS");
            if botao && bons.peek().is_some() {
                nova.set("AP", dictionary! { "N" => bons.collect::<Dictionary>() });
            } else {
                match bons.find(|(k, _)| k == atual) {
                    Some((_, o)) => com_ap(&mut nova, o, botao),
                    None => desenho = Some(Desenho::Pronto(Box::new(com_desenho(&quadro(pdf, d).unwrap_or(UM), String::new())))),
                }
            }
        }
        _ => {
            nova.remove(b"AP");
            desenho = falta(pdf, d, tipo);
        }
    }
    Feita::Fica { nova, desenho, calou: false, mexeu }
}

fn e_botao(pdf: &Inteiro, d: &Dictionary) -> bool {
    nome(pdf, d, "Subtype") == b"Widget" && pdf.herdado(d, "FT").and_then(|f| f.as_name().ok()) == Some(b"Btn")
}

/// Um botão tem um desenho para cada jeito dele; o resto tem um só.
fn com_ap(d: &mut Dictionary, n: Object, botao: bool) {
    if botao {
        d.set("AP", dictionary! { "N" => dictionary! { "Off" => n } });
        d.set("AS", "Off");
    } else {
        d.set("AP", dictionary! { "N" => n });
        d.remove(b"AS");
    }
}

const UM: Quadro = Quadro { x1: 0.0, y1: 0.0, x2: 1.0, y2: 1.0 };

/// O desenho que ela mostra agora.
fn desenho_de(pdf: &Inteiro, d: &Dictionary) -> Option<ObjectId> {
    let ap = pdf.dicionario(d, "AP")?;
    let n = ap.get(b"N").ok()?;
    let n = match pdf.seguir(n)? {
        Object::Dictionary(estados) => estados.get(nome(pdf, d, "AS")).ok()?,
        _ => n,
    };
    matches!(pdf.seguir(n), Some(Object::Stream(_))).then(|| n.as_reference().ok()).flatten()
}

fn com_desenho(q: &Quadro, desenho: String) -> Stream {
    let q = Quadro { x2: q.x2.max(q.x1 + 0.01), y2: q.y2.max(q.y1 + 0.01), ..*q };
    Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "FormType" => 1, "BBox" => quatro(&q), "Resources" => Dictionary::new() }, desenho.into_bytes())
}

/// O desenho de quem não tem nenhum. Os leitores inventavam o seu; agora ele vai pronto. `None`: esta não precisa.
fn falta(pdf: &Inteiro, d: &Dictionary, tipo: &[u8]) -> Option<Desenho> {
    let q = quadro(pdf, d)?;
    let sem_tamanho = q.x1 == q.x2 && q.y1 == q.y2;
    if tipo == b"Link" || sem_tamanho {
        return None;
    }
    let pronto = |s: String| Some(Desenho::Pronto(Box::new(com_desenho(&q, s))));
    let cor = |chave: &str, falta: &str, letra: &str| match numeros(pdf, d.get(chave.as_bytes()).ok())[..] {
        [g] => format!("{g} {}\n", if letra == "S" { "G" } else { "g" }),
        [r, g, b] => format!("{r} {g} {b} {}\n", if letra == "S" { "RG" } else { "rg" }),
        [c, m, y, k] => format!("{c} {m} {y} {k} {}\n", if letra == "S" { "K" } else { "k" }),
        _ => falta.to_string(),
    };
    let grossura = {
        let largura = pdf.dicionario(d, "BS").and_then(|b| pdf.campo(b, "W")).and_then(|w| w.as_float_f64().ok());
        let largura = largura.or_else(|| numeros(pdf, d.get(b"Border").ok()).get(2).copied()).unwrap_or(1.0);
        largura.clamp(0.0, 100.0)
    };
    let traco = format!("{}{grossura} w\n", cor("C", "0 G\n", "S"));
    let fundo = cor("IC", "", "f");
    let linha = |chave: &str, fecha: bool| {
        let v = numeros(pdf, d.get(chave.as_bytes()).ok());
        let mut s = format!("{traco}{fundo}");
        for (i, p) in v.chunks_exact(2).enumerate() {
            let _ = writeln!(s, "{} {} {}", p[0], p[1], if i == 0 { "m" } else { "l" });
        }
        s.push_str(if v.len() < 4 { "n" } else if fecha && !fundo.is_empty() { "b" } else if fecha { "s" } else { "S" });
        if let (false, Some(Object::Array(pontas))) = (fecha, pdf.campo(d, "LE")) {
            let pontos: Vec<(f64, f64)> = v.chunks_exact(2).map(|p| (p[0], p[1])).collect();
            if let [a, b, ..] = pontos[..] {
                let (y, z) = (pontos[pontos.len() - 2], pontos[pontos.len() - 1]);
                for (qual, na, de) in [(pontas.first(), a, b), (pontas.get(1), z, y)] {
                    if let Some(Object::Name(n)) = qual.and_then(|n| pdf.seguir(n)) {
                        s.push_str(&ponta(n, na, de, grossura));
                    }
                }
            }
        }
        s
    };
    match tipo {
        b"FreeText" => {
            let t = match pdf.campo(d, "Contents") {
                Some(Object::String(t, _)) => texto(t),
                _ => String::new(),
            };
            if t.trim().is_empty() || letra::ler(&t).is_none() { pronto(String::new()) } else { Some(Desenho::Texto(t)) }
        }
        b"Line" => pronto(linha("L", false)),
        b"PolyLine" => pronto(linha("Vertices", false)),
        b"Polygon" => pronto(linha("Vertices", true)),
        b"Text" => pronto(bilhete(&q, &cor("C", "1 0.82 0.4 rg\n", "f"))),
        b"FileAttachment" => pronto(clipe(&q)),
        b"Caret" => {
            let (m, x) = ((q.x1 + q.x2) / 2.0, cor("C", "0 g\n", "f"));
            pronto(format!("{x}{} {} m {m} {} l {} {} l f", q.x1, q.y1, q.y2, q.x2, q.y1))
        }
        // Sem desenho, o carimbo só diz qual é, e os leitores escrevem o nome dele.
        b"Stamp" => match CARIMBOS.iter().find(|c| c.as_bytes().iter().filter(|b| **b != b' ').eq(nome(pdf, d, "Name"))) {
            Some(palavras) => Some(Desenho::Carimbo { palavras, cor: cor("C", "0.8 0.1 0.1 rg\n", "f") }),
            None if d.has(b"Name") => pronto(String::new()),
            None => Some(Desenho::Carimbo { palavras: "Draft", cor: cor("C", "0.8 0.1 0.1 rg\n", "f") }),
        },
        _ => pronto(String::new()),
    }
}

/// A ponta de uma seta. As outras pontas são enfeite pequeno, e cada leitor faz a sua.
fn ponta(qual: &[u8], na: (f64, f64), de: (f64, f64), grossura: f64) -> String {
    let (dx, dy) = (de.0 - na.0, de.1 - na.1);
    let ao_todo = dx.hypot(dy);
    if ao_todo == 0.0 || !matches!(qual, b"OpenArrow" | b"ClosedArrow") {
        return String::new();
    }
    let tamanho = (5.0 * grossura.max(1.0)).min(ao_todo);
    let lado = |sinal: f64| {
        let (sen, cos) = (sinal * std::f64::consts::FRAC_PI_6).sin_cos();
        format!("{} {}", na.0 + (dx * cos - dy * sen) / ao_todo * tamanho, na.1 + (dx * sen + dy * cos) / ao_todo * tamanho)
    };
    format!("\n{} m {} {} l {} l {}", lado(1.0), na.0, na.1, lado(-1.0), if qual == b"ClosedArrow" { "s" } else { "S" })
}

/// As palavras do carimbo no meio de uma moldura. A letra entra no arquivo depois, com as outras que faltam.
fn carimbo(pdf: &mut Inteiro, q: &Quadro, palavras: &str, cor: &str) -> Stream {
    let fonte = pdf.por(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" });
    let largo = Letra::ler(pdf, fonte).map_or(1.0, |l| palavras.bytes().map(|b| l.largura(b.into())).sum::<f64>());
    let (l, a) = ((q.x2 - q.x1).max(1.0), (q.y2 - q.y1).max(1.0));
    let borda = 0.04 * l.min(a);
    let tamanho = (0.6 * a).min(0.84 * l / largo);
    let (x, y) = ((l - largo * tamanho) / 2.0, a / 2.0 - 0.34 * tamanho);
    let da_moldura = cor.replace("rg", "RG").replace('g', "G").replace('k', "K");
    let s = format!("{cor}{da_moldura}{borda} w {borda} {borda} {} {} re S\nBT /Helv {tamanho} Tf {x} {y} Td ({palavras}) Tj ET", l - 2.0 * borda, a - 2.0 * borda);
    let mut s = com_desenho(&Quadro { x1: 0.0, y1: 0.0, x2: l, y2: a }, s);
    s.dict.set("Resources", dictionary! { "Font" => dictionary! { "Helv" => fonte } });
    s
}

/// O balãozinho de um comentário, num PDF que não pode deixar o desenho por conta de cada leitor.
pub fn balao(q: &Quadro, [r, g, b]: [f64; 3]) -> Stream {
    com_desenho(q, bilhete(q, &format!("{r} {g} {b} rg\n")))
}

/// O bilhete de um comentário: uma folha com três linhas.
fn bilhete(q: &Quadro, cor: &str) -> String {
    let (l, a) = (q.x2 - q.x1, q.y2 - q.y1);
    let mut s = format!("{cor}0.3 G {} w\n{} {} {} {} re B\n", 0.05 * l.min(a), q.x1 + 0.1 * l, q.y1 + 0.1 * a, 0.8 * l, 0.8 * a);
    for y in [0.68, 0.5, 0.32] {
        let _ = writeln!(s, "{} {} m {} {} l S", q.x1 + 0.25 * l, q.y1 + y * a, q.x1 + 0.75 * l, q.y1 + y * a);
    }
    s
}

/// O clipe de um anexo.
fn clipe(q: &Quadro) -> String {
    let l = (q.x2 - q.x1).min(q.y2 - q.y1);
    let p = |x: f64, y: f64| format!("{} {}", (q.x1 + q.x2) / 2.0 + x * l, (q.y1 + q.y2) / 2.0 + y * l);
    format!(
        "0.3 G {} w 1 J\n{} m {} l {} {} {} c {} l {} {} {} c {} l S",
        0.07 * l, p(0.12, 0.2), p(0.12, -0.2), p(0.12, -0.4), p(-0.2, -0.4), p(-0.2, -0.2), p(-0.2, 0.25), p(-0.2, 0.45), p(0.25, 0.45), p(0.25, 0.25), p(0.25, -0.15),
    )
}

fn escrever(pdf: &Inteiro, d: &Dictionary, t: &str, letra: ObjectId) -> Stream {
    let q = quadro(pdf, d).unwrap_or(UM);
    let giro = pdf.campo(d, "Rotate").and_then(|g| g.as_i64().ok()).unwrap_or(0);
    escrito(&letra::ler(t).unwrap_or_default(), &q, giro.rem_euclid(360), letra).0
}

/// Os campos já assinados viraram desenho, e a assinatura não vale numa cópia: eles saem do formulário.
fn sem_assinaturas(pdf: &mut Inteiro) {
    let assinados: HashSet<ObjectId> = pdf.objetos().iter().filter_map(|(id, o)| {
        let d = o.as_dict().ok()?;
        (nome(pdf, d, "FT") == b"Sig" && pdf.campo(d, "V").is_some()).then_some(*id)
    }).collect();
    if assinados.is_empty() {
        return;
    }
    let sem = |v: &Object, pdf: &Inteiro| -> Option<Vec<Object>> {
        let Some(Object::Array(v)) = pdf.seguir(v) else { return None };
        let ficam: Vec<Object> = v.iter().filter(|o| !o.as_reference().is_ok_and(|id| assinados.contains(&id))).cloned().collect();
        (ficam.len() != v.len()).then_some(ficam)
    };
    let mut trocas: HashMap<ObjectId, Dictionary> = HashMap::new();
    for (id, o) in pdf.objetos() {
        let Ok(d) = o.as_dict() else { continue };
        if let Some(v) = d.get(b"Kids").ok().and_then(|k| sem(k, pdf)) {
            let mut d = d.clone();
            d.set("Kids", v);
            trocas.insert(*id, d);
        }
    }
    let raiz = pdf.raiz();
    if let Some(mut f) = pdf.catalogo().and_then(|c| pdf.dicionario(c, "AcroForm")).cloned() {
        if let Some(v) = f.get(b"Fields").ok().and_then(|k| sem(k, pdf)) {
            f.set("Fields", v);
            let mut c = pdf.catalogo().cloned().unwrap_or_default();
            c.set("AcroForm", f);
            trocas.insert(raiz, c);
        }
    }
    for id in assinados {
        if let Some(Object::Dictionary(d)) = pdf.objetos().get(&id) {
            let mut d = d.clone();
            d.remove(b"V");
            trocas.insert(id, d);
        }
    }
    pdf.objetos_mut().extend(trocas.into_iter().map(|(id, d)| (id, d.into())));
}
