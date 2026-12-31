//! Anda por tudo o que se desenha numa página, dentro das formas, dos padrões e das letras desenhadas, e das aparências
//! das anotações: que cores, que letras e que figuras se usam de verdade. Quem converte também anda por aqui, para saber
//! que códigos de cada letra aparecem.

use super::bruto::{defeito, Bruto};
use super::objetos::em_utf8;
use super::ordens::{jeito, Jeito};
use super::resto::acao;
use super::{letras, tipos, Olhar};
use crate::cobrir::desenho::{comandos, separa, Comando, Valor};
use crate::cobrir::limpo::{aberto, nome, numeros, MAIOR_ABERTO};
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, Stream};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

const COMANDOS: &str = " b B b* B* BDC BMC BT BX c cm CS cs d d0 d1 Do DP EMC ET EX f F f* G g gs h i j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y ' \" BI ";
const MISTURAS: [&[u8]; 17] = [
    b"Normal", b"Compatible", b"Multiply", b"Screen", b"Overlay", b"Darken", b"Lighten", b"ColorDodge", b"ColorBurn", b"HardLight", b"SoftLight", b"Difference", b"Exclusion",
    b"Hue", b"Saturation", b"Color", b"Luminosity",
];
const INTENCOES: [&[u8]; 4] = [b"RelativeColorimetric", b"AbsoluteColorimetric", b"Perceptual", b"Saturation"];
const FUNDO: usize = 24;

pub fn e_mistura(n: &[u8]) -> bool {
    MISTURAS.contains(&n)
}

pub fn e_intencao(n: &[u8]) -> bool {
    INTENCOES.contains(&n)
}

/// Uma figura escrita no meio do desenho em que há um "EI" antes do fim: há leitor que para nele.
pub fn parece_acabar(figura: &[u8]) -> bool {
    figura.windows(4).any(|j| separa(j[0]) && &j[1..3] == b"EI" && separa(j[3])) || figura.starts_with(b"EI")
}

pub fn e_comando(n: &[u8]) -> bool {
    std::str::from_utf8(n).is_ok_and(|n| COMANDOS.contains(&format!(" {n} ")))
}

/// Como uma letra se usa no arquivo.
#[derive(Default, Clone)]
pub struct Uso {
    /// Escreveu alguma coisa à vista, ainda que um texto vazio.
    pub visivel: bool,
    pub codigos: BTreeSet<u32>,
    /// Os que só aparecem no texto sem tinta de um PDF escaneado.
    pub escondidos: BTreeSet<u32>,
    /// Sobrou meio código no fim de um texto.
    pub quebrado: bool,
    pub paginas: BTreeSet<usize>,
    pub na_anotacao: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Cor {
    /// O preto com que toda página começa.
    Inicial,
    /// Uma tinta de impressora que diz de que perfil é.
    Tinta,
    Outra,
}

#[derive(Clone)]
struct Estado<'a> {
    letra: Option<&'a Dictionary>,
    modo: i64,
    /// A tinta por cima da tinta: ao pintar, ao traçar, e de que jeito.
    sobre: [bool; 2],
    opm: i64,
    cores: [Cor; 2],
}

#[derive(Clone, Copy)]
struct Lugar<'a> {
    recursos: Option<&'a Dictionary>,
    /// Os de quem chamou: usar daqui o que falta ali é defeito.
    de_fora: Option<&'a Dictionary>,
    /// Os da página, onde os leitores ainda procuram no fim.
    da_pagina: Option<&'a Dictionary>,
    /// De quem é este desenho: onde está o dicionário da página, da forma ou da letra.
    quem: usize,
    fundo: usize,
}

pub struct Desenhos<'a, 'o> {
    pdf: &'a Inteiro,
    pub o: &'o mut Olhar,
    /// A cor do perfil de saída do arquivo: "RGB ", "CMYK" ou "GRAY".
    saida: Option<[u8; 4]>,
    pub letras: BTreeMap<usize, (&'a Dictionary, Uso)>,
    /// O que cada desenho usa e só existe em quem o chamou: de quem, o grupo, o nome e o que é.
    pub emprestados: Vec<(usize, String, Vec<u8>, &'a Object)>,
    vistos: HashSet<(usize, usize, usize, usize, i64, [bool; 2])>,
    especiais: HashMap<Vec<u8>, &'a [Object]>,
    cores_vistas: HashSet<(usize, Option<usize>, Option<usize>)>,
    transparente: bool,
    /// Letra desenhada, código e largura dita: o desenho tem de dizer a mesma.
    larguras: HashSet<(usize, u32)>,
}

pub fn onde<T>(x: &T) -> usize {
    std::ptr::from_ref(x) as usize
}

pub fn perfil(pdf: &Inteiro, s: &Stream) -> Option<([u8; 4], [u8; 4])> {
    let b = aberto(pdf, s)?;
    let quatro = |i: usize| -> Option<[u8; 4]> { b.get(i..i + 4)?.try_into().ok() };
    let numero = |i: usize| quatro(i).map(|n| u32::from_be_bytes(n) as usize);
    // O índice do perfil: cada parte cabe dentro dele.
    let inteiro = numero(128).is_some_and(|n| n <= 1000 && (0..n).all(|k| matches!((numero(136 + 12 * k), numero(140 + 12 * k)), (Some(de), Some(t)) if de.saturating_add(t) <= b.len())));
    (inteiro && b[8] < 5 && &b[36..40] == b"acsp").then(|| Some((quatro(12)?, quatro(16)?)))?
}

/// O perfil de saída, que diz como as cores sem perfil aparecem. E as regras dele.
pub fn saida(o: &mut Olhar, pdf: &Inteiro, catalogo: &Dictionary) -> Option<[u8; 4]> {
    let Some(Object::Array(v)) = pdf.campo(catalogo, "OutputIntents") else { return None };
    let (mut cor, mut de_quem) = (None, None);
    for i in v.iter().filter_map(|i| pdf.seguir(i)?.as_dict().ok()) {
        o.se(nome(pdf, i, "S") == b"GTS_PDFX" && i.has(b"DestOutputProfileRef"), "6.2.3-3");
        let Some(Object::Stream(s)) = pdf.campo(i, "DestOutputProfile") else { continue };
        o.se(de_quem.is_some_and(|d| d != onde(s)), "6.2.3-2");
        de_quem = Some(onde(s));
        match perfil(pdf, s).filter(|(classe, cor)| matches!(classe, b"prtr" | b"mntr") && matches!(cor, b"RGB " | b"CMYK" | b"GRAY")) {
            Some((_, c)) if nome(pdf, i, "S") == b"GTS_PDFA1" => cor = Some(c),
            Some(_) => {}
            None => o.falta("6.2.3-1"),
        }
    }
    cor
}

impl<'a, 'o> Desenhos<'a, 'o> {
    pub fn novo(pdf: &'a Inteiro, catalogo: &'a Dictionary, o: &'o mut Olhar) -> Self {
        let saida = saida(o, pdf, catalogo);
        Self {
            pdf,
            o,
            saida,
            letras: BTreeMap::new(),
            emprestados: Vec::new(),
            vistos: HashSet::new(),
            especiais: HashMap::new(),
            cores_vistas: HashSet::new(),
            transparente: false,
            larguras: HashSet::new(),
        }
    }

    pub fn pagina(&mut self, i: usize) {
        let pdf = self.pdf;
        self.o.pagina = Some(i);
        let Some(p) = pdf.pagina(i) else { return self.o.falta("página") };
        self.o.se(nome(pdf, p, "Type") != b"Page" || p.get(b"Parent").and_then(Object::as_reference).is_err(), "página");
        self.transparente = false;
        // O mesmo desenho em duas páginas conta nas duas.
        self.vistos.clear();
        self.cores_vistas.clear();
        self.o.se(p.has(b"AA"), "6.5.2-2");
        self.o.se(p.has(b"PresSteps"), "6.10-2");
        for caixa in ["MediaBox", "CropBox", "BleedBox", "TrimBox", "ArtBox"] {
            let c = match caixa {
                "MediaBox" | "CropBox" => pdf.herdado(p, caixa),
                _ => pdf.campo(p, caixa),
            };
            if let Some(c) = c {
                let ruim = match numeros(pdf, Some(c))[..] {
                    [x1, y1, x2, y2] => [x2 - x1, y2 - y1].iter().any(|l| !(3.0..=14400.0).contains(&l.abs())),
                    _ => true,
                };
                self.o.se(ruim, "6.1.13-11");
            }
        }
        let proprios = pdf.dicionario(p, "Resources");
        let herdados = pdf.dicionario(p, "Parent").and_then(|m| pdf.herdado(m, "Resources")).and_then(|r| r.as_dict().ok());
        let grupo_com_cor = pdf.dicionario(p, "Group").and_then(|g| g.get(b"CS").ok()).inspect(|cs| self.cor(cs, proprios)).is_some();
        match conteudo(pdf, p) {
            Some(b) => {
                let lugar = Lugar { recursos: proprios, de_fora: herdados, da_pagina: proprios.or(herdados), quem: onde(p), fundo: 0 };
                self.andar(&b, lugar, &mut Estado { letra: None, modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Inicial; 2] }, None);
            }
            None => self.o.falta("desenho"),
        }
        self.o.na_anotacao = true;
        if let Some(Object::Array(v)) = pdf.campo(p, "Annots") {
            for a in v {
                if let Some(a) = pdf.seguir(a).and_then(|a| a.as_dict().ok()) {
                    self.anotacao(a, proprios.or(herdados));
                }
            }
        }
        self.o.na_anotacao = false;
        self.o.se(self.transparente && self.saida.is_none() && !grupo_com_cor, "6.2.10-2");
        self.o.pagina = None;
    }

    /// `da_pagina`: os recursos dela, que alguns leitores emprestam.
    fn anotacao(&mut self, a: &'a Dictionary, da_pagina: Option<&'a Dictionary>) {
        const TIPOS: [&[u8]; 22] = [
            b"Text", b"Link", b"FreeText", b"Line", b"Square", b"Circle", b"Polygon", b"PolyLine", b"Highlight", b"Underline", b"Squiggly", b"StrikeOut", b"Stamp", b"Caret", b"Ink",
            b"Popup", b"FileAttachment", b"Widget", b"PrinterMark", b"TrapNet", b"Watermark", b"Redact",
        ];
        let pdf = self.pdf;
        let tipo = nome(pdf, a, "Subtype");
        self.o.se(!TIPOS.contains(&tipo), "6.3.1-1");
        match pdf.campo(a, "F").and_then(|f| f.as_i64().ok()) {
            Some(f) => self.o.se(f & 4 == 0 || f & (1 | 2 | 32 | 256) != 0, "6.3.2-2"),
            None => self.o.se(tipo != b"Popup", "6.3.2-1"),
        }
        acao(self.o, pdf, a.get(b"A").ok());
        if let Some(aa) = pdf.dicionario(a, "AA") {
            aa.iter().for_each(|(_, x)| acao(self.o, pdf, Some(x)));
        }
        let campo = tipo == b"Widget";
        self.o.se(campo && (a.has(b"A") || a.has(b"AA")), "6.4.1-1");
        let botao = campo && pdf.herdado(a, "FT").and_then(|f| f.as_name().ok()) == Some(b"Btn");
        if let Some(c) = a.get(b"CA").ok().and_then(|c| pdf.seguir(c)).and_then(|c| c.as_float_f64().ok()) {
            self.transparente |= c != 1.0;
        }
        let Some(ap) = pdf.dicionario(a, "AP") else {
            let caixa = numeros(pdf, a.get(b"Rect").ok());
            let sem_tamanho = matches!(caixa[..], [x1, y1, x2, y2] if x1 == x2 && y1 == y2);
            return self.o.se(!sem_tamanho && tipo != b"Popup" && tipo != b"Link", "6.3.3-1");
        };
        self.o.se(ap.len() != 1 || !ap.has(b"N"), "6.3.3-2");
        let estados: Vec<&Object> = match pdf.campo(ap, "N") {
            Some(n @ Object::Stream(_)) => {
                self.o.se(botao, "6.3.3-3");
                vec![n]
            }
            Some(Object::Dictionary(d)) => {
                self.o.se(if botao { d.is_empty() } else { true }, if botao { "6.3.3-3" } else { "6.3.3-4" });
                d.iter().filter_map(|(_, n)| pdf.seguir(n)).collect()
            }
            _ => {
                self.o.se(ap.has(b"N"), "6.3.3-4");
                Vec::new()
            }
        };
        for n in estados {
            match n {
                Object::Stream(s) => {
                    let mut e = Estado { letra: None, modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Inicial; 2] };
                    self.forma(s, Lugar { recursos: None, de_fora: da_pagina, da_pagina, quem: 0, fundo: 1 }, &mut e);
                }
                _ => self.o.falta("6.3.3-4"),
            }
        }
    }

    /// Procura um recurso onde devia estar e, se não está, onde não devia.
    fn recurso(&mut self, l: Lugar<'a>, grupo: &str, n: &[u8]) -> Option<&'a Object> {
        let pdf = self.pdf;
        // Um número onde devia estar uma letra é o mesmo que nada.
        let serve = |o: &Object| match grupo {
            "Font" | "ExtGState" => matches!(o, Object::Dictionary(_)),
            "XObject" => matches!(o, Object::Stream(_)),
            "Pattern" | "Shading" => matches!(o, Object::Dictionary(_) | Object::Stream(_)),
            "ColorSpace" => matches!(o, Object::Name(_) | Object::Array(_)),
            _ => true,
        };
        let em = |r: Option<&'a Dictionary>| pdf.dicionario(r?, grupo)?.get(n).ok().filter(|o| pdf.seguir(o).is_some_and(serve));
        em(l.recursos).or_else(|| {
            let achado = em(l.de_fora).or_else(|| em(l.da_pagina))?;
            self.o.falta("6.2.2-2");
            self.emprestados.push((l.quem, grupo.into(), n.to_vec(), achado));
            Some(achado)
        })
    }

    /// `glifo`: a largura que a letra diz que este desenho tem, e a escala dela.
    fn andar(&mut self, b: &[u8], l: Lugar<'a>, e: &mut Estado<'a>, glifo: Option<(f64, f64)>) {
        if l.fundo > FUNDO {
            return self.o.falta("desenho");
        }
        let mut guardados: Vec<Estado<'a>> = Vec::new();
        for (i, c) in comandos(b).enumerate() {
            let Ok(c) = c else {
                // O defeito pode ser um número que nenhum leitor aceita.
                Bruto { b, i: 0 }.filter_map(|p| defeito(&p)).for_each(|r| self.o.falta(r));
                return self.o.falta("desenho");
            };
            if c.figura.is_none() {
                Bruto { b: c.escrito, i: 0 }.filter_map(|p| defeito(&p)).for_each(|r| self.o.falta(r));
            }
            // O que o desenho de uma letra diz primeiro é quanto ela anda.
            self.o.se(i == 0 && glifo.is_some() && !matches!(c.nome, b"d0" | b"d1"), "6.2.11.5-1");
            self.comando(&c, l, e, &mut guardados, glifo);
        }
    }

    fn comando(&mut self, c: &Comando, l: Lugar<'a>, e: &mut Estado<'a>, guardados: &mut Vec<Estado<'a>>, glifo: Option<(f64, f64)>) {
        self.o.se(c.comentado || c.figura.is_some_and(parece_acabar) || !matches!(jeito(c), Jeito::Bom), "ordem");
        let n0 = || c.valores.last().and_then(Valor::nome).unwrap_or_default();
        match c.nome {
            b"q" => {
                guardados.push(e.clone());
                self.o.se(guardados.len() > 28, "6.1.13-8");
            }
            b"Q" => {
                if let Some(g) = guardados.pop() {
                    *e = g;
                }
            }
            b"gs" => {
                if let Some(Object::Dictionary(d)) = self.recurso(l, "ExtGState", n0()).and_then(|o| self.pdf.seguir(o)) {
                    self.estado(d, l, e);
                }
            }
            // O que se marca pode ser uma camada, que se procura pelo nome.
            b"BDC" | b"DP" => {
                if let [_, Valor::Nome(n)] = &c.valores[..] {
                    self.recurso(l, "Properties", n);
                }
            }
            b"g" | b"G" => self.pura(b"DeviceGray", c.nome == b"g", l, e),
            b"rg" | b"RG" => self.pura(b"DeviceRGB", c.nome == b"rg", l, e),
            b"k" | b"K" => self.pura(b"DeviceCMYK", c.nome == b"k", l, e),
            b"cs" | b"CS" => {
                let (n, enche) = (n0(), c.nome == b"cs");
                if matches!(n, b"DeviceGray" | b"DeviceRGB" | b"DeviceCMYK") {
                    self.pura(n, enche, l, e);
                } else if n == b"Pattern" {
                    e.cores[usize::from(!enche)] = Cor::Outra;
                } else if let Some(cs) = self.recurso(l, "ColorSpace", n) {
                    self.cor(cs, l.recursos);
                    e.cores[usize::from(!enche)] = if self.e_tinta(cs) { Cor::Tinta } else { Cor::Outra };
                    self.sobre(e, !enche);
                }
            }
            b"scn" | b"SCN" => {
                if let Some(Valor::Nome(n)) = c.valores.last() {
                    if let Some(p) = self.recurso(l, "Pattern", n) {
                        self.padrao(p, l);
                    }
                }
            }
            b"sh" => {
                if let Some(s) = self.recurso(l, "Shading", n0()) {
                    self.degrade(s, l, l.recursos);
                }
            }
            b"Do" => {
                if let Some(Object::Stream(s)) = self.recurso(l, "XObject", n0()).and_then(|o| self.pdf.seguir(o)) {
                    match nome(self.pdf, &s.dict, "Subtype") {
                        b"Image" => self.figura(s, l, e),
                        b"Form" => self.forma(s, l, &mut e.clone()),
                        _ => self.o.falta("6.2.9-3"),
                    }
                }
            }
            b"BI" => self.figura_no_meio(c, l, e),
            b"ri" => self.o.se(!e_intencao(n0()), "6.2.6-1"),
            b"Tf" => {
                if let [Valor::Nome(n), _] = &c.valores[..] {
                    if let Some(f) = self.recurso(l, "Font", n) {
                        e.letra = self.pdf.seguir(f).and_then(|f| f.as_dict().ok());
                    }
                }
            }
            b"Tr" => e.modo = c.valores.last().and_then(Valor::numero).unwrap_or(0.0) as i64,
            b"Tj" | b"'" | b"\"" => {
                if let Some(Valor::Texto(t)) = c.valores.last() {
                    self.texto(t, l, e);
                }
            }
            b"TJ" => {
                if let Some(Valor::Lista(v)) = c.valores.last() {
                    for v in v {
                        if let Valor::Texto(t) = v {
                            self.texto(t, l, e);
                        }
                    }
                }
            }
            b"f" | b"F" | b"f*" => self.pintar(e, &[0]),
            b"S" | b"s" => self.pintar(e, &[1]),
            b"b" | b"B" | b"b*" | b"B*" => self.pintar(e, &[0, 1]),
            b"d0" | b"d1" => {
                if let Some((dita, escala)) = glifo {
                    let w = c.valores.first().and_then(Valor::numero).unwrap_or(f64::MAX);
                    self.o.se((w - dita).abs() * escala.max(1.0) > 1.001, "6.2.11.5-1");
                }
            }
            n => self.o.se(!e_comando(n), "6.2.2-1"),
        }
    }

    fn estado(&mut self, d: &'a Dictionary, l: Lugar<'a>, e: &mut Estado<'a>) {
        let pdf = self.pdf;
        self.o.se(tipos::trocados(pdf, d, true).next().is_some(), "tipo");
        self.o.se(d.has(b"TR"), "6.2.5-1");
        self.o.se(d.has(b"TR2") && nome(pdf, d, "TR2") != b"Default", "6.2.5-2");
        self.o.se(d.has(b"HTP"), "6.2.5-3");
        match pdf.campo(d, "HT") {
            None => {}
            Some(Object::Name(n)) if n == b"Default" => {}
            Some(Object::Dictionary(h)) => {
                self.o.se(pdf.campo(h, "HalftoneType").and_then(|t| t.as_i64().ok()) != Some(1), "6.2.5-4");
                self.o.se(h.has(b"HalftoneName"), "6.2.5-5");
                self.o.se(h.has(b"TransferFunction"), "6.2.5-6");
            }
            // As outras tramas, só de gráfica, ficam de fora.
            Some(_) => self.o.falta("6.2.5-4"),
        }
        self.o.se(d.has(b"RI") && !e_intencao(nome(pdf, d, "RI")), "6.2.6-1");
        match pdf.campo(d, "BM") {
            None => {}
            Some(Object::Name(n)) => {
                self.o.se(!e_mistura(n), "6.2.10-1");
                self.transparente |= n != b"Normal" && n != b"Compatible";
            }
            Some(Object::Array(v)) => {
                self.o.se(v.is_empty() || !v.iter().all(|n| pdf.seguir(n).and_then(|n| n.as_name().ok()).is_some_and(e_mistura)), "6.2.10-1");
                self.transparente = true;
            }
            Some(_) => self.o.falta("6.2.10-1"),
        }
        for k in ["ca", "CA"] {
            self.transparente |= pdf.campo(d, k).and_then(|n| n.as_float_f64().ok()).is_some_and(|n| n != 1.0);
        }
        if let Some(m) = pdf.dicionario(d, "SMask") {
            self.transparente = true;
            if let Some(Object::Stream(g)) = pdf.campo(m, "G") {
                self.forma(g, Lugar { fundo: l.fundo + 1, ..l }, &mut Estado { letra: None, modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Outra; 2] });
            }
        }
        if let Some(Object::Array(v)) = pdf.campo(d, "Font") {
            e.letra = v.first().and_then(|f| pdf.seguir(f)?.as_dict().ok()).or(e.letra);
        }
        let logico = |k: &str| pdf.campo(d, k).and_then(|o| o.as_bool().ok());
        if let Some(v) = logico("OP") {
            e.sobre = [logico("op").unwrap_or(v), v];
        } else if let Some(v) = logico("op") {
            e.sobre[0] = v;
        }
        if let Some(v) = pdf.campo(d, "OPM").and_then(|o| o.as_i64().ok()) {
            e.opm = v;
        }
        self.sobre(e, false);
        self.sobre(e, true);
    }

    fn sobre(&mut self, e: &Estado, traca: bool) {
        let i = usize::from(traca);
        self.o.se(e.cores[i] == Cor::Tinta && e.sobre[i] && e.opm == 1, "6.2.4.2-2");
    }

    /// Uma cor pedida só pelo jeito da tinta. Serve o perfil de saída, ou um padrão nos recursos.
    fn pura(&mut self, n: &[u8], enche: bool, l: Lugar<'a>, e: &mut Estado<'a>) {
        let padrao = self.padrao_de(n, l.recursos);
        self.device(n, l.recursos);
        e.cores[usize::from(!enche)] = if padrao.is_some_and(|p| self.e_tinta(p)) { Cor::Tinta } else { Cor::Outra };
        self.sobre(e, !enche);
    }

    fn padrao_de(&self, n: &[u8], recursos: Option<&'a Dictionary>) -> Option<&'a Object> {
        let chave: &[u8] = match n {
            b"DeviceGray" => b"DefaultGray",
            b"DeviceRGB" => b"DefaultRGB",
            _ => b"DefaultCMYK",
        };
        self.pdf.dicionario(recursos?, "ColorSpace")?.get(chave).ok()
    }

    fn device(&mut self, n: &[u8], recursos: Option<&'a Dictionary>) {
        if let Some(p) = self.padrao_de(n, recursos) {
            // Um padrão que é ele mesmo uma cor sem perfil não resolve nada.
            if !matches!(self.pdf.seguir(p), Some(Object::Name(_))) {
                return self.cor(p, None);
            }
        }
        let (serve, regra) = match n {
            b"DeviceGray" => (self.saida.is_some(), "6.2.4.3-4"),
            b"DeviceRGB" => (self.saida == Some(*b"RGB "), "6.2.4.3-2"),
            _ => (self.saida == Some(*b"CMYK"), "6.2.4.3-3"),
        };
        self.o.se(!serve, regra);
    }

    fn e_tinta(&self, cs: &Object) -> bool {
        let Some(Object::Array(v)) = self.pdf.seguir(cs) else { return false };
        match &v[..] {
            [Object::Name(n), s, ..] if n == b"ICCBased" => matches!(self.pdf.seguir(s), Some(Object::Stream(s)) if perfil(self.pdf, s).is_some_and(|p| &p.1 == b"CMYK")),
            _ => false,
        }
    }

    fn pintar(&mut self, e: &Estado<'a>, quais: &[usize]) {
        for i in quais {
            self.o.se(e.cores[*i] == Cor::Inicial && self.saida.is_none(), "6.2.4.3-4");
            self.sobre(e, *i == 1);
        }
    }

    /// Um espaço de cor, por dentro.
    pub fn cor(&mut self, cs: &'a Object, recursos: Option<&'a Dictionary>) {
        if !self.cores_vistas.insert((onde(cs), recursos.map(onde), self.o.pagina)) {
            return;
        }
        let pdf = self.pdf;
        let v = match pdf.seguir(cs) {
            Some(Object::Name(n)) if matches!(&n[..], b"DeviceGray" | b"DeviceRGB" | b"DeviceCMYK") => return self.device(n, recursos),
            Some(Object::Name(n)) if n == b"Pattern" => return,
            Some(Object::Array(v)) => v,
            _ => return self.o.falta("cor"),
        };
        let familia = v.first().and_then(|n| pdf.seguir(n)).and_then(|n| n.as_name().ok()).unwrap_or_default();
        match (familia, v.get(1..).unwrap_or_default()) {
            (n @ (b"DeviceGray" | b"DeviceRGB" | b"DeviceCMYK"), []) => self.device(n, recursos),
            (b"CalGray" | b"CalRGB" | b"Lab", [d]) => self.o.se(!matches!(pdf.seguir(d), Some(Object::Dictionary(_))), "cor"),
            (b"Pattern", []) => {}
            (b"Pattern", [base]) | (b"Indexed", [base, _, _]) => self.cor(base, recursos),
            (b"ICCBased", [s, ..]) => {
                let bom = matches!(pdf.seguir(s), Some(Object::Stream(s)) if perfil(pdf, s).is_some_and(|(classe, cor)| {
                    matches!(&classe, b"prtr" | b"mntr" | b"scnr" | b"spac") && matches!(&cor, b"RGB " | b"CMYK" | b"GRAY" | b"Lab ")
                }));
                self.o.se(!bom, "6.2.4.2-1");
            }
            (b"Separation", [_, alternativa, _]) => {
                self.especial(v);
                self.cor(alternativa, recursos);
            }
            (b"DeviceN", [nomes, alternativa, _, resto @ ..]) => {
                let nomes: Vec<&[u8]> = match pdf.seguir(nomes) {
                    Some(Object::Array(v)) => v.iter().filter_map(|n| pdf.seguir(n)?.as_name().ok()).collect(),
                    _ => Vec::new(),
                };
                self.o.se(nomes.len() > 32, "6.1.13-9");
                self.o.se(nomes.iter().any(|n| !em_utf8(n)), "6.1.8-1");
                let mais = resto.first().and_then(|d| pdf.seguir(d)).and_then(|d| d.as_dict().ok());
                let explicadas = mais.and_then(|d| pdf.dicionario(d, "Colorants"));
                let faltam = nomes.iter().any(|n| !matches!(*n, b"Cyan" | b"Magenta" | b"Yellow" | b"Black" | b"None") && !explicadas.is_some_and(|d| d.has(n)));
                self.o.se(nomes.is_empty() || faltam, "6.2.4.4-1");
                for (_, c) in explicadas.into_iter().flatten() {
                    self.cor(c, recursos);
                }
                if let Some(p) = mais.and_then(|d| pdf.dicionario(d, "Process")).and_then(|p| p.get(b"ColorSpace").ok()) {
                    self.cor(p, recursos);
                }
                self.cor(alternativa, recursos);
            }
            _ => self.o.falta("cor"),
        }
    }

    /// A mesma tinta especial tem de ser igual no arquivo inteiro.
    fn especial(&mut self, v: &'a [Object]) {
        let n = self.pdf.seguir(&v[1]).and_then(|n| n.as_name().ok()).unwrap_or_default();
        self.o.se(!em_utf8(n), "6.1.8-1");
        let primeira = *self.especiais.entry(n.to_vec()).or_insert(v);
        let igual = iguais(self.pdf, &primeira[2], &v[2], 0) && iguais(self.pdf, &primeira[3], &v[3], 0);
        self.o.se(!igual, "6.2.4.4-2");
    }

    fn padrao(&mut self, p: &'a Object, l: Lugar<'a>) {
        let pdf = self.pdf;
        match pdf.seguir(p) {
            Some(Object::Stream(s)) => {
                if self.ja_viu(onde(s), l, 0, [false; 2], None) {
                    return;
                }
                let dentro = Lugar { recursos: pdf.dicionario(&s.dict, "Resources"), de_fora: l.recursos.or(l.de_fora), da_pagina: l.da_pagina, quem: onde(&s.dict), fundo: l.fundo + 1 };
                match aberto(pdf, s) {
                    Some(b) => self.andar(&b, dentro, &mut Estado { letra: None, modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Inicial; 2] }, None),
                    None => self.o.falta("desenho"),
                }
            }
            Some(Object::Dictionary(d)) => {
                if let Ok(s) = d.get(b"Shading") {
                    self.degrade(s, l, None);
                }
                if let Some(g) = pdf.dicionario(d, "ExtGState") {
                    self.estado(g, l, &mut Estado { letra: None, modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Outra; 2] });
                }
            }
            _ => {}
        }
    }

    /// `recursos`: onde estão as cores que valem no lugar das sem perfil. Num padrão, elas não valem.
    fn degrade(&mut self, s: &'a Object, l: Lugar<'a>, recursos: Option<&'a Dictionary>) {
        let d = match self.pdf.seguir(s) {
            Some(Object::Dictionary(d)) => d,
            Some(Object::Stream(s)) => &s.dict,
            _ => return,
        };
        match d.get(b"ColorSpace") {
            Ok(cs) => self.cor_com_nome(cs, l, recursos),
            Err(_) => self.o.falta("cor"),
        }
    }

    /// Numa figura e num degradê a cor pode ser o nome de um recurso.
    fn cor_com_nome(&mut self, cs: &'a Object, l: Lugar<'a>, recursos: Option<&'a Dictionary>) {
        match self.pdf.seguir(cs) {
            Some(Object::Name(n)) if !matches!(&n[..], b"DeviceGray" | b"DeviceRGB" | b"DeviceCMYK" | b"Pattern") => {
                if let Some(cs) = self.recurso(l, "ColorSpace", n) {
                    self.cor(cs, recursos);
                }
            }
            _ => self.cor(cs, recursos),
        }
    }

    fn ja_viu(&mut self, quem: usize, l: Lugar, modo: i64, sobre: [bool; 2], letra: Option<usize>) -> bool {
        !self.vistos.insert((quem, l.recursos.map_or(0, onde), l.da_pagina.map_or(0, onde), letra.unwrap_or(0), modo, sobre))
    }

    fn forma(&mut self, s: &'a Stream, l: Lugar<'a>, e: &mut Estado<'a>) {
        let pdf = self.pdf;
        let d = &s.dict;
        self.o.se(nome(pdf, d, "Subtype2") == b"PS" || d.has(b"PS") || d.has(b"OPI"), "6.2.9-1");
        self.o.se(d.has(b"Ref"), "6.2.9-2");
        if self.ja_viu(onde(s), l, e.modo, e.sobre, e.letra.map(onde)) {
            return;
        }
        let recursos = pdf.dicionario(d, "Resources");
        if let Some(g) = pdf.dicionario(d, "Group") {
            if nome(pdf, g, "S") == b"Transparency" {
                self.transparente = true;
            }
            if let Ok(cs) = g.get(b"CS") {
                self.cor(cs, recursos);
            }
        }
        match aberto(pdf, s) {
            Some(b) => self.andar(&b, Lugar { recursos, de_fora: l.recursos.or(l.de_fora), da_pagina: l.da_pagina, quem: onde(d), fundo: l.fundo + 1 }, e, None),
            None => self.o.falta("desenho"),
        }
    }

    fn figura(&mut self, s: &'a Stream, l: Lugar<'a>, e: &Estado<'a>) {
        let pdf = self.pdf;
        let d = &s.dict;
        let ligado = |d: &Dictionary, k: &str| matches!(pdf.campo(d, k), Some(Object::Boolean(true)));
        self.o.se(d.has(b"Alternates"), "6.2.8-1");
        self.o.se(d.has(b"OPI"), "6.2.8-2");
        self.o.se(ligado(d, "Interpolate"), "6.2.8-3");
        self.o.se(d.has(b"Intent") && !e_intencao(nome(pdf, d, "Intent")), "6.2.6-1");
        let bits = pdf.campo(d, "BitsPerComponent").and_then(|b| b.as_i64().ok());
        if ligado(d, "ImageMask") {
            self.o.se(!matches!(bits, None | Some(1)), "6.2.8-5");
            return self.pintar(e, &[0]);
        }
        self.o.se(!matches!(bits, None | Some(1 | 2 | 4 | 8 | 16)), "6.2.8-4");
        let jpx = matches!(pdf.campo(d, "Filter"), Some(f) if match f {
            Object::Array(v) => v.last().and_then(|f| pdf.seguir(f)).and_then(|f| f.as_name().ok()) == Some(b"JPXDecode"),
            f => f.as_name().ok() == Some(b"JPXDecode"),
        });
        match d.get(b"ColorSpace") {
            Ok(cs) => self.cor_com_nome(cs, l, l.recursos),
            Err(_) => self.o.se(!jpx, "cor"),
        }
        if jpx {
            self.jpx(&s.content, d.has(b"ColorSpace"), l);
            self.transparente |= pdf.campo(d, "SMaskInData").and_then(|n| n.as_i64().ok()).is_some_and(|n| n != 0);
        }
        for k in ["SMask", "Mask"] {
            if let Some(Object::Stream(m)) = pdf.campo(d, k) {
                self.transparente |= k == "SMask";
                self.o.se(k == "Mask" && !ligado(&m.dict, "ImageMask"), "6.2.8-5");
                if !std::ptr::eq(m, s) && l.fundo < FUNDO {
                    let e = Estado { cores: [Cor::Outra; 2], ..e.clone() };
                    self.figura(m, Lugar { fundo: l.fundo + 1, ..l }, &e);
                }
            }
        }
    }

    fn figura_no_meio(&mut self, c: &Comando, l: Lugar<'a>, e: &Estado<'a>) {
        let Some(Valor::Dicionario(d)) = c.valores.first() else { return };
        let campo = |k: &[u8]| d.iter().find(|(c, _)| c == k).map(|(_, v)| v);
        self.o.se(matches!(campo(b"Interpolate"), Some(Valor::Logico(true))), "6.2.8-3");
        self.o.se(campo(b"Intent").and_then(Valor::nome).is_some_and(|n| !e_intencao(n)), "6.2.6-1");
        let filtros: Vec<&[u8]> = match campo(b"Filter") {
            Some(Valor::Nome(n)) => vec![n],
            Some(Valor::Lista(v)) => v.iter().filter_map(Valor::nome).collect(),
            _ => Vec::new(),
        };
        const ACEITOS: [&[u8]; 12] = [b"ASCIIHexDecode", b"ASCII85Decode", b"FlateDecode", b"RunLengthDecode", b"CCITTFaxDecode", b"DCTDecode", b"AHx", b"A85", b"Fl", b"RL", b"CCF", b"DCT"];
        self.o.se(!filtros.iter().all(|f| ACEITOS.contains(f)), "6.1.10-1");
        if matches!(campo(b"ImageMask"), Some(Valor::Logico(true))) {
            return self.pintar(e, &[0]);
        }
        fn familia(n: &[u8]) -> &[u8] {
            match n {
                b"G" => b"DeviceGray",
                b"RGB" => b"DeviceRGB",
                b"CMYK" => b"DeviceCMYK",
                n => n,
            }
        }
        let mut cs = campo(b"ColorSpace");
        if let Some(Valor::Lista(v)) = cs {
            if matches!(v.first().and_then(Valor::nome), Some(b"I" | b"Indexed")) {
                cs = v.get(1);
            }
        }
        match cs {
            Some(Valor::Nome(n)) if familia(n).starts_with(b"Device") => self.device(familia(n), l.recursos),
            Some(Valor::Nome(n)) => match self.recurso(l, "ColorSpace", n) {
                Some(cs) => self.cor(cs, l.recursos),
                None => self.o.falta("cor"),
            },
            _ => self.o.falta("cor"),
        }
    }

    /// As regras das fotos em JPEG 2000 falam do que vai dentro delas.
    fn jpx(&mut self, b: &[u8], com_cor: bool, l: Lugar<'a>) {
        let (faltas, cor) = Jpx::conferir(b, com_cor);
        faltas.into_iter().for_each(|r| self.o.falta(r));
        if let Some(cor) = cor {
            self.device(cor, l.recursos);
        }
    }

    fn texto(&mut self, t: &[u8], l: Lugar<'a>, e: &Estado<'a>) {
        let pdf = self.pdf;
        match e.modo {
            0 | 4 => self.pintar(e, &[0]),
            1 | 5 => self.pintar(e, &[1]),
            2 | 6 => self.pintar(e, &[0, 1]),
            _ => {}
        }
        let Some(f) = e.letra else { return };
        let (pagina, na_anotacao) = (self.o.pagina, self.o.na_anotacao);
        let (_, uso) = self.letras.entry(onde(f)).or_insert_with(|| (f, Uso::default()));
        uso.paginas.extend(pagina);
        uso.na_anotacao |= na_anotacao;
        let largo = letras::largo(pdf, f);
        uso.quebrado |= !t.len().is_multiple_of(largo);
        let codigos = t.chunks(largo).map(|c| c.iter().fold(0u32, |n, b| n << 8 | u32::from(*b)));
        if e.modo == 3 {
            uso.escondidos.extend(codigos.clone());
        } else {
            uso.visivel = true;
            uso.codigos.extend(codigos.clone());
        }
        if nome(pdf, f, "Subtype") == b"Type3" {
            for c in codigos {
                self.desenhada(f, c, l, e);
            }
        }
    }

    fn desenhada(&mut self, f: &'a Dictionary, codigo: u32, l: Lugar<'a>, e: &Estado<'a>) {
        let pdf = self.pdf;
        let recursos = pdf.dicionario(f, "Resources");
        // Com os recursos dela mesma, o desenho é sempre igual.
        if recursos.is_some() && !self.larguras.insert((onde(f), codigo)) {
            return;
        }
        let nomes = crate::cobrir::letra::nomes_da_letra(pdf, f);
        let n = nomes.get(codigo as usize).cloned().unwrap_or_default();
        let Some(Object::Stream(s)) = pdf.dicionario(f, "CharProcs").and_then(|c| c.get(&n).ok()).and_then(|g| pdf.seguir(g)) else {
            return self.o.se(e.modo != 3, "6.2.11.4.1-2");
        };
        if self.ja_viu(onde(s), l, 0, [false; 2], Some(onde(f))) && recursos.is_none() {
            return;
        }
        let primeira = pdf.campo(f, "FirstChar").and_then(|n| n.as_i64().ok()).unwrap_or(0);
        let largura = usize::try_from(i64::from(codigo) - primeira).ok().and_then(|i| numeros(pdf, f.get(b"Widths").ok()).get(i).copied()).unwrap_or(0.0);
        let escala = numeros(pdf, f.get(b"FontMatrix").ok()).first().copied().unwrap_or(0.001).abs() * 1000.0;
        let dentro = Lugar { recursos, de_fora: l.recursos, da_pagina: l.da_pagina, quem: onde(f), fundo: l.fundo + 1 };
        // Um texto dentro do desenho, sem dizer com que letra, é com esta mesma.
        let mut novo = Estado { letra: Some(f), modo: 0, sobre: [false; 2], opm: 0, cores: [Cor::Outra; 2] };
        match aberto(pdf, s) {
            Some(b) => self.andar(&b, dentro, &mut novo, (e.modo != 3).then_some((largura, escala))),
            None => self.o.falta("desenho"),
        }
    }

    /// Depois de todas as páginas, as regras de cada letra, com o que se viu dela.
    pub fn letras(&mut self) {
        for (f, uso) in std::mem::take(&mut self.letras).into_values() {
            let mut regras = BTreeSet::new();
            letras::conferir(self.pdf, f, &uso, &mut regras);
            self.o.na_anotacao = uso.na_anotacao;
            for p in &uso.paginas {
                self.o.pagina = Some(*p);
                regras.iter().for_each(|r| self.o.falta(r));
            }
        }
        self.o.pagina = None;
        self.o.na_anotacao = false;
    }
}

/// O conteúdo da página, com os pedaços separados por uma linha.
pub fn conteudo(pdf: &Inteiro, p: &Dictionary) -> Option<Vec<u8>> {
    let pedacos: Vec<&Object> = match pdf.campo(p, "Contents") {
        None => return Some(Vec::new()),
        Some(Object::Array(v)) => v.iter().filter_map(|o| pdf.seguir(o)).collect(),
        Some(o) => vec![o],
    };
    let mut b = Vec::new();
    for p in pedacos {
        b.extend(aberto(pdf, p.as_stream().ok()?)?);
        b.push(b'\n');
        if b.len() > MAIOR_ABERTO {
            return None;
        }
    }
    Some(b)
}

pub fn iguais(pdf: &Inteiro, a: &Object, b: &Object, fundo: usize) -> bool {
    if matches!((a, b), (Object::Reference(a), Object::Reference(b)) if a == b) {
        return true;
    }
    if fundo > 8 {
        return false;
    }
    let dicionarios = |a: &Dictionary, b: &Dictionary| a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_ok_and(|w| iguais(pdf, v, w, fundo + 1)));
    match (pdf.seguir(a), pdf.seguir(b)) {
        (Some(Object::Stream(a)), Some(Object::Stream(b))) => dicionarios(&a.dict, &b.dict) && a.content == b.content,
        (Some(Object::Dictionary(a)), Some(Object::Dictionary(b))) => dicionarios(a, b),
        (Some(Object::Array(a)), Some(Object::Array(b))) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| iguais(pdf, a, b, fundo + 1)),
        (Some(a), Some(b)) => a == b || matches!((a.as_float_f64(), b.as_float_f64()), (Ok(a), Ok(b)) if a == b),
        (a, b) => a.is_none() && b.is_none(),
    }
}

/// O que se precisa saber de uma foto em JPEG 2000.
pub struct Jpx {
    pub canais: usize,
    pub bits: usize,
    /// Cada canal com a sua profundidade.
    por_canal: bool,
    /// Método, aproximação e, no método 1, o número da cor.
    pub cores: Vec<(u8, u8, Option<u32>)>,
}

impl Jpx {
    /// As regras que esta foto quebra, e a cor de aparelho de que ela depende, quando é ela que diz.
    pub fn conferir(b: &[u8], com_cor: bool) -> (Vec<&'static str>, Option<&'static [u8]>) {
        let Some(j) = Self::ler(b) else {
            let sem_cor = (!com_cor).then_some("6.2.8.3-2");
            return (["6.2.8.3-1", "6.2.8.3-5"].into_iter().chain(sem_cor).collect(), None);
        };
        let mut faltas = Vec::new();
        if !matches!(j.canais, 1 | 3 | 4) {
            faltas.push("6.2.8.3-1");
        }
        if j.por_canal || !(1..=38).contains(&j.bits) {
            faltas.push("6.2.8.3-5");
        }
        if com_cor {
            return (faltas, None);
        }
        let melhor = match &j.cores[..] {
            [uma] => Some(uma),
            varias => {
                let mut boas = varias.iter().filter(|c| c.1 == 1);
                boas.next().filter(|_| boas.next().is_none())
            }
        };
        let Some(&(metodo, _, qual)) = melhor else {
            faltas.push("6.2.8.3-2");
            return (faltas, None);
        };
        if !(1..=3).contains(&metodo) {
            faltas.push("6.2.8.3-3");
        }
        if qual == Some(19) {
            faltas.push("6.2.8.3-4");
        }
        let cor: Option<&'static [u8]> = match qual {
            Some(12) => Some(b"DeviceCMYK"),
            Some(16 | 18) => Some(b"DeviceRGB"),
            Some(17) => Some(b"DeviceGray"),
            _ => None,
        };
        (faltas, cor)
    }

    pub fn ler(b: &[u8]) -> Option<Self> {
        // A marca do formato, e a ficha antes da foto. Sem isso, há leitor que não acha nada.
        if !b.starts_with(b"\0\0\0\x0cjP  \r\n\x87\n") {
            return None;
        }
        let n = |i: usize, b: &[u8]| Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?));
        fn caixas(b: &[u8]) -> Vec<(&[u8], &[u8])> {
            let (mut v, mut i) = (Vec::new(), 0);
            while let Some(c) = b.get(i..i + 8) {
                let t = u32::from_be_bytes([c[0], c[1], c[2], c[3]]) as usize;
                let (de, t) = match t {
                    0 => (8, b.len() - i),
                    1 => match b.get(i + 8..i + 16) {
                        Some(g) => (16, u64::from_be_bytes(g.try_into().unwrap_or_default()) as usize),
                        None => break,
                    },
                    t => (8, t),
                };
                let Some(dentro) = i.checked_add(t).and_then(|f| b.get(i + de..f)) else { break };
                v.push((&c[4..8], dentro));
                i += t;
            }
            v
        }
        let todas = caixas(b);
        let [_, (b"ftyp", _), ..] = todas[..] else { return None };
        let foto = todas.iter().position(|c| c.0 == b"jp2c").filter(|i| todas[*i].1.starts_with(b"\xff\x4f\xff\x51"))?;
        let cabeca = todas[..foto].iter().find(|c| c.0 == b"jp2h")?.1;
        if caixas(cabeca).first()?.0 != b"ihdr" {
            return None;
        }
        let mut j = Self { canais: 0, bits: 0, por_canal: false, cores: Vec::new() };
        for (nome, c) in caixas(cabeca) {
            match nome {
                b"ihdr" => {
                    j.canais = usize::from(u16::from_be_bytes([*c.get(8)?, *c.get(9)?]));
                    j.por_canal |= *c.get(10)? == 0xff;
                    j.bits = usize::from(c[10] & 0x7f) + 1;
                }
                b"bpcc" => j.por_canal = true,
                b"colr" => j.cores.push((*c.first()?, *c.get(2)?, if c[0] == 1 { n(3, c) } else { None })),
                _ => {}
            }
        }
        (j.canais > 0).then_some(j)
    }
}
