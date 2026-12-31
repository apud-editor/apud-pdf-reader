//! De cada página, o que dá para salvar: o desenho até o defeito, a foto até onde ela se lê, a letra trocada por outra. O
//! que faltar fica anotado em cada página que o usa.

use super::abrir::{abrir, abrir_ate_o_buraco, desapertar, filtros, maior_buraco, Estado, ABERTO_DEMAIS, DESENHO_DEMAIS};
use super::achar::separa;
use super::acabar::{medir_aparencias, sem_dono, Letras};
use super::arvore::Arvore;
use super::desenho::{limpar, so_comandos, Pedaco};
use super::exigido;
use super::fora::{Fora, Procura};
use super::ccitt::{self, Fax};
use super::jbig2;
use super::jpeg;
use super::jpx;
use super::mapa::{e_do_tipo, Coisa, Mapa};
use super::nomes::Achados;
use super::quebras::Quebras;
use crate::cobrir::desenho::comandos;
use crate::cobrir::mapa::Mapa as TabelaDeNomes;
use crate::inteiro::apertar;
use flate2::{write::ZlibEncoder, Compression};
use jpeg_encoder::{ColorType, Encoder};
use lopdf::{dictionary, Dictionary, Object};
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;
use zune_jpeg::zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
use zune_jpeg::JpegDecoder;

/// O que falta numa página, um bit para cada coisa.
pub const PEDACO: u8 = 1;
pub const FIGURA: u8 = 2;
pub const LETRA: u8 = 4;
pub const OUTRA: u8 = 8;
pub const EM_BRANCO: u8 = 16;

/// Quantas páginas cada nó da lista nova tem.
const POR_NO: usize = 50;
/// Aberta na memória. Uma figura maior só aparece em arquivo forjado.
const FIGURA_DEMAIS: usize = 400 << 20;

pub struct Salvo {
    pub paginas: Vec<u32>,
    /// O que falta em cada página.
    pub faltas: Vec<u8>,
    pub catalogo: u32,
    pub sobre: Option<u32>,
    /// O que está em uso e não veio inteiro, dentro ou fora das páginas.
    pub estrago: bool,
    /// O que se perdeu fora das páginas.
    pub fora: Fora,
    /// O começo do documento é o de antes da última mudança.
    pub comeco_antigo: bool,
}

/// Para que serve um objeto, por quem o usa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Papel {
    Nada,
    Conteudo,
    /// Uma lista de nomes para objetos do papel de dentro.
    Figuras,
    Letras,
    Desenhos,
    Padroes,
    Jeitos,
    Sombras,
    Figura,
    Letra,
    DaLetra,
    ArquivoDeLetra,
    Nomes,
    Desenho,
    Jeito,
    Sombra,
    Mascara,
    Aparencia,
    Anotacao,
    Cor,
    /// Não muda o que se vê.
    Escondido,
}

use Papel::*;

fn papel(pai: Papel, chave: &[u8], na_pagina: bool) -> Papel {
    match (pai, chave) {
        (Figuras, _) => Figura,
        (Letras, _) => Letra,
        (Desenhos, _) => Desenho,
        (Padroes, _) => Desenho,
        (Jeitos, _) => Jeito,
        (Sombras, _) => Sombra,
        (Escondido, _) => Escondido,
        (_, b"Contents") if na_pagina => Conteudo,
        (_, b"Annots") if na_pagina => Anotacao,
        (_, b"XObject") => Figuras,
        (_, b"Font") => Letras,
        (_, b"CharProcs") => Desenhos,
        (_, b"Pattern") => Padroes,
        (_, b"ExtGState") => Jeitos,
        (_, b"Shading") => Sombras,
        (_, b"FontFile" | b"FontFile2" | b"FontFile3") => ArquivoDeLetra,
        (_, b"ToUnicode") => Nomes,
        (Letra | DaLetra, _) => DaLetra,
        (_, b"AP") => Aparencia,
        (Aparencia, b"N" | b"R" | b"D") => Aparencia,
        (Jeito, b"SMask") => Jeito,
        (Jeito, b"G") => Desenho,
        (_, b"SMask" | b"Mask") => Mascara,
        (_, b"ColorSpace" | b"CS") => Cor,
        (_, b"Metadata" | b"PieceInfo" | b"JS" | b"AA" | b"EF" | b"Thumb" | b"StructTreeRoot") => Escondido,
        (Aparencia | Cor, _) => pai,
        _ => Nada,
    }
}

fn falta(p: Papel) -> u8 {
    match p {
        Conteudo | Desenho | Aparencia => PEDACO,
        Figura | Mascara => FIGURA,
        Letra | DaLetra | Letras | ArquivoDeLetra | Nomes => LETRA,
        _ => OUTRA,
    }
}

/// Por estes caminhos se sai da página: o que falta lá não falta nela.
fn sai_da_pagina(chave: &[u8]) -> bool {
    matches!(chave, b"Parent" | b"P" | b"Dest" | b"A" | b"AA" | b"IRT" | b"B" | b"V" | b"Metadata" | b"PieceInfo" | b"Thumb" | b"EF" | b"FS" | b"Popup")
}

struct Ligacao {
    para: u32,
    papel: Papel,
    conta: bool,
}

fn ligacoes(o: &Object, pai: Papel, na_pagina: bool, conta: bool, saem: &mut Vec<Ligacao>) {
    match o {
        Object::Reference((n, _)) => saem.push(Ligacao { para: *n, papel: pai, conta }),
        Object::Array(v) => v.iter().for_each(|o| ligacoes(o, pai, false, conta, saem)),
        Object::Dictionary(d) => d.iter().for_each(|(c, v)| ligacoes(v, papel(pai, c, na_pagina), false, conta && !sai_da_pagina(c), saem)),
        _ => {}
    }
}

enum Exame {
    /// Está quase todo lá, e fica assim.
    Marcar,
    Trocar(Object, Vec<u8>),
    /// O desenho de uma página, que se remonta junto com os outros pedaços dela.
    Conteudo(Quebrado),
    Perdido,
}

/// Um pedaço do desenho de uma página que não veio inteiro. Só se abre na vez da página: todos juntos podem não caber na memória.
#[derive(Clone, Copy)]
struct Quebrado {
    inteiro: bool,
    continua: bool,
    sem_filtro: bool,
}

/// `mexido`: as quebras de linha do arquivo parecem trocadas. `duvida`: podem estar.
pub fn salvar(m: &mut Mapa, arvore: &Arvore, nomes: &Achados, indice_inteiro: bool, mexido: Option<Quebras>, duvida: bool) -> Salvo {
    let suspeito = !indice_inteiro || m.sumiram || m.coisas.values().any(|c| c.estrago);
    let mut o = Oficio { indice_inteiro, suspeito, livre: m.numero_livre(), marcas: BTreeMap::new(), pedacos: BTreeMap::new(), perfis: BTreeMap::new(), conta_vale: duvida || !indice_inteiro, jpx: BTreeMap::new(), mexido, m };
    o.salvar(arvore, nomes)
}

struct Oficio<'m, 'a> {
    m: &'m mut Mapa<'a>,
    indice_inteiro: bool,
    /// O arquivo já mostrou que tem um defeito, e o que é só esquisito pode ser outro.
    suspeito: bool,
    livre: u32,
    marcas: BTreeMap<u32, u8>,
    /// Os desenhos de página que não vieram inteiros.
    pedacos: BTreeMap<u32, Quebrado>,
    /// Os perfis de cor que não se leem, e quantas tintas cada um tinha.
    perfis: BTreeMap<u32, i64>,
    /// Há programas que escrevem errada a conta de todos os fluxos: neles, ela não prova nada.
    conta_vale: bool,
    /// Os JPEG 2000 que já se leram, e se estão inteiros.
    jpx: BTreeMap<u32, bool>,
    mexido: Option<Quebras>,
}

impl Oficio<'_, '_> {
    fn novo_numero(&mut self) -> u32 {
        self.livre += 1;
        self.livre - 1
    }

    fn marcar(&mut self, n: u32, o_que: u8) {
        if o_que > 0 {
            *self.marcas.entry(n).or_default() |= o_que;
        }
    }

    fn salvar(&mut self, arvore: &Arvore, nomes: &Achados) -> Salvo {
        let mut ja = BTreeSet::new();
        let mut paginas = Vec::with_capacity(arvore.folhas.len());
        for folha in &arvore.folhas {
            let n = match folha {
                Some(n) if ja.insert(*n) => *n,
                outra => {
                    let numero = self.novo_numero();
                    // A mesma página outra vez: cada uma passa a ter o seu número.
                    if let Some(c) = outra.and_then(|n| self.m.coisas.get(&n)) {
                        let (objeto, estrago) = (c.objeto.clone(), c.estrago);
                        self.m.por_nova(numero, objeto, None);
                        self.m.coisas.get_mut(&numero).expect("acabou de entrar").estrago = estrago;
                    }
                    numero
                }
            };
            paginas.push(n);
        }
        self.folhas(&paginas);
        let comeco_antigo = arvore.catalogo.is_some_and(|n| self.m.coisas.get(&n).is_some_and(|c| c.antiga));
        let sem_catalogo = arvore.catalogo.is_none_or(|n| self.m.coisas.get(&n).is_none_or(|c| c.estrago));
        let perdeu_o_comeco = arvore.catalogo.is_none_or(|n| self.m.dicionario(n).is_none());
        let catalogo = self.catalogo(arvore.catalogo, &paginas);
        let sobre = self.m.finais.iter().rev().find_map(|d| d.get(b"Info").ok()?.as_reference().ok()).map(|r| r.0).filter(|n| self.m.dicionario(*n).is_some());

        // O que está em uso, com o papel de cada um.
        let daqui: BTreeSet<u32> = paginas.iter().copied().collect();
        let mut papeis: BTreeMap<u32, Papel> = paginas.iter().chain([&catalogo]).chain(&sobre).map(|n| (*n, Nada)).collect();
        let mut a_ver: Vec<u32> = papeis.keys().copied().collect();
        let mut de_quem: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        let (mut sumidos, mut trocados) = (Vec::new(), Vec::new());
        while let Some(n) = a_ver.pop() {
            let mut saem = Vec::new();
            ligacoes(&self.m.coisas[&n].objeto, papeis[&n], daqui.contains(&n), true, &mut saem);
            for l in saem {
                match self.m.coisas.get(&l.para) {
                    // Uma página que não está na lista foi apagada: não volta. No lugar de uma letra, é um estrago.
                    Some(c) if e_do_tipo(&c.objeto, b"Page") && !daqui.contains(&l.para) => {
                        if l.conta && (falta(l.papel) != OUTRA || self.suspeito && daqui.contains(&n)) {
                            trocados.push((n, l.papel));
                        }
                    }
                    Some(c) => {
                        // Está lá, mas não serve para o que se quer dele: outra coisa vai no lugar.
                        if l.conta && !existe(self.m, &daqui, l.para, l.papel) && (self.suspeito || matches!(c.objeto, Object::Dictionary(_))) {
                            trocados.push((n, l.papel));
                        }
                        if l.conta && !daqui.contains(&l.para) {
                            de_quem.entry(l.para).or_default().push(n);
                        }
                        // A mesma coisa pode ser usada de dois jeitos. Vale o que diz mais dela.
                        if papeis.get(&l.para).is_none_or(|p| !daqui.contains(&l.para) && p.peso() < l.papel.peso()) {
                            papeis.insert(l.para, l.papel);
                            a_ver.push(l.para);
                        }
                    }
                    None => sumidos.push((n, l)),
                }
            }
        }
        let mut estrago = !trocados.is_empty();
        trocados.into_iter().for_each(|(n, p)| self.marcar(n, falta(p)));
        for (n, l) in sumidos {
            if self.m.perdido(l.para, self.indice_inteiro) {
                estrago |= l.papel != Escondido;
                if l.conta && l.papel != Escondido {
                    self.marcar(n, falta(l.papel));
                }
            }
        }
        for n in nomes.faltam.iter().filter(|n| papeis.contains_key(n)) {
            self.marcar(*n, falta(papeis[n]));
        }
        self.examinar_todos(&papeis);
        self.suspeito |= !self.marcas.is_empty();
        self.exigir(&papeis, &de_quem);
        // Uma página sem desenho, e um desenho que não é de ninguém.
        let solto = |(n, c): (&u32, &Coisa)| c.dados.is_some() && !papeis.contains_key(n) && c.objeto.as_dict().is_ok_and(|d| !d.has(b"Type") && !d.has(b"Subtype"));
        if self.suspeito && self.m.coisas.iter().any(solto) {
            let sem_desenho: Vec<u32> = paginas.iter().copied().filter(|n| self.m.dicionario(*n).is_some_and(|d| !d.has(b"Contents"))).collect();
            sem_desenho.into_iter().for_each(|n| self.marcar(n, OUTRA));
        }
        self.trocar_letras(&mut papeis);
        let perdido = |n: u32| self.m.perdido(n, self.indice_inteiro);
        let defeito = |n: u32| self.marcas.contains_key(&n) || self.m.coisas.get(&n).is_some_and(|c| c.estrago);
        let procura = Procura { m: self.m, paginas: &daqui, defeito: &defeito, perdido: &perdido };
        let mut fora = procura.olhar(catalogo);
        if perdeu_o_comeco {
            fora.juntar(procura.sem_o_comeco(&|n| papeis.contains_key(&n)));
        }
        fora.juntar(nomes.fora);
        estrago |= fora != Fora::default();
        if sem_catalogo || fora.camadas {
            // Era o começo do documento que dizia que camadas ficam escondidas.
            let camadas: Vec<u32> = papeis.keys().copied().filter(|n| self.m.coisas.get(n).is_some_and(|c| e_do_tipo(&c.objeto, b"OCG"))).collect();
            camadas.into_iter().for_each(|n| self.marcar(n, OUTRA));
        }
        estrago |= !self.marcas.is_empty();

        // O que falta num objeto falta em quem o usa.
        let mut a_ver: Vec<u32> = self.marcas.keys().copied().collect();
        while let Some(n) = a_ver.pop() {
            let marca = self.marcas[&n];
            for dono in de_quem.get(&n).into_iter().flatten() {
                let ja = self.marcas.entry(*dono).or_default();
                if *ja | marca != *ja {
                    *ja |= marca;
                    a_ver.push(*dono);
                }
            }
        }

        for n in &paginas {
            self.conteudo(*n);
            self.completar(*n);
        }
        medir_aparencias(self.m, &papeis.keys().copied().collect::<Vec<_>>());
        let vivos: Vec<u32> = papeis.keys().copied().filter(|n| self.m.coisas.contains_key(n)).collect();
        let mut novos = Vec::new();
        for &n in &vivos {
            let coisa = self.m.coisas.get_mut(&n).expect("está na lista dos vivos");
            let objeto = std::mem::replace(&mut coisa.objeto, Object::Null);
            let mut faxina = Faxina { m: self.m, daqui: &daqui, perfis: &self.perfis, livre: &mut self.livre, novos: &mut novos };
            let limpo = faxina.limpar(objeto, papeis[&n], daqui.contains(&n)).unwrap_or(Object::Null);
            self.m.coisas.get_mut(&n).expect("está na lista dos vivos").objeto = limpo;
        }
        for (n, o, dados) in novos {
            self.m.por_nova(n, o, dados);
        }
        let faltas: Vec<u8> = paginas.iter().map(|n| self.marcas.get(n).copied().unwrap_or(0)).collect();
        estrago |= faltas.iter().any(|f| *f > 0);
        Salvo { paginas, faltas, catalogo, sobre, estrago, fora, comeco_antigo }
    }

    /// O que está numa página e não tem tudo de que precisa.
    fn exigir(&mut self, papeis: &BTreeMap<u32, Papel>, de_quem: &BTreeMap<u32, Vec<u32>>) {
        let faltam: Vec<u32> = de_quem.keys().copied().filter(|n| papeis[n] != Escondido && self.m.dicionario(*n).is_some_and(|d| exigido::falta(self.m, d, papeis[n], false, self.suspeito))).collect();
        faltam.into_iter().for_each(|n| self.marcar(n, falta(papeis[&n])));
    }

    /// O texto de uma letra que se perdeu passa a outra.
    fn trocar_letras(&mut self, papeis: &mut BTreeMap<u32, Papel>) {
        let mut letras: Vec<u32> = papeis.iter().filter(|(n, p)| **p == Letra && self.m.coisas.contains_key(n)).map(|(n, _)| *n).collect();
        letras.sort_unstable();
        let primeiro = self.livre;
        let mut troca = Letras::nova(&mut self.livre);
        letras.into_iter().for_each(|n| troca.trocar(self.m, n));
        let faltas = troca.faltas;
        faltas.into_iter().for_each(|(n, f)| self.marcar(n, f));
        papeis.extend((primeiro..self.livre).map(|n| (n, DaLetra)));
    }

    /// Cada página passa a dizer sozinha tudo o que herdava da lista.
    fn folhas(&mut self, paginas: &[u32]) {
        const HERDA: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];
        let mut prontas: Vec<Option<(Dictionary, bool, bool)>> = Vec::with_capacity(paginas.len());
        for n in paginas {
            let Some(d) = self.m.dicionario(*n) else {
                prontas.push(None);
                continue;
            };
            let mut pagina = d.clone();
            // Restos de uma lista que se misturou com ela num estrago.
            pagina.remove(b"Kids");
            pagina.remove(b"Count");
            let (mut acima, mut quebrada) = (d, self.m.coisas[n].estrago);
            for _ in 0..64 {
                let Ok(Object::Reference((mae, _))) = acima.get(b"Parent") else { break };
                let Some(d) = self.m.dicionario(*mae) else {
                    quebrada = true;
                    break;
                };
                quebrada |= self.m.coisas[mae].estrago;
                for chave in HERDA {
                    if self.m.campo(&pagina, chave).is_none() {
                        quebrada |= matches!(d.get(chave), Ok(Object::Reference((n, _))) if self.m.perdido(*n, self.indice_inteiro));
                        if let Some(v) = d.get(chave).ok().filter(|_| self.m.campo(d, chave).is_some()) {
                            pagina.set(chave, v.clone());
                        }
                    }
                }
                acima = d;
            }
            if !self.e_medida(&pagina) {
                pagina.remove(b"MediaBox");
            }
            let incompleta = exigido::falta(self.m, &pagina, Nada, true, self.suspeito);
            prontas.push(Some((pagina, quebrada, incompleta)));
        }
        let vizinha = |i: usize, chave: &[u8]| {
            let tem = |i: usize| prontas[i].as_ref().and_then(|(d, ..)| d.get(chave).ok()).cloned();
            (0..i).rev().find_map(tem).or_else(|| (i + 1..prontas.len()).find_map(tem))
        };
        let mut novas = Vec::with_capacity(paginas.len());
        for (i, n) in paginas.iter().enumerate() {
            let mut falta = 0;
            let mut d = match &prontas[i] {
                None => {
                    falta |= EM_BRANCO;
                    let mut d = dictionary! { "Resources" => Dictionary::new() };
                    if let Some(v) = vizinha(i, b"Rotate") {
                        d.set("Rotate", v);
                    }
                    d
                }
                Some((d, quebrada, incompleta)) => {
                    let mut d = d.clone();
                    let perdeu = |c: &[u8]| *quebrada && !d.has(c);
                    if perdeu(b"MediaBox") || perdeu(b"Resources") || self.m.coisas[n].estrago || *incompleta {
                        falta |= OUTRA;
                    }
                    if self.m.coisas[n].estrago && !d.has(b"Contents") {
                        falta |= EM_BRANCO;
                    }
                    if perdeu(b"Resources") {
                        if let Some(v) = vizinha(i, b"Resources") {
                            d.set("Resources", v);
                        }
                    }
                    d
                }
            };
            if !d.has(b"MediaBox") {
                d.set("MediaBox", vizinha(i, b"MediaBox").unwrap_or_else(|| Object::Array([0, 0, 612, 792].map(Object::Integer).to_vec())));
            }
            d.set("Type", Object::Name(b"Page".to_vec()));
            novas.push((*n, d, falta));
        }
        for (n, d, falta) in novas {
            self.marcar(n, falta);
            self.m.por_nova(n, Object::Dictionary(d), None);
        }
    }

    fn e_medida(&self, d: &Dictionary) -> bool {
        let Some(Object::Array(v)) = self.m.campo(d, b"MediaBox") else { return false };
        let n: Vec<f32> = v.iter().filter_map(|o| self.m.seguir(o)?.as_float().ok()).collect();
        let cabe = |lado: f32| lado != 0.0 && lado.abs() < MAIOR_LADO;
        n.len() == 4 && v.len() == 4 && cabe(n[2] - n[0]) && cabe(n[3] - n[1])
    }

    /// O começo do documento, com uma lista de páginas nova.
    fn catalogo(&mut self, velho: Option<u32>, paginas: &[u32]) -> u32 {
        let (numero, mut d) = match velho.and_then(|n| Some((n, self.m.dicionario(n)?.clone()))) {
            Some((n, d)) => {
                if self.m.coisas[&n].estrago {
                    self.marcar(n, OUTRA);
                }
                (n, d)
            }
            None => {
                let mut d = Dictionary::new();
                // O sumário e os campos ainda se reconhecem pelo jeito.
                for (&n, c) in &self.m.coisas {
                    let Ok(o) = c.objeto.as_dict() else { continue };
                    if e_do_tipo(&c.objeto, b"Outlines") && o.has(b"First") {
                        d.set("Outlines", (n, 0));
                    } else if matches!(o.get(b"Fields"), Ok(Object::Array(_))) && !o.has(b"Type") {
                        d.set("AcroForm", (n, 0));
                    }
                }
                let n = self.novo_numero();
                self.marcar(n, OUTRA);
                (n, d)
            }
        };
        let raiz = self.novo_numero();
        d.set("Type", Object::Name(b"Catalog".to_vec()));
        d.set("Pages", (raiz, 0));
        self.m.por_nova(numero, Object::Dictionary(d), None);
        let lista = |filhos: &[u32]| Object::Array(filhos.iter().map(|n| Object::Reference((*n, 0))).collect());
        let nos: Vec<u32> = if paginas.len() > POR_NO * 2 { paginas.chunks(POR_NO).map(|_| self.novo_numero()).collect() } else { Vec::new() };
        for (no, filhas) in nos.iter().zip(paginas.chunks(POR_NO)) {
            let d = dictionary! { "Type" => "Pages", "Parent" => (raiz, 0), "Count" => filhas.len() as i64, "Kids" => lista(filhas) };
            self.m.por_nova(*no, Object::Dictionary(d), None);
        }
        let filhos = if nos.is_empty() { paginas } else { &nos };
        let d = dictionary! { "Type" => "Pages", "Count" => paginas.len() as i64, "Kids" => lista(filhos) };
        self.m.por_nova(raiz, Object::Dictionary(d), None);
        for (i, n) in paginas.iter().enumerate() {
            let mae = nos.get(i / POR_NO).copied().unwrap_or(raiz);
            if let Some(Object::Dictionary(d)) = self.m.coisas.get_mut(n).map(|c| &mut c.objeto) {
                d.set("Parent", (mae, 0));
            }
        }
        numero
    }

    fn examinar_todos(&mut self, papeis: &BTreeMap<u32, Papel>) {
        let mut numeros: Vec<(u32, Papel)> = papeis.iter().map(|(n, p)| (*n, *p)).filter(|(n, _)| self.m.coisas.contains_key(n)).collect();
        numeros.sort_unstable_by_key(|(n, _)| *n);
        let mut exames = Vec::new();
        let (mut provas, mut erradas) = (0, 0);
        // Os desenhos sem compressão, e os que têm algo que nenhum leitor entende.
        let (mut soltos, mut sem_sentido) = (0, Vec::new());
        let fluxos = || numeros.iter().map(|(n, _)| &self.m.coisas[n]).filter(|c| c.dados.is_some());
        let tamanhos_valem = self.suspeito && fluxos().filter(|c| !c.exato).count() <= 1.max(fluxos().count() / 2);
        self.ler_as_demoradas(&numeros);
        for &(n, papel) in &numeros {
            let c = &self.m.coisas[&n];
            if c.dados.is_none() {
                if c.estrago && !matches!(papel, Escondido) {
                    self.marcar(n, falta(papel));
                }
                continue;
            }
            let (papel, mut estado) = self.estado(n, papel);
            let tem_conta = |d| matches!(filtros(d, |o| self.m.seguir(o)).first(), Some((b"FlateDecode" | b"Fl", _)));
            // Sem uma conta dentro dele, o que diz se falta um pedaço é o tamanho. Há programas que o erram por um ou dois.
            let outro_tamanho = |d: &Dictionary| {
                let filtros = filtros(d, |o| self.m.seguir(o));
                (c.curto || c.comprido || filtros.is_empty() && !c.exato) && !filtros.iter().any(|(f, _)| matches!(*f, b"FlateDecode" | b"Fl"))
            };
            if estado == Estado::Inteiro && tamanhos_valem && matches!(papel, Conteudo | Desenho | Aparencia | Figura | Mascara | ArquivoDeLetra) && self.m.dicionario(n).is_some_and(outro_tamanho) {
                estado = Estado::ContaErrada;
            }
            if !self.suspeito && matches!(papel, Conteudo | Desenho | Aparencia) && self.m.dicionario(n).is_some_and(|d| !d.has(b"Filter")) {
                soltos += 1;
                if estado == Estado::Inteiro && c.dados.as_deref().is_some_and(|b| !so_comandos(b)) {
                    sem_sentido.push((n, papel));
                }
            }
            erradas += usize::from(estado == Estado::ContaErrada);
            provas += usize::from(estado == Estado::Cortado || estado == Estado::Inteiro && self.m.dicionario(n).is_some_and(tem_conta));
            if estado != Estado::Inteiro || c.estrago {
                exames.push((n, papel, estado));
            }
        }
        self.conta_vale |= provas > 0 || erradas == 1;
        // O desenho fica como está: se fosse defeito de quem fez o arquivo, estaria em quase todos.
        if sem_sentido.len() <= 1.max(soltos / 2) {
            sem_sentido.into_iter().for_each(|(n, papel)| self.marcar(n, falta(papel)));
        }
        for (n, papel, estado) in exames {
            let estragado = self.m.coisas[&n].estrago;
            let furado = || self.m.coisas[&n].dados.as_deref().and_then(maior_buraco).is_some_and(|(_, n)| n >= 16);
            // Há programas que erram todas as contas. O desenho, então, fala por si.
            let fala_por_si = || !matches!(papel, Conteudo | Desenho | Aparencia) || self.m.aberto(n).is_some_and(|b| so_comandos(&b));
            let estado = if estado == Estado::ContaErrada && !self.conta_vale && self.m.coisas[&n].exato && !furado() && fala_por_si() { Estado::Inteiro } else { estado };
            if estado == Estado::Inteiro && !estragado {
                continue;
            }
            let exame = self.examinar(n, papel, estado);
            self.marcar(n, falta(papel));
            match exame {
                Exame::Marcar => {}
                Exame::Trocar(o, dados) => self.m.por_nova(n, o, Some(dados)),
                Exame::Conteudo(p) => drop(self.pedacos.insert(n, p)),
                Exame::Perdido => {
                    let tintas = self.m.dicionario(n).and_then(|d| self.m.campo(d, b"N")?.as_i64().ok());
                    if let (Cor, Some(tintas)) = (papel, tintas) {
                        self.perfis.insert(n, tintas);
                    }
                    self.m.coisas.remove(&n);
                }
            }
        }
    }

    /// Um JPEG 2000 demora a se ler: vários vão ao mesmo tempo.
    fn ler_as_demoradas(&mut self, numeros: &[(u32, Papel)]) {
        let e_jpx = |c: &Coisa| c.objeto.as_dict().is_ok_and(|d| matches!(filtros(d, |o| self.m.seguir(o))[..], [(b"JPXDecode", _)]));
        let quais: Vec<(u32, &[u8])> = numeros.iter().filter_map(|(n, _)| Some((*n, &self.m.coisas[n]))).filter(|(_, c)| e_jpx(c)).filter_map(|(n, c)| Some((n, c.dados.as_deref()?))).collect();
        let lidas = crate::diminuir::em_paralelo(&quais, |(_, b)| Some(jpx::inteiro(b)));
        self.jpx = quais.iter().zip(lidas).map(|((n, _), lida)| (*n, lida.unwrap_or(false))).collect();
    }

    /// O papel de um fluxo, também pelo que ele diz de si, e se ele está inteiro.
    fn estado(&self, n: u32, papel: Papel) -> (Papel, Estado) {
        let c = &self.m.coisas[&n];
        let (Ok(d), Some(dados)) = (c.objeto.as_dict(), &c.dados) else { return (papel, Estado::Inteiro) };
        let nome = |chave: &[u8]| self.m.campo(d, chave).and_then(|o| o.as_name().ok());
        let papel = match (papel, nome(b"Subtype")) {
            (Conteudo | Escondido | ArquivoDeLetra | Nomes, _) => papel,
            (Mascara, _) | (_, Some(b"Image")) => Mascara.max_de(papel),
            (_, Some(b"Form")) => Desenho,
            (Figura, _) if d.has(b"Width") && d.has(b"Height") => Figura,
            (Figura, _) => Desenho,
            _ if d.has(b"PatternType") => Desenho,
            _ => papel,
        };
        let filtros = filtros(d, |o| self.m.seguir(o));
        let e_texto = matches!(papel, Conteudo | Desenho | Aparencia | Nomes);
        let tem_conta = matches!(filtros.first(), Some((b"FlateDecode" | b"Fl", _)));
        let fax = |dito: Option<&Dictionary>| {
            let numero = |d: Option<&Dictionary>, chave: &[u8]| d.and_then(|d| self.m.seguir(d.get(chave).ok()?)?.as_i64().ok());
            let altura = |n: Option<i64>| n.and_then(|n| usize::try_from(n).ok()).filter(|n| *n > 0);
            let alinhado = dito.and_then(|d| self.m.seguir(d.get(b"EncodedByteAlign").ok()?)?.as_bool().ok()).unwrap_or(false);
            let um = |linhas| Fax { k: numero(dito, b"K").unwrap_or(0), colunas: altura(numero(dito, b"Columns")).unwrap_or(1728), linhas, alinhado };
            [altura(numero(dito, b"Rows")), altura(numero(Some(d), b"Height").or_else(|| numero(Some(d), b"H")))].map(|linhas| linhas.map(um))
        };
        let estado = match &filtros[..] {
            [] if c.curto => Estado::Cortado,
            // No meio de um texto ninguém escreve zeros.
            [] if self.suspeito && matches!(papel, Conteudo | Desenho | Aparencia) && (1..8).contains(&memchr::memchr_iter(0, dados).take(8).count()) => Estado::ContaErrada,
            [] if e_texto && maior_buraco(dados).is_some_and(|(p, n)| n >= if self.suspeito { 4 } else { 16 } && !dentro_de_figura(dados, p)) => Estado::ContaErrada,
            // Aberto e salvo como texto: o que não era letra virou este sinal, de três bytes.
            _ if c.comprido && !tem_conta && memchr::memmem::find(dados, "\u{fffd}".as_bytes()).is_some() => Estado::ContaErrada,
            [] if matches!(papel, Conteudo | Desenho | Aparencia) && (!legivel(dados) || self.suspeito && !so_comandos(dados)) => Estado::ContaErrada,
            // Aqui não há conta que diga se um byte mudou com as quebras.
            [] if !e_texto && self.mexido.is_some_and(|q| q == Quebras::EraCr || !c.exato) => Estado::ContaErrada,
            [] if papel == ArquivoDeLetra => da_letra(dados, c.exato),
            [] => Estado::Inteiro,
            [(foto, dito)] if e_de_foto(foto) => da_foto(foto, self.jpx.get(&n).copied(), fax(*dito), dados, c.comprido, c.curto || !c.exato && maior_buraco(dados).is_some_and(|(_, n)| n >= 16), self.mexido.is_some_and(|q| q == Quebras::EraCr || !c.exato)),
            _ => {
                let a = abrir(dados, &filtros, if e_de_foto(filtros[filtros.len() - 1].0) { ABERTO_DEMAIS } else { 0 });
                // Do tamanho que diz ter, e sem defeito: foi escrito assim.
                let estado = match a.com_o_tamanho(c.exato, dados.len(), &filtros) {
                    Estado::SemFim if c.exato && self.mexido.is_none() => Estado::Inteiro,
                    Estado::SemFim => Estado::Cortado,
                    outro => outro,
                };
                let nomeia = || a.bytes.is_empty() || memchr::memmem::find(&a.bytes, b"begin").is_some();
                match &a.foto {
                    None if papel == Nomes && estado == Estado::Inteiro && !nomeia() => Estado::ContaErrada,
                    Some((foto, dito)) if estado == Estado::Inteiro => da_foto(foto, None, fax(Some(dito)), &a.bytes, false, false, false),
                    _ => estado,
                }
            }
        };
        (papel, estado)
    }

    fn examinar(&self, n: u32, papel: Papel, estado: Estado) -> Exame {
        let c = &self.m.coisas[&n];
        let (Ok(d), Some(dados)) = (c.objeto.as_dict(), &c.dados) else { return Exame::Perdido };
        let seguir = |o| self.m.seguir(o);
        let filtros = filtros(d, seguir);
        // Um dicionário com um buraco pode ter perdido o jeito de abrir o conteúdo.
        let sem_filtro = c.estrago && filtros.is_empty() && desapertar(dados, 64).bytes.len() > 16;
        let aberto = || {
            let (bytes, foto) = self.abrir_quebrado(c, sem_filtro);
            // Só uma foto se guarda como foto.
            (if foto.is_some() && !matches!(papel, Figura | Mascara) { Vec::new() } else { bytes }, foto)
        };
        match papel {
            Conteudo => Exame::Conteudo(Quebrado { inteiro: estado == Estado::Inteiro && !sem_filtro && !c.estrago, continua: estado != Estado::Cortado || filtros.is_empty(), sem_filtro }),
            Desenho | Aparencia => {
                let mut bytes = aberto().0;
                bytes.truncate(DESENHO_DEMAIS);
                let limpo = limpar(&[Pedaco { bytes, inteiro: false, continua: estado != Estado::Cortado || filtros.is_empty() }]);
                if limpo.pinta == 0 {
                    return Exame::Perdido;
                }
                Exame::Trocar(Object::Dictionary(com_filtro(d)), apertar(&limpo.bytes))
            }
            Figura | Mascara => {
                let (bytes, foto) = aberto();
                match foto {
                    Some((f, _)) => self.refazer_foto(d, &f, &bytes),
                    None => self.refazer_figura(d, bytes, estado),
                }
            }
            Nomes => {
                let bytes = aberto().0;
                nomes_ate_aqui(bytes).map_or(Exame::Perdido, |b| Exame::Trocar(Object::Dictionary(com_filtro(d)), apertar(&b)))
            }
            // Um arquivo anexado, ou o que não se vê: fica o que há.
            Escondido => Exame::Marcar,
            _ if estado == Estado::Inteiro => Exame::Marcar,
            _ => Exame::Perdido,
        }
    }

    /// O que se lê de um fluxo com defeito. `sem_filtro`: ele está apertado, e perdeu quem o dissesse.
    fn abrir_quebrado(&self, c: &Coisa, sem_filtro: bool) -> (Vec<u8>, Option<(Vec<u8>, Dictionary)>) {
        let (Ok(d), Some(dados)) = (c.objeto.as_dict(), &c.dados) else { return Default::default() };
        if sem_filtro {
            return (desapertar(dados, ABERTO_DEMAIS).bytes, None);
        }
        let a = abrir_ate_o_buraco(dados, &filtros(d, |o| self.m.seguir(o)), ABERTO_DEMAIS);
        (a.bytes, a.foto)
    }

    /// Uma figura ponto por ponto: as linhas que se leem, e o resto da cor do papel.
    fn refazer_figura(&self, d: &Dictionary, mut b: Vec<u8>, estado: Estado) -> Exame {
        let n = |c: &[u8]| self.m.campo(d, c).and_then(|o| o.as_i64().ok()).and_then(|n| usize::try_from(n).ok()).filter(|n| (1..=1 << 20).contains(n));
        let sim = |c: &[u8]| matches!(self.m.campo(d, c), Some(Object::Boolean(true)));
        let mascara = sim(b"ImageMask");
        let (Some(largura), Some(altura)) = (n(b"Width"), n(b"Height")) else { return Exame::Perdido };
        let Some(bits) = (if mascara { Some(1) } else { n(b"BitsPerComponent") }).filter(|n| matches!(n, 1 | 2 | 4 | 8 | 16)) else { return Exame::Perdido };
        let cores = if mascara { Some((1, vec![0xff])) } else { self.m.campo(d, b"ColorSpace").and_then(|o| self.papel_em_branco(o, bits)) };
        let Some((cores, branco)) = cores else { return Exame::Perdido };
        let linha = (largura * cores * bits).div_ceil(8);
        let Some(total) = linha.checked_mul(altura).filter(|t| *t <= FIGURA_DEMAIS) else { return Exame::Perdido };
        if estado == Estado::Inteiro {
            return if b.len() >= total { Exame::Marcar } else { Exame::Perdido };
        }
        b.truncate(b.len().min(total) / linha * linha);
        if b.is_empty() {
            return Exame::Perdido;
        }
        let ao_contrario = matches!(self.m.campo(d, b"Decode"), Some(Object::Array(v)) if v.len() >= 2 && v[0].as_float().unwrap_or(0.0) > v[1].as_float().unwrap_or(1.0));
        let falta = total - b.len();
        b.extend(branco.iter().map(|c| if ao_contrario { !c } else { *c }).cycle().take(falta));
        let mut z = ZlibEncoder::new(Vec::with_capacity(b.len() / 2), Compression::fast());
        let dados = z.write_all(&b).and_then(|()| z.finish()).unwrap_or_default();
        Exame::Trocar(Object::Dictionary(com_filtro(d)), dados)
    }

    /// Quantas cores por ponto, e os bytes de um ponto em branco.
    fn papel_em_branco(&self, espaco: &Object, bits: usize) -> Option<(usize, Vec<u8>)> {
        let nome = |n: &[u8]| match n {
            b"DeviceGray" | b"G" | b"CalGray" => Some((1, vec![0xff])),
            b"DeviceRGB" | b"RGB" | b"CalRGB" => Some((3, vec![0xff])),
            b"DeviceCMYK" | b"CMYK" => Some((4, vec![0])),
            _ => None,
        };
        match espaco {
            Object::Name(n) => nome(n),
            Object::Array(v) => {
                let tipo = self.m.seguir(v.first()?)?.as_name().ok()?;
                let segundo = || v.get(1).and_then(|o| self.m.seguir(o));
                match tipo {
                    b"ICCBased" => match self.m.campo(segundo()?.as_dict().ok()?, b"N")?.as_i64().ok()? {
                        1 => nome(b"G"),
                        3 => nome(b"RGB"),
                        4 => nome(b"CMYK"),
                        _ => None,
                    },
                    b"Indexed" | b"I" => {
                        let (base, _) = self.papel_em_branco(segundo()?, 8)?;
                        let paleta = match self.m.seguir(v.get(3)?)? {
                            Object::String(s, _) => s.clone(),
                            Object::Dictionary(d) => {
                                let n = v.get(3)?.as_reference().ok()?.0;
                                abrir(self.m.coisas[&n].dados.as_deref()?, &filtros(d, |o| self.m.seguir(o)), 4096).bytes
                            }
                            _ => return None,
                        };
                        let clara = |c: &[u8]| c.iter().map(|b| usize::from(if base == 4 { 255 - b } else { *b })).sum::<usize>();
                        let mais_clara = paleta.chunks_exact(base).enumerate().max_by_key(|(_, c)| clara(c)).map_or(0, |(i, _)| i as u8);
                        let byte = (0..8 / bits.min(8)).fold(0u8, |b, _| (u16::from(b) << bits.min(7) | u16::from(mais_clara)) as u8);
                        Some((1, vec![if bits >= 8 { mais_clara } else { byte }]))
                    }
                    b"Separation" => Some((1, vec![0])),
                    b"DeviceN" => Some((segundo()?.as_array().ok()?.len(), vec![0])),
                    b"Lab" => Some((3, vec![0xff, 0x80, 0x80])),
                    n => nome(n),
                }
            }
            _ => None,
        }
    }

    /// Um JPEG com defeito: o que se lê dele vira outro, inteiro, que nenhum leitor estranha.
    fn refazer_foto(&self, d: &Dictionary, formato: &[u8], b: &[u8]) -> Exame {
        if !matches!(formato, b"DCTDecode" | b"DCT") {
            // Dos outros formatos, cada leitor desenha o que consegue.
            let comeca_bem = formato != b"JPXDecode" || b.starts_with(&[0, 0, 0, 12, b'j', b'P', b' ', b' ', 13, 10, 0x87, 10]) || b.starts_with(&[0xff, 0x4f, 0xff, 0x51]);
            return if b.len() > 64 && comeca_bem { Exame::Marcar } else { Exame::Perdido };
        }
        match jpeg::conferir(b, false) {
            jpeg::Foto::Perdida => return Exame::Perdido,
            jpeg::Foto::Inteira => return Exame::Marcar,
            jpeg::Foto::Defeito => {}
        }
        let opcoes = DecoderOptions::default().set_max_width(65_535).set_max_height(65_535).set_strict_mode(false);
        let mut leitor = JpegDecoder::new_with_options(ZCursor::new(b), opcoes);
        let Some(info) = leitor.decode_headers().ok().and_then(|()| leitor.info()) else { return Exame::Perdido };
        let cores = self.m.campo(d, b"ColorSpace").and_then(|o| self.papel_em_branco(o, 8)).map_or(0, |(n, _)| n);
        let (quer, tipo) = match info.components {
            1 => (ColorSpace::Luma, ColorType::Luma),
            3 => (ColorSpace::RGB, ColorType::Rgb),
            _ => return Exame::Marcar,
        };
        let pontos = usize::from(info.width) * usize::from(info.height) * usize::from(info.components);
        if cores != usize::from(info.components) || pontos > FIGURA_DEMAIS {
            return Exame::Marcar;
        }
        let mut leitor = JpegDecoder::new_with_options(ZCursor::new(b), opcoes.jpeg_set_out_colorspace(quer));
        let Ok(abertos) = leitor.decode() else { return Exame::Marcar };
        let mut novo = Vec::new();
        if abertos.len() != pontos || Encoder::new(&mut novo, 92).encode(&abertos, info.width, info.height, tipo).is_err() {
            return Exame::Marcar;
        }
        let mut d = com_filtro(d);
        d.set("Filter", Object::Name(b"DCTDecode".to_vec()));
        Exame::Trocar(Object::Dictionary(d), novo)
    }

    /// Remonta o desenho de uma página que perdeu algum pedaço.
    fn conteudo(&mut self, pagina: u32) {
        let Some(d) = self.m.dicionario(pagina) else { return };
        let partes = self.partes(d);
        if partes.is_empty() && !matches!(d.get(b"Contents"), Err(_) | Ok(Object::Array(_) | Object::Null)) {
            self.marcar(pagina, EM_BRANCO);
            if let Some(Object::Dictionary(d)) = self.m.coisas.get_mut(&pagina).map(|c| &mut c.objeto) {
                d.remove(b"Contents");
            }
            return;
        }
        // Um pedaço que não é desenho também se perdeu.
        let sumiu = |n: &u32| match self.m.coisas.get(n) {
            Some(c) => c.dados.is_none(),
            None => self.m.perdido(*n, self.indice_inteiro),
        };
        if !partes.iter().any(|n| self.pedacos.contains_key(n) || sumiu(n)) {
            return;
        }
        let mut cabe = DESENHO_DEMAIS;
        let pedacos: Vec<Pedaco> = partes.iter().map_while(|n| {
            if cabe == 0 {
                return None;
            }
            let quebrado = self.pedacos.get(n).copied();
            let mut bytes = match quebrado {
                Some(q) => self.m.coisas.get(n).map(|c| self.abrir_quebrado(c, q.sem_filtro)).map(|(b, foto)| if foto.is_some() { Vec::new() } else { b }),
                None => self.m.aberto(*n),
            };
            let achou = bytes.is_some();
            // A mesma página pode chamar o mesmo pedaço milhares de vezes.
            if let Some(b) = &mut bytes {
                b.truncate(cabe);
                cabe -= b.len();
            }
            let Quebrado { inteiro, continua, .. } = quebrado.unwrap_or(Quebrado { inteiro: achou, continua: false, sem_filtro: false });
            Some(Pedaco { bytes: bytes.unwrap_or_default(), inteiro, continua })
        }).collect();
        let limpo = limpar(&pedacos);
        if limpo.pinta == 0 {
            self.marcar(pagina, EM_BRANCO);
        }
        let numero = self.novo_numero();
        self.m.por_nova(numero, Object::Dictionary(com_filtro(&Dictionary::new())), Some(apertar(&limpo.bytes)));
        if let Some(Object::Dictionary(d)) = self.m.coisas.get_mut(&pagina).map(|c| &mut c.objeto) {
            d.set("Contents", (numero, 0));
        }
    }

    /// O que a página chama pelo nome e se perdeu ganha alguém no lugar.
    fn completar(&mut self, pagina: u32) {
        let Some(d) = self.m.dicionario(pagina) else { return };
        let mut desenho = Vec::new();
        // O que está apertado traz uma conta, e ela já disse se algo mudou.
        let sem_conta = |n: &u32| self.m.dicionario(*n).is_some_and(|d| !d.has(b"Filter"));
        if !self.suspeito && !self.marcas.contains_key(&pagina) && !self.partes(d).iter().any(sem_conta) {
            return;
        }
        for n in self.partes(d) {
            if desenho.len() >= DESENHO_DEMAIS {
                break;
            }
            desenho.extend(self.m.aberto(n).unwrap_or_default());
            desenho.push(b'\n');
        }
        let faltam = sem_dono(self.m, d, &desenho);
        if faltam.is_empty() {
            return;
        }
        let dicionario = |o: Option<&Object>| o.and_then(|o| o.as_dict().ok()).cloned().unwrap_or_default();
        let mut usa = dicionario(self.m.campo(d, b"Resources"));
        let mut calada = None;
        for ((lista, nome), dois) in faltam {
            let mut nomes = dicionario(self.m.campo(&usa, lista.as_bytes()));
            self.marcar(pagina, match lista {
                "Font" => LETRA,
                "XObject" => FIGURA,
                _ => OUTRA,
            });
            let quem = if dois {
                let n = *calada.get_or_insert_with(|| Letras::nova(&mut self.livre).calada(self.m));
                self.marcar(pagina, PEDACO);
                Object::Reference((n, 0))
            } else if lista == "Properties" {
                // Podia ser uma camada escondida, e agora ela aparece.
                Object::Dictionary(Dictionary::new())
            } else {
                NENHUM
            };
            nomes.set(nome, quem);
            usa.set(lista, nomes);
        }
        if let Some(Object::Dictionary(d)) = self.m.coisas.get_mut(&pagina).map(|c| &mut c.objeto) {
            d.set("Resources", usa);
        }
    }

    /// Os pedaços do desenho de uma página, na ordem.
    fn partes(&self, d: &Dictionary) -> Vec<u32> {
        let Ok(dito) = d.get(b"Contents") else { return Vec::new() };
        let numero = |o: &Object| o.as_reference().ok().map(|r| r.0);
        match self.m.seguir(dito) {
            Some(Object::Array(v)) => v.iter().filter_map(numero).collect(),
            _ => numero(dito).into_iter().collect(),
        }
    }
}

/// Uma folha de 350 metros: maior que isso, é um número que se estragou.
const MAIOR_LADO: f32 = 1_000_000.0;

/// Um objeto que não existe: no lugar dele entra o que não atrapalha o resto.
const NENHUM: Object = Object::Reference((u32::MAX, 0));

impl Papel {
    fn peso(self) -> u8 {
        match self {
            Escondido => 0,
            Nada => 1,
            _ => 2,
        }
    }

    fn max_de(self, outro: Papel) -> Papel {
        if outro == Mascara { Mascara } else if self == Mascara { Figura } else { self }
    }
}

fn e_de_foto(filtro: &[u8]) -> bool {
    matches!(filtro, b"DCTDecode" | b"DCT" | b"JPXDecode" | b"JBIG2Decode" | b"CCITTFaxDecode" | b"CCF")
}

/// Uma letra guardada sem apertar. As do tipo TrueType são feitas de tabelas, e trazem uma conta para cada uma. `exato`: tem o
/// tamanho que diz ter.
fn da_letra(b: &[u8], exato: bool) -> Estado {
    let quatro = |i: usize| b.get(i..i + 4).map(|v| u32::from_be_bytes([v[0], v[1], v[2], v[3]]));
    if !matches!(quatro(0), Some(0x0001_0000 | 0x7472_7565 | 0x4f54_544f)) {
        return if maior_buraco(b).is_some_and(|(_, n)| n >= 16) { Estado::ContaErrada } else { Estado::Inteiro };
    }
    let quantas = b.get(4..6).map_or(0, |v| usize::from(v[0]) << 8 | usize::from(v[1]));
    // O nome de cada tabela, onde ela está, e se a conta dela bate.
    let mut tabelas: Vec<([u8; 4], usize, bool)> = Vec::new();
    let (mut furada, mut curtas) = (false, false);
    for i in (0..quantas).map(|i| 12 + i * 16) {
        let (Some(nome), Some(conta), Some(de), Some(tamanho)) = (quatro(i).map(u32::to_be_bytes), quatro(i + 4), quatro(i + 8), quatro(i + 12)) else { return Estado::Cortado };
        furada |= b[i..i + 16] == [0; 16];
        let Some(tabela) = (de as usize).checked_add(tamanho as usize).and_then(|ate| b.get(de as usize..ate)) else {
            // Há letras que dizem ter mais do que têm.
            if exato { continue }
            return Estado::Cortado;
        };
        let mut soma = tabela.chunks(4).fold(0u32, |s, c| s.wrapping_add((0..4).fold(0, |n, i| n << 8 | u32::from(*c.get(i).unwrap_or(&0)))));
        if &nome == b"head" {
            soma = soma.wrapping_sub(quatro(de as usize + 8).unwrap_or(0));
            curtas = tabela.get(51) == Some(&0);
        }
        tabelas.push((nome, de as usize, soma == conta));
        if soma != conta {
            // Só no desenho das letras, e nas contas que o ajeitam, os zeros seguidos não são comuns.
            let zeros = if matches!(&nome, b"glyf" | b"CFF " | b"fpgm" | b"prep") { 16 } else { usize::MAX };
            furada |= maior_buraco(tabela).is_some_and(|(p, n)| n >= zeros && p > 0 && p + n < tabela.len());
            // Onde começa o desenho de cada letra: um não vem antes do outro.
            let lugares: Vec<u32> = if &nome == b"loca" { tabela.chunks_exact(if curtas { 2 } else { 4 }).map(|c| c.iter().fold(0, |n, b| n << 8 | u32::from(*b))).collect() } else { Vec::new() };
            furada |= !lugares.is_sorted();
        }
    }
    // Há programas que não refazem as contas quando tiram as letras que não se usam: sozinha, a conta errada não prova nada.
    // Mas eles mexem em várias tabelas, e um estrago, em uma só, ou em duas que estão juntas.
    tabelas.sort_by_key(|t| t.1);
    let erradas: Vec<usize> = (0..tabelas.len()).filter(|i| !tabelas[*i].2).collect();
    let do_desenho = |i: &usize| matches!(&tabelas[*i].0, b"glyf" | b"loca" | b"hmtx" | b"hhea" | b"maxp" | b"CFF ");
    let estragou = match erradas[..] {
        [] => false,
        [i] => tabelas.len() > 4 && (do_desenho(&i) || &tabelas[i].0 == b"cmap"),
        [i, j] => tabelas.len() > 5 && j == i + 1 && (do_desenho(&i) || do_desenho(&j)) && !(matches!(&tabelas[i].0, b"glyf" | b"loca") && matches!(&tabelas[j].0, b"glyf" | b"loca")),
        _ => false,
    };
    if furada || estragou || !exato && !erradas.is_empty() { Estado::ContaErrada } else { Estado::Inteiro }
}

/// `lida`: se já se sabe a resposta. `fax`: a altura de um escaneado se diz em dois lugares, e um deles pode errar. `mexida`: algum byte pode ter mudado com as quebras de linha.
fn da_foto(formato: &[u8], lida: Option<bool>, fax: [Option<Fax>; 2], b: &[u8], comprida: bool, curto: bool, mexida: bool) -> Estado {
    let furada = |zeros| maior_buraco(b).is_some_and(|(_, n)| n >= zeros);
    let inteira = match formato {
        b"DCTDecode" | b"DCT" => return if !mexida && jpeg::conferir(b, comprida) == jpeg::Foto::Inteira { Estado::Inteiro } else { Estado::Cortado },
        b"JPXDecode" => lida.unwrap_or_else(|| jpx::inteiro(b)),
        b"JBIG2Decode" => jbig2::inteiro(b),
        b"CCITTFaxDecode" | b"CCF" => fax.iter().flatten().any(|f| ccitt::inteiro(b, f)),
        // O Brotli ainda é novo, e aqui não se abre.
        b"BrotliDecode" | b"Br" => !furada(32),
        // Um jeito de guardar que não existe.
        _ => false,
    };
    if inteira && !curto && !mexida { Estado::Inteiro } else { Estado::Cortado }
}

/// Um desenho escrito sem apertar é feito de comandos. Bytes que não são texto, fora do lugar deles, entraram por estrago.
fn legivel(b: &[u8]) -> bool {
    let estranho = |c: &u8| !matches!(c, 0 | b'\t' | b'\n' | 12 | b'\r' | b' '..=b'~');
    let mut c = comandos(b);
    loop {
        let de = c.onde();
        match c.next() {
            Some(Ok(comando)) if comando.nome.iter().any(estranho) => return false,
            Some(Ok(_)) => {}
            // Há quem escreva comandos errados: só isso não prova nada.
            Some(Err(_)) => return !b[de.min(b.len())..].iter().take(256).any(estranho),
            None => return true,
        }
    }
}

/// Uma figura escrita no meio do desenho da página pode ter zeros.
fn dentro_de_figura(b: &[u8], p: usize) -> bool {
    let ultima = |que: &[u8; 2]| memchr::memmem::rfind_iter(&b[..p], que).find(|i| (*i == 0 || separa(b[i - 1])) && b.get(i + 2).is_some_and(|c| separa(*c)));
    ultima(b"ID").is_some_and(|i| ultima(b"EI").is_none_or(|e| e < i))
}

/// O mesmo dicionário, para um conteúdo que se apertou de novo.
fn com_filtro(d: &Dictionary) -> Dictionary {
    let mut d = d.clone();
    for chave in [&b"DecodeParms"[..], b"DP", b"F", b"DL", b"Length"] {
        d.remove(chave);
    }
    d.set("Filter", Object::Name(b"FlateDecode".to_vec()));
    d
}

/// A tabela que diz que letra é cada desenho, até onde ela se lê.
fn nomes_ate_aqui(mut b: Vec<u8>) -> Option<Vec<u8>> {
    let linha = memchr::memrchr(b'\n', &b).or_else(|| memchr::memrchr(b'\r', &b))?;
    b.truncate(linha + 1);
    let ultima = |que: &str| memchr::memmem::rfind(&b, que.as_bytes()).unwrap_or(0);
    let aberta = ["bfchar", "bfrange"].into_iter().find(|t| ultima(&format!("begin{t}")) > ultima(&format!("end{t}")));
    if let Some(t) = aberta {
        b.extend_from_slice(format!("end{t}\n").as_bytes());
    }
    let nomes = TabelaDeNomes::ler(&b);
    (!nomes.letras.is_empty()).then(|| nomes.escrever_letras(nomes.largo.unwrap_or(2)))
}

/// Tira de um objeto o que aponta para nada, e põe no lugar o que faz falta.
struct Faxina<'f, 'm, 'a> {
    m: &'f Mapa<'a>,
    daqui: &'m BTreeSet<u32>,
    perfis: &'m BTreeMap<u32, i64>,
    livre: &'f mut u32,
    novos: &'f mut Vec<(u32, Object, Option<Vec<u8>>)>,
}

/// Sem o tipo e o nome, nenhum leitor sabe que letra é.
fn e_letra(d: &Dictionary) -> bool {
    let tipo = d.get(b"Subtype").and_then(Object::as_name).unwrap_or_default();
    let conhecido = matches!(tipo, b"Type0" | b"Type1" | b"MMType1" | b"TrueType" | b"CIDFontType0" | b"CIDFontType2");
    tipo == b"Type3" || conhecido && (d.has(b"BaseFont") || d.has(b"FontDescriptor"))
}

/// Serve para o que se quer dele.
fn existe(m: &Mapa, daqui: &BTreeSet<u32>, n: u32, papel: Papel) -> bool {
    let Some(c) = m.coisas.get(&n) else { return false };
    let diz = |chave| c.objeto.as_dict().is_ok_and(|d| d.has(chave));
    let serve = match papel {
        Conteudo => c.dados.is_some() || matches!(c.objeto, Object::Array(_)),
        Figura => c.dados.is_some() && diz(b"Subtype"),
        Letra => c.dados.is_none() && c.objeto.as_dict().is_ok_and(e_letra),
        ArquivoDeLetra | Nomes => c.dados.is_some(),
        // Sem o tipo e o lugar dela, uma anotação não se mostra.
        Anotacao => matches!(c.objeto, Object::Array(_)) || diz(b"Subtype") && (diz(b"Rect") || c.objeto.as_dict().is_ok_and(|d| d.get(b"Subtype").and_then(Object::as_name).is_ok_and(|t| t == b"Popup"))),
        Jeito | Sombra | Desenho => matches!(c.objeto, Object::Dictionary(_) | Object::Array(_)),
        _ => true,
    };
    serve && (daqui.contains(&n) || !e_do_tipo(&c.objeto, b"Page"))
}

impl Faxina<'_, '_, '_> {
    fn novo(&mut self, o: Dictionary, dados: Option<Vec<u8>>) -> Object {
        let n = *self.livre;
        *self.livre += 1;
        self.novos.push((n, Object::Dictionary(o), dados));
        Object::Reference((n, 0))
    }

    fn limpar(&mut self, o: Object, pai: Papel, na_pagina: bool) -> Option<Object> {
        match o {
            Object::Reference((n, _)) if existe(self.m, self.daqui, n, pai) => Some(Object::Reference((n, 0))),
            Object::Reference(_) => self.no_lugar(pai),
            Object::Dictionary(d) if pai == Letra && !e_letra(&d) => self.no_lugar(pai),
            // Lixo onde só cabe um objeto.
            Object::Array(_) | Object::String(..) | Object::Integer(_) | Object::Real(_) | Object::Boolean(_) if matches!(pai, Letra | Figura | Jeito) => None,
            Object::Array(v) => {
                if let [Object::Name(tipo), Object::Reference((n, _))] = &v[..] {
                    if tipo == b"ICCBased" && !self.m.coisas.contains_key(n) {
                        // As cores comuns, com o mesmo número de tintas.
                        let comum: &[u8] = match self.perfis.get(n) {
                            Some(1) => b"DeviceGray",
                            Some(4) => b"DeviceCMYK",
                            _ => b"DeviceRGB",
                        };
                        return Some(Object::Name(comum.to_vec()));
                    }
                }
                // Nestas listas o lugar não conta; nas outras, o vazio fica marcado.
                let some = matches!(pai, Conteudo | Anotacao);
                Some(Object::Array(v.into_iter().filter_map(|o| self.limpar(o, pai, false).or((!some).then_some(Object::Null))).collect()))
            }
            Object::Dictionary(d) => {
                let mut limpo = Dictionary::new();
                for (c, v) in d {
                    let mut v = self.limpar(v, papel(pai, &c, na_pagina), false);
                    // Nestas listas só cabe quem existe.
                    if let (Some(Object::Array(v)), b"Fields" | b"Kids" | b"CO") = (&mut v, &c[..]) {
                        // Um botão que limpa o formulário diz os campos pelo nome.
                        v.retain(|o| matches!(self.m.seguir(o), Some(Object::Dictionary(_) | Object::String(..))));
                    }
                    if let Some(v) = v {
                        limpo.set(c, v);
                    }
                }
                Some(Object::Dictionary(limpo))
            }
            outro => Some(outro),
        }
    }

    fn no_lugar(&mut self, papel: Papel) -> Option<Object> {
        match papel {
            Figura => {
                let vazio = dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => Object::Array([0, 0, 1, 1].map(Object::Integer).to_vec()), "Resources" => Dictionary::new() };
                Some(self.novo(vazio, Some(Vec::new())))
            }
            Letra => {
                let comum = dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" };
                Some(self.novo(comum, None))
            }
            Jeito => Some(Object::Dictionary(dictionary! { "Type" => "ExtGState" })),
            _ => None,
        }
    }
}
