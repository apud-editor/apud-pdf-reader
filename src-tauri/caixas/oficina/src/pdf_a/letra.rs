//! As letras: as que faltam entram, e as que têm defeito se fazem de novo, com os mesmos desenhos e os mesmos códigos.
//! O texto da página não muda um byte: muda só a letra que ele chama.

pub mod contorno;
pub mod do_computador;
pub mod escrever;
pub mod larguras;
pub mod postscript;
pub mod programa;
pub mod reserva;

use super::conferir::desenhos::Uso;
use super::conferir::letras::{filha, larguras_compostas, Numeros};
use crate::cobrir::letra::{nomes_de_simbolos, nomes_dos_sinais, unicode_do_nome, Letra};
use crate::cobrir::limpo::{nome, numeros};
use crate::cobrir::mapa::Mapa;
use crate::inteiro::{apertar, Inteiro};
use contorno::Contorno;
use escrever::{escrever, Chave, Sinal};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream, StringFormat};
use programa::{bytes, Programa, Qual};
use reserva::Reserva;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::PathBuf;

pub struct Refeita {
    pub objetos: Vec<(ObjectId, Object)>,
    /// Os desenhos não são os que vieram no PDF.
    pub trocada: bool,
    /// Entrou uma que é só parecida: a cara do texto muda.
    pub parecida: bool,
    /// O que se copiava errado, e o que está escrito de verdade.
    pub corrigidas: Vec<(u16, u16)>,
}

/// De onde vêm os desenhos.
struct Origem {
    bytes: Vec<u8>,
    /// Só quando não é a que veio no PDF.
    reserva: Option<(bool, bool)>,
}

pub struct Oficio<'a, E> {
    pub pdf: &'a Inteiro,
    pub pastas: &'a [PathBuf],
    pub estrear: E,
}

impl<E: FnMut() -> ObjectId> Oficio<'_, E> {
    /// `todos`: a letra é a de um formulário, e a pessoa ainda pode escrever com ela. `None`: não se sabe refazer.
    pub fn refazer(&mut self, id: ObjectId, uso: &Uso, todos: bool) -> Option<Refeita> {
        let f = self.pdf.objetos().get(&id)?.as_dict().ok()?;
        match nome(self.pdf, f, "Subtype") {
            b"Type3" => self.desenhada(id, f, uso),
            b"Type0" => self.composta(id, f, uso),
            _ => self.simples(id, f, uso, todos),
        }
    }

    fn origem(&self, f: &Dictionary, medidas: Option<&Dictionary>) -> Option<Origem> {
        if let Some(b) = medidas.and_then(|m| bytes(self.pdf, m)) {
            if Programa::ler(&b.b).is_some() {
                return Some(Origem { bytes: b.b, reserva: None });
            }
        }
        let marcas = medidas.and_then(|m| self.pdf.campo(m, "Flags")).and_then(|n| n.as_i64().ok()).unwrap_or(32);
        let Reserva { bytes, igual, de_sinais } = reserva::achar(&String::from_utf8_lossy(nome(self.pdf, f, "BaseFont")), marcas, self.pastas)?;
        Some(Origem { bytes: bytes.into_owned(), reserva: Some((igual, de_sinais)) })
    }

    fn simples(&mut self, id: ObjectId, f: &Dictionary, uso: &Uso, todos: bool) -> Option<Refeita> {
        let pdf = self.pdf;
        let medidas = pdf.dicionario(f, "FontDescriptor");
        let origem = self.origem(f, medidas)?;
        let p = Programa::ler(&origem.bytes)?;
        let marcas = medidas.and_then(|m| pdf.campo(m, "Flags")).and_then(|n| n.as_i64().ok()).unwrap_or(0);
        let nomes = match origem.reserva {
            Some((_, false)) => {
                let base = if nome(pdf, f, "Subtype") == b"TrueType" && !f.has(b"Encoding") { "WinAnsiEncoding" } else { "StandardEncoding" };
                nomes_dos_sinais(pdf, f, Some(base))
            }
            Some((_, true)) if matches!(p, Programa::Cff { .. }) => nomes_de_simbolos(pdf, f, p.pelo_nome(b"a1").is_some()),
            _ => p.nomes_dos_codigos(pdf, f),
        };
        let pelo_nome = f.has(b"Encoding") && marcas & 4 == 0;
        let letra = Letra::ler(pdf, id);
        let achar = |c: u32| -> Option<Qual> {
            let n = &nomes[c as usize & 255];
            match &p {
                Programa::TrueType(t) if origem.reserva.is_some_and(|r| !r.1) => t.no.pelo_nome(std::str::from_utf8(n).ok()?).map(Qual::Lugar),
                Programa::TrueType(t) => Some(t.no.desenho(c, n, pelo_nome)).filter(|g| *g != 0).map(Qual::Lugar),
                p => p.pelo_nome(n),
            }
        };
        let mut codigos: BTreeSet<u32> = uso.codigos.union(&uso.escondidos).copied().collect();
        if codigos.is_empty() {
            // Um texto vazio também pede a letra.
            codigos.insert(32);
        }
        if todos {
            codigos.extend((32..256).filter(|c| achar(*c).is_some()));
        }
        let mut sinais: Vec<Sinal> = Vec::new();
        // De cada nome, que desenho e que largura ele já tem.
        let mut dados: HashMap<Vec<u8>, (Option<Qual>, i64)> = HashMap::new();
        let mut do_codigo: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
        let mut larguras: BTreeMap<u32, f64> = BTreeMap::new();
        for c in codigos.into_iter().filter(|c| *c < 256) {
            let g = achar(c);
            let n = &nomes[c as usize];
            let largura = match (&letra, &g) {
                (Some(l), _) => l.largura(c) * 1000.0,
                (None, Some(g)) => p.largura(g)?,
                _ => 0.0,
            };
            let contorno = match (&g, origem.reserva) {
                (Some(g), None) => p.contorno(g)?,
                (Some(g), Some(_)) => ajustar(p.contorno(g)?, p.largura(g)? / p.escala(), largura / p.escala()),
                // O leitor mostra o quadrinho da letra, ou nada.
                (None, None) => faltou(&p),
                (None, Some((_, de_sinais))) if (n.is_empty() || n == b".notdef") && !de_sinais || uso.escondidos.contains(&c) && !uso.codigos.contains(&c) => Contorno::default(),
                // Escrever outra coisa no lugar seria pior que virar imagem.
                (None, Some(_)) => return None,
            };
            let quem = (g, (largura * 1000.0).round() as i64);
            let limpo = !n.is_empty() && n != b".notdef" && quem.0.is_some() && n.len() < 60 && n.iter().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_'));
            let mut novo = if limpo { n.clone() } else { format!("g{c}").into_bytes() };
            if dados.get(&novo).is_some_and(|q| *q != quem) {
                novo = format!("g{c}").into_bytes();
                while dados.contains_key(&novo) {
                    novo.push(b'x');
                }
            }
            if dados.insert(novo.clone(), quem).is_none() {
                sinais.push(Sinal { chave: Chave::Nome(novo.clone()), largura, contorno });
            }
            do_codigo.insert(c, novo);
            larguras.insert(c, largura);
        }
        let (primeiro, ultimo) = (*larguras.keys().next()?, *larguras.keys().next_back()?);
        let base = nome_novo(pdf, id, f);
        let arquivo = escrever(&base, p.regua(), &sinais)?;
        let mut lista = Vec::new();
        for (c, n) in &do_codigo {
            if c.checked_sub(1).is_none_or(|a| !do_codigo.contains_key(&a)) {
                lista.push(Object::Integer((*c).into()));
            }
            lista.push(Object::Name(n.clone()));
        }
        let medidas = self.medidas(&base, medidas, &p, &sinais, "Type1C", arquivo);
        let (medidas_id, para_copiar_id) = ((self.estrear)(), (self.estrear)());
        let mut objetos = medidas.com(medidas_id);
        let mut d = dictionary! {
            "Type" => "Font", "Subtype" => "Type1", "BaseFont" => Object::Name(base.into_bytes()), "FontDescriptor" => medidas_id,
            "FirstChar" => i64::from(primeiro), "LastChar" => i64::from(ultimo),
            "Widths" => (primeiro..=ultimo).map(|c| certo(larguras.get(&c).copied().unwrap_or(0.0))).collect::<Vec<_>>(),
            "Encoding" => dictionary! { "Type" => "Encoding", "Differences" => lista },
        };
        let dingbats = origem.reserva.is_some_and(|r| r.1) && p.pelo_nome(b"a1").is_some();
        let do_windows = nomes_dos_sinais(pdf, &Dictionary::new(), Some("WinAnsiEncoding"));
        let mut corrigidas = Vec::new();
        // A letra TrueType sabe que sinal é cada desenho. Sem a tabela no PDF, uns leitores copiavam "Æ" onde se lê "á".
        let mut o_que_se_ve = |c: u32, dito: &Option<Vec<u16>>| {
            let (Programa::TrueType(t), None, false) = (&p, origem.reserva, f.has(b"ToUnicode")) else { return None };
            let (Some([d]), Some(Qual::Lugar(g))) = (dito.as_deref(), achar(c)) else { return None };
            let certo = unicode_do_nome(std::str::from_utf8(&do_windows[c as usize]).ok()?)?;
            let e_este = |u: char| t.no.pela_letra(u) == Some(g);
            if char::from_u32((*d).into()).is_none_or(e_este) || !e_este(certo) {
                return None;
            }
            let certo = u16::try_from(u32::from(certo)).ok()?;
            corrigidas.push((*d, certo));
            Some(vec![certo])
        };
        let mut textos = |c: u32| {
            let dito = letra.as_ref().and_then(|l| l.texto(c)).map(<[u16]>::to_vec);
            let pelo_nome = || {
                let n = std::str::from_utf8(&nomes[c as usize]).ok()?;
                let sinal = if dingbats { reserva::dingbat(n) } else { unicode_do_nome(n) }?;
                Some(sinal.encode_utf16(&mut [0; 2]).to_vec())
            };
            // Sem dizer nada, uma letra de sinais não quer dizer as letras de sempre.
            let t = if origem.reserva.is_some_and(|r| r.1) && !f.has(b"ToUnicode") { pelo_nome().or(dito) } else { dito.or_else(pelo_nome) };
            o_que_se_ve(c, &t).or(t)
        };
        if let Some(t) = para_copiar(1, do_codigo.keys().filter_map(|c| Some((*c, textos(*c)?)))) {
            objetos.push((para_copiar_id, t));
            d.set("ToUnicode", para_copiar_id);
        }
        objetos.push((id, d.into()));
        Some(Refeita { objetos, trocada: origem.reserva.is_some(), parecida: origem.reserva.is_some_and(|r| !r.0), corrigidas })
    }

    fn composta(&mut self, id: ObjectId, f: &Dictionary, uso: &Uso) -> Option<Refeita> {
        let pdf = self.pdf;
        if uso.quebrado {
            return None;
        }
        let filha = filha(pdf, f)?;
        let numeros = Numeros::ler(pdf, f)?;
        let medidas = pdf.dicionario(filha, "FontDescriptor");
        let (larguras, comum) = larguras_compostas(pdf, filha)?;
        let letra = Letra::ler(pdf, id);
        let origem = self.origem(f, medidas)?;
        let p = Programa::ler(&origem.bytes)?;
        let troca = match pdf.campo(filha, "CIDToGIDMap") {
            Some(Object::Stream(s)) => Some(crate::cobrir::limpo::aberto(pdf, s)?),
            _ => None,
        };
        let textos: Option<Mapa> = match pdf.campo(f, "ToUnicode") {
            Some(Object::Stream(s)) => Some(Mapa::ler(&crate::cobrir::limpo::aberto(pdf, s)?)),
            _ => None,
        };
        let texto = |c: u32| textos.as_ref().and_then(|t| t.letras.get(&c)).or_else(|| letra.as_ref()?.textos.as_ref()?.letras.get(&c));
        // O número do sinal só diz qual é ele na própria letra. Numa outra, só pelo que o PDF diz que está escrito.
        let achar = |c: u32, cid: u32| -> Option<Qual<'static>> {
            if origem.reserva.is_some() {
                let [u] = texto(c)?[..] else { return None };
                let sinal = char::from_u32(u.into())?;
                return p.pela_letra(sinal);
            }
            match (&troca, &p) {
                (Some(t), _) => t.get(2 * cid as usize..2 * cid as usize + 2).map(|n| Qual::Lugar(u16::from_be_bytes([n[0], n[1]]))),
                (None, p) => p.pelo_numero(cid),
            }.filter(|g| *g != Qual::Lugar(0) && p.contorno(g).is_some())
        };
        let codigos: BTreeSet<u32> = uso.codigos.union(&uso.escondidos).copied().collect();
        // O número zero é o do sinal que falta, e não se pode escrever com ele: os códigos ganham números novos.
        let renumerar = codigos.iter().any(|c| !(1..=65535).contains(&numeros.de(*c)));
        let mut feitos: BTreeMap<u16, Sinal> = BTreeMap::new();
        let mut do_codigo: BTreeMap<u32, u16> = BTreeMap::new();
        for (i, &c) in codigos.iter().enumerate() {
            let cid = numeros.de(c);
            let novo = if renumerar { u16::try_from(i + 1).ok()? } else { cid as u16 };
            do_codigo.insert(c, novo);
            if feitos.contains_key(&novo) {
                continue;
            }
            let largura = larguras.get(&cid).copied().unwrap_or(comum);
            let g = achar(c, cid);
            let contorno = match (&g, origem.reserva) {
                (Some(g), None) => p.contorno(g)?,
                (Some(g), Some(_)) => ajustar(p.contorno(g)?, p.largura(g)? / p.escala(), largura / p.escala()),
                (None, None) => faltou(&p),
                (None, Some(_)) if !uso.codigos.contains(&c) => Contorno::default(),
                (None, Some(_)) => return None,
            };
            feitos.insert(novo, Sinal { chave: Chave::Numero(novo), largura, contorno });
        }
        let sinais: Vec<Sinal> = feitos.into_values().collect();
        let base = nome_novo(pdf, id, f);
        let arquivo = escrever(&base, p.regua(), &sinais)?;
        let medidas = self.medidas(&base, medidas, &p, &sinais, "CIDFontType0C", arquivo);
        let [medidas_id, filha_id, tabela_id, para_copiar_id] = [(); 4].map(|()| (self.estrear)());
        let mut objetos = medidas.com(medidas_id);
        let texto_fixo = |t: &str| Object::String(t.into(), StringFormat::Literal);
        let sistema = dictionary! { "Registry" => texto_fixo("Adobe"), "Ordering" => texto_fixo("Identity"), "Supplement" => 0 };
        let mut w = Vec::new();
        for s in &sinais {
            let Chave::Numero(n) = s.chave else { return None };
            w.extend([Object::Integer(n.into()), Object::Array(vec![certo(s.largura)])]);
        }
        let mut nova = dictionary! {
            "Type" => "Font", "Subtype" => "CIDFontType0", "BaseFont" => Object::Name(base.clone().into_bytes()), "CIDSystemInfo" => sistema.clone(),
            "FontDescriptor" => medidas_id, "DW" => 1000, "W" => w,
        };
        // As medidas do texto em pé vão pelos números antigos.
        let em_pe = match &numeros {
            Numeros::Iguais => nome(pdf, f, "Encoding") == b"Identity-V",
            Numeros::PelaTabela(m) => m.em_pe,
        };
        for chave in ["DW2", "W2"] {
            if let Some(o) = pdf.campo(filha, chave) {
                if renumerar && chave == "W2" {
                    return None;
                }
                nova.set(chave, crate::cobrir::limpo::resolvido(pdf, o, 0));
            }
        }
        objetos.push((filha_id, nova.into()));
        let tabela = if matches!(numeros, Numeros::Iguais) && !renumerar {
            Object::Name(if em_pe { b"Identity-V".to_vec() } else { b"Identity-H".to_vec() })
        } else {
            let largo = super::conferir::letras::largo(pdf, f);
            let d = dictionary! { "Type" => "CMap", "CMapName" => "Apud-Codigos", "CIDSystemInfo" => sistema, "WMode" => i64::from(em_pe) };
            objetos.push((tabela_id, Stream::new(d, tabela_de_codigos(largo, em_pe, &do_codigo)).into()));
            tabela_id.into()
        };
        let mut d = dictionary! {
            "Type" => "Font", "Subtype" => "Type0", "BaseFont" => Object::Name(base.into_bytes()), "Encoding" => tabela, "DescendantFonts" => vec![Object::Reference(filha_id)],
        };
        let largo = super::conferir::letras::largo(pdf, f);
        if let Some(t) = para_copiar(largo, do_codigo.keys().filter_map(|c| Some((*c, texto(*c)?.clone())))) {
            objetos.push((para_copiar_id, t));
            d.set("ToUnicode", para_copiar_id);
        }
        objetos.push((id, d.into()));
        Some(Refeita { objetos, trocada: origem.reserva.is_some(), parecida: origem.reserva.is_some_and(|r| !r.0), corrigidas: Vec::new() })
    }

    /// A letra feita de desenhos do próprio PDF. Cada desenho diz quanto anda, e tem de dizer o mesmo que a letra.
    fn desenhada(&mut self, id: ObjectId, f: &Dictionary, uso: &Uso) -> Option<Refeita> {
        let pdf = self.pdf;
        let nomes = nomes_dos_sinais(pdf, f, None);
        let desenhos = pdf.dicionario(f, "CharProcs").cloned().unwrap_or_default();
        let primeiro = pdf.campo(f, "FirstChar").and_then(|n| n.as_i64().ok()).unwrap_or(0);
        let larguras = numeros(pdf, f.get(b"Widths").ok());
        let mut objetos = Vec::new();
        let (mut novos, mut lista, mut ditas) = (Dictionary::new(), Vec::new(), BTreeMap::new());
        for c in uso.codigos.union(&uso.escondidos).copied().filter(|c| *c < 256) {
            let largura = usize::try_from(i64::from(c) - primeiro).ok().and_then(|i| larguras.get(i).copied()).unwrap_or(0.0);
            let n = &nomes[c as usize];
            let velho = match desenhos.get(n).ok().and_then(|o| pdf.seguir(o)) {
                Some(Object::Stream(s)) => Some(crate::cobrir::limpo::aberto(pdf, s)?),
                _ => None,
            };
            let nova = match velho {
                Some(b) => super::desenho::com_largura(&b, largura)?,
                None => {
                    let mut b = Vec::new();
                    crate::cobrir::desenho::escrever_numero(largura, &mut b);
                    b.extend_from_slice(b" 0 d0\n");
                    b
                }
            };
            // Os textos que dizem por onde a letra se copia ficam: só o desenho ganha outro nome quando não tinha um.
            let nome = if n.is_empty() || n == b".notdef" || novos.has(n) { format!("g{c}").into_bytes() } else { n.clone() };
            let onde = (self.estrear)();
            objetos.push((onde, Stream::new(Dictionary::new(), nova).into()));
            novos.set(nome.clone(), onde);
            lista.extend([Object::Integer(c.into()), Object::Name(nome)]);
            ditas.insert(c, largura);
        }
        let (de, ate) = (*ditas.keys().next()?, *ditas.keys().next_back()?);
        let mut d = f.clone();
        d.set("Type", "Font");
        d.set("CharProcs", novos);
        d.set("Encoding", dictionary! { "Type" => "Encoding", "Differences" => lista });
        d.set("FirstChar", i64::from(de));
        d.set("LastChar", i64::from(ate));
        d.set("Widths", (de..=ate).map(|c| certo(ditas.get(&c).copied().unwrap_or(0.0))).collect::<Vec<_>>());
        objetos.push((id, d.into()));
        Some(Refeita { objetos, trocada: false, parecida: false, corrigidas: Vec::new() })
    }

    fn medidas(&mut self, base: &str, velhas: Option<&Dictionary>, p: &Programa, sinais: &[Sinal], tipo: &str, arquivo: Vec<u8>) -> Medidas {
        let pdf = self.pdf;
        let n = |chave: &str, falta: f64| velhas.and_then(|m| pdf.campo(m, chave)).and_then(|n| n.as_float_f64().ok()).filter(|n| n.is_finite()).unwrap_or(falta);
        let caixa = velhas.map(|m| numeros(pdf, m.get(b"FontBBox").ok())).filter(|c| c.len() == 4).unwrap_or_else(|| vec![-200.0, -250.0, 1200.0, 950.0]);
        let marcas = n("Flags", 0.0) as i64 & !(4 | 32) | 4;
        let _ = (p, sinais);
        let arquivo_id = (self.estrear)();
        Medidas {
            d: dictionary! {
                "Type" => "FontDescriptor", "FontName" => Object::Name(base.as_bytes().to_vec()), "Flags" => marcas, "FontBBox" => caixa.into_iter().map(certo).collect::<Vec<_>>(),
                "ItalicAngle" => certo(n("ItalicAngle", 0.0)), "Ascent" => certo(n("Ascent", 900.0)), "Descent" => certo(n("Descent", -220.0)), "CapHeight" => certo(n("CapHeight", 700.0)),
                "StemV" => certo(n("StemV", 80.0)), "FontFile3" => arquivo_id,
            },
            arquivo: (arquivo_id, Stream::new(dictionary! { "Subtype" => tipo, "Filter" => "FlateDecode" }, apertar(&arquivo)).into()),
        }
    }
}

struct Medidas {
    d: Dictionary,
    arquivo: (ObjectId, Object),
}

impl Medidas {
    fn com(self, id: ObjectId) -> Vec<(ObjectId, Object)> {
        vec![(id, self.d.into()), self.arquivo]
    }
}

/// O desenho que a letra tem para o que lhe falta.
fn faltou(p: &Programa) -> Contorno {
    let g = match p {
        Programa::Tipo1(_) => Qual::Nome(b".notdef"[..].into()),
        _ => Qual::Lugar(0),
    };
    p.contorno(&g).unwrap_or_default()
}

/// Outra letra no lugar de uma com outra largura: a mais larga se aperta, e a mais estreita vai para o meio do espaço.
fn ajustar(c: Contorno, tem: f64, cabe: f64) -> Contorno {
    if tem <= 0.0 || cabe <= 0.0 || (tem - cabe).abs() < 1e-6 {
        return c;
    }
    if tem > cabe { c.levado(|x, y| (x * cabe / tem, y)) } else { c.levado(|x, y| (x + (cabe - tem) / 2.0, y)) }
}

/// Um número sem casas que ninguém usa.
fn certo(n: f64) -> Object {
    let n = (n * 1e4).round() / 1e4;
    if n.fract() == 0.0 { Object::Integer(n as i64) } else { Object::Real(n) }
}

/// O nome antigo, com a marca de que só traz os sinais usados.
fn nome_novo(pdf: &Inteiro, id: ObjectId, f: &Dictionary) -> String {
    let velho = String::from_utf8_lossy(nome(pdf, f, "BaseFont")).into_owned();
    let velho = velho.split_once('+').filter(|(m, _)| m.len() == 6).map_or(&velho[..], |(_, r)| r);
    let limpo: String = velho.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | ',' | '_')).take(60).collect();
    let mut n = id.0;
    let marca: String = (0..6).map(|_| {
        let c = b'A' + (n % 26) as u8;
        n /= 26;
        c as char
    }).collect();
    format!("{marca}+{}", if limpo.is_empty() { "Letra" } else { &limpo })
}

fn para_copiar(largo: usize, textos: impl Iterator<Item = (u32, Vec<u16>)>) -> Option<Object> {
    let m = Mapa { letras: textos.filter(|(_, t)| !t.is_empty()).collect(), ..Mapa::default() };
    (!m.letras.is_empty()).then(|| Stream::new(Dictionary::new(), m.escrever_letras(largo)).into())
}

/// De cada código, o número do sinal.
fn tabela_de_codigos(largo: usize, em_pe: bool, codigos: &BTreeMap<u32, u16>) -> Vec<u8> {
    let hex = |n: u32| format!("<{n:0l$x}>", l = largo * 2);
    let mut s = format!(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def\n\
         /CMapName /Apud-Codigos def\n/CMapType 1 def\n/WMode {} def\n1 begincodespacerange\n{} {}\nendcodespacerange\n",
        u8::from(em_pe), hex(0), hex(u32::MAX >> (32 - 8 * largo.clamp(1, 4) as u32)),
    );
    let pares: Vec<_> = codigos.iter().collect();
    for grupo in pares.chunks(100) {
        s.push_str(&format!("{} begincidchar\n", grupo.len()));
        grupo.iter().for_each(|(c, n)| s.push_str(&format!("{} {n}\n", hex(**c))));
        s.push_str("endcidchar\n");
    }
    s.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    s.into_bytes()
}
