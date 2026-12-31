//! As letras guardadas dentro do arquivo, feitas de novo só com os sinais que continuam à vista.
//!
//! Não basta tirar os que sumiram. Muitos programas numeram os sinais pela ordem em que apareceram no texto: num
//! "Eu, Rita Horta" os buracos e a ordem dos outros quase escrevem o nome. Por isso toda letra que perdeu algum sinal
//! ganha outros números, na ordem do que ficou, e o texto se escreve com eles.

use super::enxuto;
use super::letra::{nomes_da_letra, nomes_dos_sinais, unicode_do_nome, Letra};
use super::limpo::{aberto, nome, numeros};
use super::mapa::Mapa;
use super::tipo1;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, BTreeSet, HashMap};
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
/// `calada`: o nome dela também pode contar algo. `None`: não se sabe mexer nesta letra, e quem a usa tem de virar imagem.
pub fn refazer(pdf: &Inteiro, letra: &Letra, usados: &[u32], ordem: usize, calada: bool, estrear: &mut impl FnMut() -> ObjectId) -> Option<Refeita> {
    let f = pdf.objetos().get(&letra.id)?.as_dict().ok()?;
    let mut o = Oficio { pdf, letra, usados, ordem, calada, outros: Vec::new(), estrear };
    let nova = match nome(pdf, f, "Subtype") {
        b"Type0" => o.composta(f)?,
        b"Type3" => o.desenhada(f)?,
        _ => match pdf.dicionario(f, "FontDescriptor").and_then(|m| arquivo(pdf, m)) {
            Some((m, Arquivo::Type1(s))) => o.tipo1(f, m, s)?,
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

/// O nome do sinal de cada código, como o arquivo da letra diz. `None`: a letra não veio no PDF.
pub fn nomes_do_arquivo(pdf: &Inteiro, medidas: &Dictionary) -> Option<Vec<Vec<u8>>> {
    Some(match arquivo(pdf, medidas)?.1 {
        Arquivo::Type1(s) => tipo1::Tipo1::ler(&s.content).map(|t| t.tabela).unwrap_or_default(),
        Arquivo::Cff(b) => {
            let t = cff::Table::parse(b);
            let de = |c: u8| Some(t.as_ref()?.glyph_name(t.as_ref()?.glyph_index(c)?)?.as_bytes().to_vec());
            (0..=255).map(|c| de(c).unwrap_or_default()).collect()
        }
        // Aqui o código leva ao desenho sem passar por um nome.
        Arquivo::TrueType(_) => Vec::new(),
    })
}

fn u16_em(b: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(i..i + 2)?.try_into().ok()?))
}

fn u32_em(b: &[u8], i: usize) -> Option<usize> {
    Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?) as usize)
}

/// As partes de um arquivo de letra (TrueType ou OpenType).
pub fn tabelas(b: &[u8]) -> Option<BTreeMap<[u8; 4], &[u8]>> {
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

pub fn embrulhar(tipo: &[u8; 4], partes: &[([u8; 4], &[u8])]) -> Vec<u8> {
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
    medir_de_novo(recortar(&[0, 1, 0, 0], &partes, mapa)?)
}

/// O arquivo ainda diz as medidas da maior letra que tinha, e ela pode ter saído: aqui elas se fazem com as que ficaram.
fn medir_de_novo(mut b: Vec<u8>) -> Option<Vec<u8>> {
    #[derive(Clone, Copy, Default)]
    struct Glifo {
        caixa: [i32; 4],
        pontos: u16,
        contornos: u16,
        pecas: u16,
        fundo: u16,
        comandos: u16,
        composto: bool,
    }
    fn glifo(glyf: &[u8], onde: &[(usize, usize)], g: usize, fundo: usize) -> Option<Glifo> {
        let &(de, ate) = onde.get(g)?;
        let b = glyf.get(de..ate)?;
        if b.is_empty() || fundo > 8 {
            return Some(Glifo::default());
        }
        let n = |i: usize| Some(i32::from(u16_em(b, i)? as i16));
        let mut saida = Glifo { caixa: [n(2)?, n(4)?, n(6)?, n(8)?], ..Glifo::default() };
        let contornos = n(0)?;
        if contornos >= 0 {
            let fim = 10 + 2 * contornos as usize;
            saida.contornos = contornos as u16;
            saida.pontos = if contornos == 0 { 0 } else { u16_em(b, fim - 2)?.saturating_add(1) };
            saida.comandos = u16_em(b, fim).unwrap_or(0);
            return Some(saida);
        }
        saida.composto = true;
        let mut i = 10;
        loop {
            let bandeiras = u16_em(b, i)?;
            let filho = glifo(glyf, onde, usize::from(u16_em(b, i + 2)?), fundo + 1)?;
            saida.pecas += 1;
            saida.pontos = saida.pontos.saturating_add(filho.pontos);
            saida.contornos = saida.contornos.saturating_add(filho.contornos);
            saida.fundo = saida.fundo.max(filho.fundo + 1);
            i += 4 + if bandeiras & 1 != 0 { 4 } else { 2 } + if bandeiras & 8 != 0 { 2 } else if bandeiras & 0x40 != 0 { 4 } else if bandeiras & 0x80 != 0 { 8 } else { 0 };
            if bandeiras & 0x20 == 0 {
                saida.comandos = if bandeiras & 0x100 != 0 { u16_em(b, i)? } else { 0 };
                return Some(saida);
            }
        }
    }
    let lugares: BTreeMap<[u8; 4], (usize, usize, usize)> = (0..usize::from(u16_em(&b, 4)?)).map(|i| {
        let linha = 12 + 16 * i;
        Some((b.get(linha..linha + 4)?.try_into().ok()?, (linha, u32_em(&b, linha + 8)?, u32_em(&b, linha + 12)?)))
    }).collect::<Option<_>>()?;
    let lugar = |n: &[u8; 4]| lugares.get(n).map(|l| l.1);
    let (cabeca, linhas, medidas, avancos, loca) = (lugar(b"head")?, lugar(b"hhea")?, lugar(b"maxp")?, lugar(b"hmtx")?, lugar(b"loca")?);
    let quantos = usize::from(u16_em(&b, medidas + 4)?);
    let largo = u16_em(&b, cabeca + 50)? != 0;
    let em = |i: usize| if largo { u32_em(&b, loca + 4 * i) } else { Some(usize::from(u16_em(&b, loca + 2 * i)?) * 2) };
    let onde: Vec<(usize, usize)> = (0..quantos).map(|i| Some((em(i)?, em(i + 1)?))).collect::<Option<_>>()?;
    let glyf = lugares.get(b"glyf").and_then(|l| b.get(l.1..l.1 + l.2)).unwrap_or(&[]);
    let com_largura = usize::from(u16_em(&b, linhas + 34)?).max(1);
    let (mut caixa, mut maior, mut lados, mut limite) = (None::<[i32; 4]>, 0, [i32::MAX, i32::MAX, i32::MIN], [0u16; 8]);
    for g in 0..quantos {
        let avanco = i32::from(u16_em(&b, avancos + 4 * g.min(com_largura - 1))?);
        maior = maior.max(avanco);
        let glifo = glifo(glyf, &onde, g, 0)?;
        if onde[g].0 == onde[g].1 {
            continue;
        }
        let [x1, y1, x2, y2] = glifo.caixa;
        caixa = Some(caixa.map_or(glifo.caixa, |c| [c[0].min(x1), c[1].min(y1), c[2].max(x2), c[3].max(y2)]));
        // Quase sempre o desenho começa onde a caixa dele começa.
        lados = [lados[0].min(x1), lados[1].min(avanco - x2), lados[2].max(x2)];
        let (simples, composto) = if glifo.composto { ([0; 2], [glifo.pontos, glifo.contornos]) } else { ([glifo.pontos, glifo.contornos], [0; 2]) };
        let desta = [simples[0], simples[1], composto[0], composto[1], glifo.comandos, glifo.pecas, glifo.fundo, 0];
        limite.iter_mut().zip(desta).for_each(|(l, n)| *l = n.max(*l));
    }
    let mut por = |i: usize, n: i32| b[i..i + 2].copy_from_slice(&(n as u16).to_be_bytes());
    (0..4).zip(caixa.unwrap_or_default()).for_each(|(i, n)| por(cabeca + 36 + 2 * i, n));
    // Quando a letra foi feita e mudada.
    (20..36).step_by(2).for_each(|i| por(cabeca + i, 0));
    por(linhas + 10, maior);
    (0..3).zip(if caixa.is_some() { lados } else { [0; 3] }).for_each(|(i, n)| por(linhas + 12 + 2 * i, n));
    if lugares[b"maxp"].2 >= 32 {
        [6, 8, 10, 12, 26, 28, 30].into_iter().zip(limite).for_each(|(i, n)| por(medidas + i, i32::from(n)));
    }
    // As somas que conferem o arquivo.
    let soma = |b: &[u8]| b.chunks(4).fold(0u32, |s, p| s.wrapping_add(p.iter().fold(0, |n, c| n << 8 | u32::from(*c)) << (8 * (4 - p.len()))));
    b[cabeca + 8..cabeca + 12].fill(0);
    for (linha, de, tam) in lugares.values() {
        let s = soma(b.get(*de..de + tam)?);
        b[linha + 4..linha + 8].copy_from_slice(&s.to_be_bytes());
    }
    let inteira = 0xB1B0_AFBAu32.wrapping_sub(soma(&b));
    b[cabeca + 8..cabeca + 12].copy_from_slice(&inteira.to_be_bytes());
    Some(b)
}

fn recortar_cff(b: &[u8], mapa: &GlyphRemapper) -> Option<Vec<u8>> {
    let nova = recortar(b"OTTO", &[(*b"CFF ", b)], mapa)?;
    sem_nomes(tabelas(&nova)?.get(b"CFF ")?)
}

/// Um número do arquivo CFF, com um byte ou mais: onde está.
pub type Onde = std::ops::Range<usize>;

/// Os comandos de um dicionário do CFF: qual é, e onde estão os números dele.
pub fn dicionario_cff(b: &[u8], dentro: Onde) -> Option<Vec<(u16, Vec<Onde>, Onde)>> {
    let (mut i, mut comeco, mut numeros, mut saida) = (dentro.start, dentro.start, Vec::new(), Vec::new());
    while i < dentro.end {
        let largo = match b[i] {
            c @ 0..=27 => {
                let qual = if c == 12 { 0x0c00 | u16::from(*b.get(i + 1)?) } else { u16::from(c) };
                i += if c == 12 { 2 } else { 1 };
                saida.push((qual, std::mem::take(&mut numeros), comeco..i));
                comeco = i;
                continue;
            }
            28 => 3,
            29 => 5,
            // Um número com vírgula vai até a metade de byte que o fecha.
            30 => 2 + b.get(i + 1..)?.iter().position(|c| c & 15 == 15 || c >> 4 == 15)?,
            32..=246 => 1,
            247..=254 => 2,
            _ => return None,
        };
        numeros.push(i..i + largo);
        i += largo;
    }
    (i == dentro.end).then_some(saida)
}

/// Uma lista de pedaços do CFF, a partir de `i`: onde está cada um, e onde ela acaba.
pub fn lista_cff(b: &[u8], i: usize) -> Option<(Vec<Onde>, usize)> {
    let numero = |i: usize, largo: usize| Some(b.get(i..i + largo)?.iter().fold(0, |n, c| n << 8 | usize::from(*c)));
    let quantos = numero(i, 2)?;
    if quantos == 0 {
        return Some((Vec::new(), i + 2));
    }
    let largo = numero(i + 2, 1)?;
    let base = i + 2 + (quantos + 1) * largo;
    let lugares: Vec<usize> = (0..=quantos).map(|k| base.checked_add(numero(i + 3 + k * largo, largo)?)).collect::<Option<_>>()?;
    let fim = *lugares.last()?;
    (fim <= b.len() && lugares.is_sorted()).then(|| (lugares.windows(2).map(|p| p[0]..p[1]).collect(), fim))
}

/// Onde começa o primeiro pedaço da lista nova.
fn por_lista_cff(saida: &mut Vec<u8>, pedacos: &[&[u8]]) -> Option<usize> {
    saida.extend_from_slice(&u16::try_from(pedacos.len()).ok()?.to_be_bytes());
    if !pedacos.is_empty() {
        saida.push(2);
        let mut lugar = 1usize;
        saida.extend_from_slice(&[0, 1]);
        for p in pedacos {
            lugar += p.len();
            saida.extend_from_slice(&u16::try_from(lugar).ok()?.to_be_bytes());
        }
    }
    let primeiro = saida.len();
    pedacos.iter().for_each(|p| saida.extend_from_slice(p));
    Some(primeiro)
}

/// A letra traz por escrito o nome dela, o de quem a fez, e a caixa em que cabem todos os sinais, que contaria um que
/// saiu. Os nomes deixam de dizer qualquer coisa; a caixa vira uma em que cabe qualquer letra.
fn sem_nomes(b: &[u8]) -> Option<Vec<u8>> {
    const CAIXA: u16 = 5;
    const TABELA: u16 = 15;
    const PARTICULAR: u16 = 18;
    const DAS_FAMILIAS: u16 = 0x0c24;
    const NO_ARQUIVO: [u16; 5] = [TABELA, 16, 17, DAS_FAMILIAS, 0x0c25];

    let comeco = usize::from(*b.get(2)?);
    let (_, medidas_em) = lista_cff(b, comeco)?;
    let (medidas, textos_em) = lista_cff(b, medidas_em)?;
    let (textos, resto_em) = lista_cff(b, textos_em)?;
    let [dentro] = &medidas[..] else { return None };
    let mut novas = Vec::new();
    for (qual, numeros, inteiro) in dicionario_cff(b, dentro.clone())? {
        if qual == CAIXA {
            let valores: Vec<f64> = numeros.iter().map(|n| numero_cff(&b[n.clone()])).collect::<Option<_>>()?;
            for n in caixa_por_fora(&valores) {
                novas.push(29);
                novas.extend_from_slice(&(n as i32).to_be_bytes());
            }
            novas.push(CAIXA as u8);
        } else {
            novas.extend_from_slice(&b[inteiro]);
        }
    }
    let mut saida = b[..comeco].to_vec();
    por_lista_cff(&mut saida, &[b"Letra"])?;
    let novas_em = por_lista_cff(&mut saida, &[&novas])?;
    let textos: Vec<&[u8]> = textos.into_iter().map(|onde| match &b[onde] {
        t @ (b"Adobe" | b"Identity") => t,
        _ => b"-",
    }).collect();
    por_lista_cff(&mut saida, &textos)?;
    let andou = saida.len() as i32 - resto_em as i32;
    saida.extend_from_slice(&b[resto_em..]);

    // O que vem depois mudou de lugar, e o arquivo diz os lugares em números.
    let mudar = |saida: &mut [u8], onde: &Onde| {
        let [29, n @ ..] = &mut saida[onde.clone()] else { return None };
        let lugar = i32::from_be_bytes((&*n).try_into().ok()?).checked_add(andou)?;
        n.copy_from_slice(&lugar.to_be_bytes());
        usize::try_from(lugar).ok()
    };
    let particular = |saida: &mut [u8], onde: Onde| {
        for (_, numeros, _) in dicionario_cff(saida, onde)?.iter().filter(|c| c.0 == PARTICULAR) {
            mudar(saida, numeros.get(1)?)?;
        }
        Some(())
    };
    let dentro = novas_em..novas_em + novas.len();
    for (qual, numeros, _) in dicionario_cff(&saida, dentro.clone())? {
        // Até 2, é uma tabela de sempre, e não um lugar.
        if !NO_ARQUIVO.contains(&qual) || numero_cff(&saida[numeros.first()?.clone()])? <= 2.0 {
            continue;
        }
        let lugar = mudar(&mut saida, &numeros[0])?;
        if qual == DAS_FAMILIAS {
            for familia in lista_cff(&saida, lugar)?.0 {
                particular(&mut saida, familia)?;
            }
        }
    }
    particular(&mut saida, dentro)?;
    Some(saida)
}

pub fn numero_cff(b: &[u8]) -> Option<f64> {
    let inteiro = |n: i32| Some(f64::from(n));
    match *b {
        [c @ 32..=246] => inteiro(i32::from(c) - 139),
        [c @ 247..=250, d] => inteiro((i32::from(c) - 247) * 256 + i32::from(d) + 108),
        [c @ 251..=254, d] => inteiro(-(i32::from(c) - 251) * 256 - i32::from(d) - 108),
        [28, c, d] => inteiro(i32::from(i16::from_be_bytes([c, d]))),
        [29, c, d, e, f] => inteiro(i32::from_be_bytes([c, d, e, f])),
        [30, ref metades @ ..] => {
            let texto: String = metades.iter().flat_map(|c| [c >> 4, c & 15]).take_while(|m| *m != 15).map(|m| match m {
                0..=9 => ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"][usize::from(m)],
                10 => ".",
                11 => "e",
                12 => "e-",
                14 => "-",
                _ => "?",
            }).collect();
            texto.parse().ok()
        }
        _ => None,
    }
}

/// Uma caixa em que cabe qualquer letra comum. A de cada letra contaria um sinal que saiu.
pub fn caixa_por_fora(c: &[f64]) -> Vec<f64> {
    const DE_SEMPRE: [f64; 4] = [-1000.0, -1000.0, 2000.0, 2000.0];
    DE_SEMPRE.iter().enumerate().map(|(i, sempre)| {
        let n = c.get(i).copied().unwrap_or(0.0) / 1000.0;
        if i < 2 { sempre.min(n.floor() * 1000.0) } else { sempre.max(n.ceil() * 1000.0) }
    }).collect()
}

struct Oficio<'a, E> {
    pdf: &'a Inteiro,
    letra: &'a Letra,
    usados: &'a [u32],
    ordem: usize,
    calada: bool,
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
        let limpo = if self.calada { b"Letra" } else { match velho.iter().position(|b| *b == b'+') {
            Some(6) => &velho[7..],
            _ => velho,
        }};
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
        for media in ["AvgWidth", "MaxWidth"] {
            d.remove(media.as_bytes());
        }
        let caixa = caixa_por_fora(&numeros(self.pdf, m.get(b"FontBBox").ok()));
        d.set("FontBBox", Object::Array(caixa.into_iter().map(Object::Real).collect()));
        d.set("FontName", Object::Name(self.nome_novo(m, "FontName")));
        let id = self.por(arquivo);
        d.set(chave, id);
        self.por(d)
    }

    /// O texto de cada código, para copiar e procurar.
    fn textos(&self) -> BTreeMap<u32, Vec<u16>> {
        self.usados.iter().filter_map(|c| Some((*c, self.letra.texto(*c)?.to_vec()))).collect()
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
        let textos = self.textos();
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
                t.glyph_name(ttf_parser::GlyphId(0))?;
                self.usados.iter().map(|c| {
                    let do_nome = std::str::from_utf8(&nomes[*c as usize & 255]).ok().filter(|n| !n.is_empty()).and_then(|n| t.glyph_index_by_name(n));
                    do_nome.or_else(|| t.glyph_index(*c as u8)).map_or(0, |g| g.0)
                }).collect()
            }
            Arquivo::Type1(_) => return None,
        };
        let base = self.nome_novo(f, "BaseFont");
        let textos = self.textos();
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
        let mut chamados = BTreeSet::new();
        for (i, c) in self.usados.iter().enumerate() {
            let novo = format!("g{}", i + 1).into_bytes();
            if let Ok(o) = desenhos.get(&nomes[*c as usize & 255]) {
                chamados.extend(enxuto::chamados(&aberto(pdf, pdf.seguir(o)?.as_stream().ok()?)?)?);
                novos.set(novo.clone(), o.clone());
            }
            lista.push(Object::Name(novo));
        }
        let mut d = f.clone();
        d.set("CharProcs", novos);
        // Uma letra pode ser uma foto por sinal, e as fotos ficam aqui.
        let mut recursos = pdf.dicionario(f, "Resources").cloned().unwrap_or_default();
        for (_, grupo) in recursos.iter_mut() {
            let mut so_os_usados = pdf.seguir(grupo)?.as_dict().ok()?.clone();
            for nome in so_os_usados.iter().map(|(n, _)| n.clone()).collect::<Vec<_>>() {
                if !chamados.contains(&nome) {
                    so_os_usados.remove(&nome);
                }
            }
            *grupo = so_os_usados.into();
        }
        d.set("Resources", recursos);
        d.set("Encoding", tabela_nova(lista));
        d.remove(b"FontDescriptor");
        let escala = numeros(pdf, f.get(b"FontMatrix").ok()).first().map(|a| 1.0 / a)?;
        // Quatro zeros: "não se sabe". A caixa contaria um sinal que saiu.
        d.set("FontBBox", vec![Object::Integer(0); 4]);
        self.por_larguras(&mut d, &codigos, escala);
        let textos = self.textos();
        self.por_textos(&mut d, &textos, &codigos, 1);
        Some(Nova { largo: 1, codigos, objeto: d.into(), outros: std::mem::take(&mut self.outros) })
    }

    fn tipo1(&mut self, f: &Dictionary, m: &Dictionary, s: &Stream) -> Option<Nova> {
        let lido = tipo1::Tipo1::ler(&s.content)?;
        let nomes = nomes_da_letra(self.pdf, f);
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
        let textos = self.textos();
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
            let enfeites = nome(pdf, f, "BaseFont") == b"ZapfDingbats";
            let mut lista = vec![Object::Integer(33)];
            for c in self.usados {
                // Só um nome conhecido, e sem o que vem depois do ponto, que pode ser um número na ordem do texto.
                let n = std::str::from_utf8(&nomes[*c as usize & 255]).ok()?.split('.').next()?;
                let de_enfeite = enfeites && n.strip_prefix('a').is_some_and(|c| c.len() <= 3 && c.bytes().all(|b| b.is_ascii_digit()));
                if !de_enfeite {
                    unicode_do_nome(n)?;
                }
                lista.push(Object::Name(n.as_bytes().to_vec()));
            }
            let mut tabela = e.clone();
            tabela.set("Differences", lista);
            d.set("Encoding", tabela);
            if com_larguras {
                self.por_larguras(&mut d, &codigos, 1000.0);
            }
            let textos = self.textos();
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
        if let Some(m) = &self.letra.textos {
            let textos = m.letras.iter().filter(|(c, _)| self.usados.contains(c)).map(|(c, t)| (*c, t.clone())).collect();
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
pub struct NoTrueType<'a> {
    /// (3, 1): por Unicode; (3, 0): a dos símbolos; (1, 0): a do Macintosh.
    pub unicode: Option<cmap::Subtable<'a>>,
    pub simbolos: Option<cmap::Subtable<'a>>,
    macintosh: Option<cmap::Subtable<'a>>,
    sem_tabela: bool,
    nomes: Option<post::Table<'a>>,
}

impl<'a> NoTrueType<'a> {
    pub fn novo(t: &BTreeMap<[u8; 4], &'a [u8]>) -> Self {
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

    pub fn desenho(&self, codigo: u32, nome: &[u8], pelo_nome: bool) -> u16 {
        let nome = std::str::from_utf8(nome).unwrap_or_default();
        if self.sem_tabela {
            return codigo as u16;
        }
        let do_nome = || self.pelo_nome(nome);
        let do_codigo = || self.pelo_codigo(codigo).or_else(|| em(&self.unicode, codigo));
        (if pelo_nome && !nome.is_empty() { do_nome().or_else(do_codigo) } else { do_codigo().or_else(do_nome) }).unwrap_or(0)
    }

    pub fn pelo_nome(&self, nome: &str) -> Option<u16> {
        let c = unicode_do_nome(nome)?;
        em(&self.unicode, c.into()).or_else(|| em(&self.macintosh, do_macintosh(nome)?)).or_else(|| Some(self.nomes.as_ref()?.glyph_index_by_name(nome)?.0).filter(|g| *g != 0))
    }

    pub fn pela_letra(&self, c: char) -> Option<u16> {
        em(&self.unicode, c.into())
    }

    /// Só pelas tabelas em que o código é o próprio número: a dos símbolos e a do Macintosh.
    pub fn pelo_codigo(&self, codigo: u32) -> Option<u16> {
        [0xf000, 0, 0xf100, 0xf200].iter().find_map(|p| em(&self.simbolos, p + codigo)).or_else(|| em(&self.macintosh, codigo))
    }
}

fn em(t: &Option<cmap::Subtable>, c: u32) -> Option<u16> {
    t.as_ref().and_then(|t| t.glyph_index(c)).map(|g| g.0).filter(|g| *g != 0)
}

/// O código deste sinal na tabela do Macintosh.
fn do_macintosh(sinal: &str) -> Option<u32> {
    super::letra::codigo_na_tabela("MacRomanEncoding", sinal)
}
