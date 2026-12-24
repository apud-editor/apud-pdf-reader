//! As letras guardadas dentro do arquivo, feitas de novo só com os sinais que continuam à vista.
//!
//! Não basta tirar os que sumiram. Muitos programas numeram os sinais pela ordem em que apareceram no texto: num
//! "Eu, Rita Horta" os buracos e a ordem dos outros quase escrevem o nome. Por isso toda letra que perdeu algum sinal
//! ganha outros números, na ordem do que ficou, e o texto se escreve com eles.

use super::letra::{nomes_dos_sinais, unicode_do_nome, Letra};
use super::limpo::nome;
use super::mapa::Mapa;
use super::tipo1;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap};
use subsetter::GlyphRemapper;
use ttf_parser::{cff, cmap, post};

/// Uma letra feita de novo.
pub struct Nova {
    /// Quantos bytes tem cada código novo.
    pub largo: usize,
    /// De cada código antigo, o novo.
    pub codigos: HashMap<u32, u32>,
    pub objeto: Object,
    pub outros: Vec<(ObjectId, Object)>,
}

impl Nova {
    pub fn escrever(&self, codigo: u32, saida: &mut Vec<u8>) -> Option<()> {
        let novo = self.codigos.get(&codigo)?;
        saida.extend_from_slice(&novo.to_be_bytes()[4 - self.largo..]);
        Some(())
    }
}

/// `usados`: os códigos que continuam à vista, na ordem em que aparecem. `estrear` dá o número de um objeto novo.
/// `None`: não se sabe mexer nesta letra, e quem a usa tem de virar imagem.
pub fn refazer(pdf: &Inteiro, letra: &Letra, usados: &[u32], ordem: usize, estrear: &mut impl FnMut() -> ObjectId) -> Option<Refeita> {
    let f = pdf.objetos().get(&letra.id)?.as_dict().ok()?;
    let mut o = Oficio { pdf, letra, usados, ordem, outros: Vec::new(), estrear };
    let nova = match nome(pdf, f, "Subtype") {
        b"Type0" => o.composta(f)?,
        b"Type3" => o.desenhada(f)?,
        _ => match pdf.dicionario(f, "FontDescriptor").and_then(|m| arquivo(pdf, m)) {
            Some((m, Arquivo::Type1(s))) => o.tipo1(f, m, &s)?,
            Some((m, a)) => o.simples(f, m, a)?,
            // Uma letra que não veio no arquivo: os códigos seguem uma tabela conhecida, ou o que o PDF diz deles.
            None => return o.de_fora(f),
        },
    };
    Some(Refeita::Outra(nova))
}

pub enum Refeita {
    /// Os códigos são os de uma tabela conhecida, e não contam nada: só saem as larguras do que não se usa.
    Mesma { objeto: Object, outros: Vec<(ObjectId, Object)> },
    Outra(Nova),
}

enum Arquivo<'a> {
    TrueType(BTreeMap<[u8; 4], &'a [u8]>),
    Cff(&'a [u8]),
    Type1(&'a Stream),
}

fn arquivo<'a>(pdf: &'a Inteiro, medidas: &'a Dictionary) -> Option<(&'a Dictionary, Arquivo<'a>)> {
    let de = |chave| match pdf.campo(medidas, chave) {
        Some(Object::Stream(s)) => Some(s),
        _ => None,
    };
    if let Some(s) = de("FontFile") {
        return Some((medidas, Arquivo::Type1(s)));
    }
    let s = de("FontFile2").or_else(|| de("FontFile3"))?;
    // Há arquivos com o nome trocado: vale o que há dentro.
    let a = match s.content.get(..4)? {
        [1, 0, ..] if s.content.get(..4)? != [0, 1, 0, 0] => Arquivo::Cff(&s.content),
        b"OTTO" | b"true" | [0, 1, 0, 0] => {
            let t = tabelas(&s.content)?;
            match t.get(b"CFF ") {
                Some(c) => Arquivo::Cff(c),
                None => Arquivo::TrueType(t),
            }
        }
        _ => return None,
    };
    Some((medidas, a))
}

fn u16_em(b: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(i..i + 2)?.try_into().ok()?))
}

fn u32_em(b: &[u8], i: usize) -> Option<usize> {
    Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?) as usize)
}

/// As partes de um arquivo de letra (TrueType ou OpenType).
fn tabelas(b: &[u8]) -> Option<BTreeMap<[u8; 4], &[u8]>> {
    let quantas = usize::from(u16_em(b, 4)?);
    let mut t = BTreeMap::new();
    for i in 0..quantas {
        let linha = 12 + 16 * i;
        let (de, tam) = (u32_em(b, linha + 8)?, u32_em(b, linha + 12)?);
        // A última parte às vezes vem cortada, e os leitores aceitam.
        let ate = de.checked_add(tam)?.min(b.len());
        if let Some(parte) = b.get(de..ate) {
            t.insert(b.get(linha..linha + 4)?.try_into().ok()?, parte);
        }
    }
    Some(t)
}

fn embrulhar(tipo: &[u8; 4], partes: &[([u8; 4], &[u8])]) -> Vec<u8> {
    let mut b = tipo.to_vec();
    b.extend((partes.len() as u16).to_be_bytes());
    b.extend([0; 6]);
    let mut lugar = 12 + 16 * partes.len();
    for (n, p) in partes {
        b.extend(n);
        b.extend([0; 4]);
        b.extend((lugar as u32).to_be_bytes());
        b.extend((p.len() as u32).to_be_bytes());
        lugar += p.len().next_multiple_of(4);
    }
    for (_, p) in partes {
        b.extend(*p);
        b.resize(b.len().next_multiple_of(4), 0);
    }
    b
}

/// A letra só com os desenhos pedidos, na ordem de `mapa`. Os nomes e as outras partes do arquivo não vão.
fn recortar(tipo: &[u8; 4], partes: &[([u8; 4], &[u8])], mapa: &GlyphRemapper) -> Option<Vec<u8>> {
    let inteira = embrulhar(tipo, partes);
    // Uma letra estragada de propósito pode fazer a biblioteca tropeçar: aí é uma letra em que não se mexe.
    std::panic::catch_unwind(|| subsetter::subset(&inteira, 0, mapa).ok()).ok().flatten()
}

fn recortar_truetype(t: &BTreeMap<[u8; 4], &[u8]>, mapa: &GlyphRemapper) -> Option<Vec<u8>> {
    let partes: Vec<_> = [b"cvt ", b"fpgm", b"glyf", b"head", b"hhea", b"hmtx", b"loca", b"maxp", b"prep"].iter().filter_map(|n| Some((**n, *t.get(*n)?))).collect();
    recortar(&[0, 1, 0, 0], &partes, mapa)
}

fn recortar_cff(b: &[u8], mapa: &GlyphRemapper) -> Option<Vec<u8>> {
    let nova = recortar(b"OTTO", &[(*b"CFF ", b)], mapa)?;
    Some(tabelas(&nova)?.get(b"CFF ")?.to_vec())
}

struct Oficio<'a, E> {
    pdf: &'a Inteiro,
    letra: &'a Letra,
    usados: &'a [u32],
    ordem: usize,
    outros: Vec<(ObjectId, Object)>,
    estrear: &'a mut E,
}

impl<E: FnMut() -> ObjectId> Oficio<'_, E> {
    fn por(&mut self, o: impl Into<Object>) -> ObjectId {
        let id = (self.estrear)();
        self.outros.push((id, o.into()));
        id
    }

    /// O nome da letra sem a marca de recorte que tinha: há programas que a tiram do próprio texto.
    fn nome_novo(&self, d: &Dictionary, chave: &str) -> Vec<u8> {
        let velho = nome(self.pdf, d, chave);
        let limpo = match velho.iter().position(|b| *b == b'+') {
            Some(6) => &velho[7..],
            _ => velho,
        };
        let (mut marca, mut n) = ([b'A'; 6], self.ordem);
        for m in marca.iter_mut().rev() {
            *m += (n % 26) as u8;
            n /= 26;
        }
        [&marca[..], b"+", limpo].concat()
    }

    fn medidas(&mut self, m: &Dictionary, chave: &str, arquivo: Stream) -> ObjectId {
        let mut d = m.clone();
        for velho in ["FontFile", "FontFile2", "FontFile3"] {
            d.remove(velho.as_bytes());
        }
        d.set("FontName", Object::Name(self.nome_novo(m, "FontName")));
        let id = self.por(arquivo);
        d.set(chave, id);
        self.por(d)
    }

    /// O texto de cada código, para copiar e procurar.
    fn textos(&self, nomes: &[Vec<u8>]) -> BTreeMap<u32, Vec<u16>> {
        self.usados.iter().filter_map(|c| {
            let dito = self.letra.textos.as_ref().and_then(|m| m.letras.get(c).cloned());
            let do_nome = || {
                let mut par = [0; 2];
                Some(unicode_do_nome(std::str::from_utf8(nomes.get(*c as usize)?).ok()?)?.encode_utf16(&mut par).to_vec())
            };
            Some((*c, dito.or_else(do_nome)?))
        }).collect()
    }

    /// Uma letra de códigos largos, em que o código é o número do desenho. `desenhos`: o número antigo de cada código.
    fn larga(&mut self, m: &Dictionary, base: Vec<u8>, arquivo: Arquivo, desenhos: &[u16], textos: &BTreeMap<u32, Vec<u16>>) -> Option<Nova> {
        let mut mapa = GlyphRemapper::new();
        let (mut codigos, mut de_quem): (HashMap<u32, u32>, Vec<u32>) = (HashMap::new(), Vec::new());
        let mut dos_novos: Vec<u16> = Vec::new();
        let truetype = matches!(arquivo, Arquivo::TrueType(_));
        for (&c, &velho) in self.usados.iter().zip(desenhos) {
            let novo = mapa.remap(velho);
            if truetype {
                dos_novos.push(novo);
                de_quem.push(c);
                codigos.insert(c, dos_novos.len() as u32);
                continue;
            }
            // Aqui o código tem de ser o número do desenho: dois códigos do mesmo desenho viram um só.
            let lugar = usize::from(novo);
            if de_quem.len() <= lugar {
                de_quem.resize(lugar + 1, u32::MAX);
            }
            if de_quem[lugar] == u32::MAX {
                de_quem[lugar] = c;
            } else if (self.letra.largura(de_quem[lugar]) - self.letra.largura(c)).abs() > 1e-9 {
                return None;
            }
            codigos.insert(c, u32::from(novo));
        }
        if truetype {
            de_quem.insert(0, u32::MAX);
        }
        let mut filha = Dictionary::new();
        filha.set("Type", Object::Name(b"Font".to_vec()));
        filha.set("Subtype", Object::Name(if truetype { b"CIDFontType2".to_vec() } else { b"CIDFontType0".to_vec() }));
        filha.set("BaseFont", Object::Name(base.clone()));
        let mut conjunto = Dictionary::new();
        conjunto.set("Registry", Object::string_literal("Adobe"));
        conjunto.set("Ordering", Object::string_literal("Identity"));
        conjunto.set("Supplement", 0);
        filha.set("CIDSystemInfo", conjunto);
        filha.set("DW", 0);
        let larguras = de_quem.iter().map(|c| Object::Real(if *c == u32::MAX { 0.0 } else { (self.letra.largura(*c) * 1e6).round() / 1e3 })).collect();
        filha.set("W", Object::Array(vec![0.into(), Object::Array(larguras)]));
        let medidas = match arquivo {
            Arquivo::TrueType(t) => {
                if dos_novos.iter().zip(1..).all(|(a, b)| *a == b) {
                    filha.set("CIDToGIDMap", Object::Name(b"Identity".to_vec()));
                } else {
                    let tabela: Vec<u8> = std::iter::once(0).chain(dos_novos).flat_map(u16::to_be_bytes).collect();
                    let id = self.por(Stream::new(Dictionary::new(), tabela));
                    filha.set("CIDToGIDMap", id);
                }
                let nova = recortar_truetype(&t, &mapa)?;
                let mut d = Dictionary::new();
                d.set("Length1", nova.len() as i64);
                self.medidas(m, "FontFile2", Stream::new(d, nova))
            }
            Arquivo::Cff(b) => {
                let mut d = Dictionary::new();
                d.set("Subtype", Object::Name(b"CIDFontType0C".to_vec()));
                self.medidas(m, "FontFile3", Stream::new(d, recortar_cff(b, &mapa)?))
            }
            Arquivo::Type1(_) => return None,
        };
        filha.set("FontDescriptor", medidas);
        let mut d = Dictionary::new();
        d.set("Type", Object::Name(b"Font".to_vec()));
        d.set("Subtype", Object::Name(b"Type0".to_vec()));
        d.set("BaseFont", Object::Name(base));
        d.set("Encoding", Object::Name(b"Identity-H".to_vec()));
        d.set("DescendantFonts", Object::Array(vec![filha.into()]));
        self.por_textos(&mut d, textos, &codigos, 2);
        Some(Nova { largo: 2, codigos, objeto: d.into(), outros: std::mem::take(&mut self.outros) })
    }

    fn por_textos(&mut self, d: &mut Dictionary, textos: &BTreeMap<u32, Vec<u16>>, codigos: &HashMap<u32, u32>, largo: usize) {
        let mut mapa = Mapa::default();
        // Dos códigos que viraram um só, vale o texto do primeiro que aparece.
        for c in self.usados {
            if let (Some(novo), Some(t)) = (codigos.get(c), textos.get(c)) {
                mapa.letras.entry(*novo).or_insert_with(|| t.clone());
            }
        }
        d.remove(b"ToUnicode");
        if !mapa.letras.is_empty() {
            let id = self.por(Stream::new(Dictionary::new(), mapa.escrever_letras(largo)));
            d.set("ToUnicode", id);
        }
    }

    fn composta(&mut self, f: &Dictionary) -> Option<Nova> {
        let pdf = self.pdf;
        let Some(Object::Array(filhas)) = pdf.campo(f, "DescendantFonts") else { return None };
        let filha = pdf.seguir(filhas.first()?)?.as_dict().ok()?;
        let (m, arquivo) = arquivo(pdf, pdf.dicionario(filha, "FontDescriptor")?)?;
        if self.letra.largo != 2 {
            return None;
        }
        let tabela = match pdf.campo(f, "Encoding")? {
            Object::Stream(s) => Some(Mapa::ler(&s.content)),
            _ => None,
        };
        let cid = |c: u32| tabela.as_ref().map_or(c, |t| t.desenhos.get(&c).copied().unwrap_or(0)) as u16;
        let desenhos: Vec<u16> = match &arquivo {
            Arquivo::TrueType(_) => match pdf.campo(filha, "CIDToGIDMap") {
                Some(Object::Stream(s)) => self.usados.iter().map(|c| u16_em(&s.content, usize::from(cid(*c)) * 2).unwrap_or(0)).collect(),
                _ => self.usados.iter().map(|c| cid(*c)).collect(),
            },
            Arquivo::Cff(b) => {
                let t = cff::Table::parse(b)?;
                let mapa = match pdf.campo(filha, "CIDToGIDMap") {
                    Some(Object::Stream(s)) => Some(&s.content),
                    _ => None,
                };
                let numeros = || (0..t.number_of_glyphs()).map(ttf_parser::GlyphId);
                let por_cid: HashMap<u16, u16> = numeros().filter_map(|g| Some((t.glyph_cid(g)?, g.0))).collect();
                self.usados.iter().map(|c| match mapa {
                    Some(mapa) => u16_em(mapa, usize::from(cid(*c)) * 2).unwrap_or(0),
                    None if por_cid.is_empty() => cid(*c),
                    None => por_cid.get(&cid(*c)).copied().unwrap_or(0),
                }).collect()
            }
            Arquivo::Type1(_) => return None,
        };
        let base = self.nome_novo(f, "BaseFont");
        let textos = self.textos(&[]);
        self.larga(m, base, arquivo, &desenhos, &textos)
    }

    fn simples(&mut self, f: &Dictionary, m: &Dictionary, arquivo: Arquivo) -> Option<Nova> {
        let nomes = nomes_dos_sinais(self.pdf, f, None);
        let desenhos: Vec<u16> = match &arquivo {
            Arquivo::TrueType(t) => {
                let flags = self.pdf.campo(m, "Flags").and_then(|o| o.as_i64().ok()).unwrap_or(0);
                let tem_tabela = self.pdf.campo(f, "Encoding").is_some();
                let achar = NoTrueType::novo(t);
                self.usados.iter().map(|c| achar.desenho(*c, &nomes[*c as usize & 255], tem_tabela && flags & 4 == 0)).collect()
            }
            Arquivo::Cff(b) => {
                let t = cff::Table::parse(b)?;
                if t.glyph_name(ttf_parser::GlyphId(0)).is_none() {
                    return None;
                }
                self.usados.iter().map(|c| {
                    let do_nome = std::str::from_utf8(&nomes[*c as usize & 255]).ok().filter(|n| !n.is_empty()).and_then(|n| t.glyph_index_by_name(n));
                    do_nome.or_else(|| t.glyph_index(*c as u8)).map_or(0, |g| g.0)
                }).collect()
            }
            Arquivo::Type1(_) => return None,
        };
        let base = self.nome_novo(f, "BaseFont");
        // Sem nomes no PDF, os do próprio arquivo dizem que letra é.
        let mut completos = nomes;
        if let Arquivo::Cff(b) = &arquivo {
            let t = cff::Table::parse(b)?;
            for (c, g) in self.usados.iter().zip(&desenhos) {
                if completos[*c as usize & 255].is_empty() {
                    completos[*c as usize & 255] = t.glyph_name(ttf_parser::GlyphId(*g)).unwrap_or_default().as_bytes().to_vec();
                }
            }
        }
        let textos = self.textos(&completos);
        self.larga(m, base, arquivo, &desenhos, &textos)
    }

    /// Códigos de um byte, novos, para as letras que continuam a ser o que eram.
    fn codigos_curtos(&self) -> Option<HashMap<u32, u32>> {
        (self.usados.len() <= 223).then(|| self.usados.iter().copied().zip(33..).collect())
    }

    fn por_larguras(&self, d: &mut Dictionary, codigos: &HashMap<u32, u32>, escala: f64) {
        let mut larguras = vec![0.0; self.usados.len()];
        for c in self.usados {
            larguras[codigos[c] as usize - 33] = (self.letra.largura(*c) * escala * 1e6).round() / 1e6;
        }
        d.set("FirstChar", 33);
        d.set("LastChar", 32 + larguras.len() as i64);
        d.set("Widths", Object::Array(larguras.into_iter().map(Object::Real).collect()));
    }

    /// Letras em que cada sinal é um desenho do próprio PDF.
    fn desenhada(&mut self, f: &Dictionary) -> Option<Nova> {
        let pdf = self.pdf;
        let nomes = nomes_dos_sinais(pdf, f, None);
        let desenhos = pdf.dicionario(f, "CharProcs")?;
        let codigos = self.codigos_curtos()?;
        let mut novos = Dictionary::new();
        let mut lista = vec![Object::Integer(33)];
        for (i, c) in self.usados.iter().enumerate() {
            let novo = format!("g{}", i + 1).into_bytes();
            if let Ok(o) = desenhos.get(&nomes[*c as usize & 255]) {
                novos.set(novo.clone(), o.clone());
            }
            lista.push(Object::Name(novo));
        }
        let mut d = f.clone();
        d.set("CharProcs", novos);
        d.set("Encoding", tabela_nova(lista));
        d.remove(b"FontDescriptor");
        let escala = super::limpo::numeros(pdf, f.get(b"FontMatrix").ok()).first().map(|a| 1.0 / a)?;
        self.por_larguras(&mut d, &codigos, escala);
        let textos = self.textos(&nomes);
        self.por_textos(&mut d, &textos, &codigos, 1);
        Some(Nova { largo: 1, codigos, objeto: d.into(), outros: std::mem::take(&mut self.outros) })
    }

    fn tipo1(&mut self, f: &Dictionary, m: &Dictionary, s: &Stream) -> Option<Nova> {
        let lido = tipo1::Tipo1::ler(&s.content)?;
        let mut nomes = nomes_dos_sinais(self.pdf, f, None);
        for (n, da_letra) in nomes.iter_mut().zip(&lido.tabela).filter(|(n, _)| n.is_empty()) {
            n.clone_from(da_letra);
        }
        let codigos = self.codigos_curtos()?;
        let mut lista = vec![Object::Integer(33)];
        let mut ficam: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
        for (i, c) in self.usados.iter().enumerate() {
            let velho = &nomes[*c as usize & 255];
            let novo = match ficam.iter().find(|(v, _)| v == velho) {
                Some((_, n)) => n.clone(),
                None => {
                    let n = format!("g{}", i + 1).into_bytes();
                    ficam.push((velho.clone(), n.clone()));
                    n
                }
            };
            lista.push(Object::Name(novo));
        }
        let base = self.nome_novo(f, "BaseFont");
        let (arquivo, tamanhos) = lido.so_com(&ficam)?;
        let mut d = Dictionary::new();
        for (chave, n) in ["Length1", "Length2", "Length3"].iter().zip(tamanhos) {
            d.set(*chave, n as i64);
        }
        let medidas = self.medidas(m, "FontFile", Stream::new(d, arquivo));
        let mut d = f.clone();
        d.set("BaseFont", Object::Name(base));
        d.set("FontDescriptor", medidas);
        d.set("Encoding", tabela_nova(lista));
        self.por_larguras(&mut d, &codigos, 1000.0);
        let textos = self.textos(&nomes);
        self.por_textos(&mut d, &textos, &codigos, 1);
        Some(Nova { largo: 1, codigos, objeto: d.into(), outros: std::mem::take(&mut self.outros) })
    }

    /// Uma letra que não veio no arquivo: quem abre usa a do computador.
    fn de_fora(&mut self, f: &Dictionary) -> Option<Refeita> {
        let pdf = self.pdf;
        let e = pdf.campo(f, "Encoding");
        let mut d = f.clone();
        let com_larguras = f.has(b"Widths");
        if let Some(Object::Dictionary(e)) = e.filter(|e| matches!(e, Object::Dictionary(e) if e.has(b"Differences"))) {
            let nomes = nomes_dos_sinais(pdf, f, Some("StandardEncoding"));
            let codigos = self.codigos_curtos()?;
            let mut lista = vec![Object::Integer(33)];
            for c in self.usados {
                let n = &nomes[*c as usize & 255];
                if n.is_empty() {
                    return None;
                }
                lista.push(Object::Name(n.clone()));
            }
            let mut tabela = e.clone();
            tabela.set("Differences", lista);
            d.set("Encoding", tabela);
            if com_larguras {
                self.por_larguras(&mut d, &codigos, 1000.0);
            }
            let textos = self.textos(&nomes);
            self.por_textos(&mut d, &textos, &codigos, 1);
            return Some(Refeita::Outra(Nova { largo: 1, codigos, objeto: d.into(), outros: std::mem::take(&mut self.outros) }));
        }
        if com_larguras {
            let (de, ate) = (self.usados.iter().min()?, self.usados.iter().max()?);
            let larguras = (*de..=*ate).map(|c| Object::Real(if self.usados.contains(&c) { (self.letra.largura(c) * 1e6).round() / 1e3 } else { 0.0 }));
            d.set("Widths", Object::Array(larguras.collect()));
            d.set("FirstChar", i64::from(*de));
            d.set("LastChar", i64::from(*ate));
        }
        if self.letra.textos.is_some() {
            let textos = self.textos(&[]);
            self.por_textos(&mut d, &textos, &self.usados.iter().map(|c| (*c, *c)).collect(), 1);
        }
        Some(Refeita::Mesma { objeto: d.into(), outros: std::mem::take(&mut self.outros) })
    }
}

fn tabela_nova(lista: Vec<Object>) -> Dictionary {
    let mut d = Dictionary::new();
    d.set("Type", Object::Name(b"Encoding".to_vec()));
    d.set("Differences", lista);
    d
}

/// Como um leitor acha o desenho de um código numa letra TrueType de códigos curtos.
struct NoTrueType<'a> {
    /// (3, 1): por Unicode; (3, 0): a dos símbolos; (1, 0): a do Macintosh.
    unicode: Option<cmap::Subtable<'a>>,
    simbolos: Option<cmap::Subtable<'a>>,
    macintosh: Option<cmap::Subtable<'a>>,
    sem_tabela: bool,
    nomes: Option<post::Table<'a>>,
}

impl<'a> NoTrueType<'a> {
    fn novo(t: &BTreeMap<[u8; 4], &'a [u8]>) -> Self {
        let tabela = t.get(b"cmap").and_then(|b| cmap::Table::parse(b));
        let qual = |plataforma: u16, codificacao: u16| {
            let b = *t.get(b"cmap")?;
            let i = (0..u16_em(b, 2)?).find(|i| {
                let linha = 4 + 8 * usize::from(*i);
                u16_em(b, linha) == Some(plataforma) && u16_em(b, linha + 2) == Some(codificacao)
            })?;
            tabela?.subtables.get(i)
        };
        Self { unicode: qual(3, 1), simbolos: qual(3, 0), macintosh: qual(1, 0), sem_tabela: tabela.is_none(), nomes: t.get(b"post").and_then(|b| post::Table::parse(b)) }
    }

    fn desenho(&self, codigo: u32, nome: &[u8], pelo_nome: bool) -> u16 {
        let em = |t: &Option<cmap::Subtable>, c: u32| t.as_ref().and_then(|t| t.glyph_index(c)).map(|g| g.0).filter(|g| *g != 0);
        let nome = std::str::from_utf8(nome).unwrap_or_default();
        if self.sem_tabela {
            return codigo as u16;
        }
        let do_nome = || {
            let c = unicode_do_nome(nome)?;
            em(&self.unicode, c.into()).or_else(|| em(&self.macintosh, do_macintosh(nome)?)).or_else(|| Some(self.nomes.as_ref()?.glyph_index_by_name(nome)?.0).filter(|g| *g != 0))
        };
        let do_codigo = || {
            [0xf000, 0, 0xf100, 0xf200].iter().find_map(|p| em(&self.simbolos, p + codigo)).or_else(|| em(&self.macintosh, codigo)).or_else(|| em(&self.unicode, codigo))
        };
        (if pelo_nome && !nome.is_empty() { do_nome().or_else(do_codigo) } else { do_codigo().or_else(do_nome) }).unwrap_or(0)
    }
}

/// O código deste sinal na tabela do Macintosh.
fn do_macintosh(sinal: &str) -> Option<u32> {
    super::letra::codigo_na_tabela("MacRomanEncoding", sinal)
}
