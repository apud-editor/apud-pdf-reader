//! Diminuir o tamanho. Primeiro o que não perde nada: o que ninguém usa, o que está repetido, o que se guarda mais
//! apertado. Depois, se for preciso, as fotos, só o bastante para caber. O texto e os desenhos não se tocam.
//!
//! Vai em passos curtos ([`Diminuindo::andar`]), para a tela mostrar o andamento e a pessoa poder parar. Na primeira
//! volta cada foto se refaz em todos os níveis, só para medir; daí em diante se sabe, sem estimar, qual nível cabe.

use crate::conferir::{amostras, diferenca, mesmas_paginas, mesmo_desenho};
use crate::falha::{Falha, Motivo};
use crate::fotos::{self, abrir, refazer, trocar, Foto, Nivel};
use crate::inteiro::{apertar, Inteiro};
use crate::pdfium::motor;
use crate::Quadro;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Read;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicUsize, Ordering};

/// Do melhor para o pior. O último ainda se lê na tela; abaixo dele, não.
const NIVEIS: [Nivel; 10] = [
    Nivel { por_polegada: 300.0, qualidade: 90 },
    Nivel { por_polegada: 250.0, qualidade: 86 },
    Nivel { por_polegada: 215.0, qualidade: 83 },
    Nivel { por_polegada: 185.0, qualidade: 80 },
    Nivel { por_polegada: 160.0, qualidade: 77 },
    Nivel { por_polegada: 140.0, qualidade: 73 },
    Nivel { por_polegada: 120.0, qualidade: 68 },
    Nivel { por_polegada: 104.0, qualidade: 62 },
    Nivel { por_polegada: 88.0, qualidade: 54 },
    Nivel { por_polegada: 72.0, qualidade: 44 },
];
/// Uma foto só se troca quando emagrece de verdade.
const VALE: f64 = 0.92;
/// O que muda no arquivo, fora a própria foto, quando ela se troca.
const FOLGA_POR_FOTO: usize = 48;
const FOLGA: usize = 2048;
/// Quanto as fotos de um passo ocupam abertas, todas juntas.
const POR_PASSO: usize = 160 << 20;
/// O maior conteúdo que se abre para apertar de novo.
const MAIOR_ABERTO: usize = 256 << 20;
/// Quanto a cor de um pedaço da página pode mudar, de 0 a 255. Uma foto que perdeu detalhe fica muito abaixo disto; uma
/// com a cor trocada, muito acima.
const COR_TROCADA: f64 = 14.0;

/// Os jeitos de guardar em que nada se perde, e que se sabe abrir.
pub const SEM_PERDA: [&[u8]; 10] = [b"FlateDecode", b"Fl", b"LZWDecode", b"LZW", b"ASCII85Decode", b"A85", b"ASCIIHexDecode", b"AHx", b"RunLengthDecode", b"RL"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diminuido {
    /// Em bytes.
    pub antes: usize,
    pub depois: usize,
    /// Quando não cabe, este é o menor a que se chega.
    pub cabe: bool,
    /// Quantas fotos perderam alguma coisa.
    pub fotos: usize,
    /// Quantos pontos por polegada as fotos ainda podem ter: quanto menos, mais se perdeu. `None` se nenhuma perdeu.
    pub por_polegada: Option<f64>,
    /// Onde está a maior foto que mudou (ou, se nenhuma mudou, a maior), para mostrar o antes e o depois. A página conta a partir de 1.
    pub onde: Option<(u32, Quadro)>,
}

pub struct Diminuindo {
    bytes: Vec<u8>,
    senha: String,
    pdf: Inteiro,
    passo: Passo,
    a_apertar: Vec<ObjectId>,
    fotos: Vec<Foto>,
    /// O tamanho de cada foto em cada nível. Vale o da original quando refazer não compensa.
    medidas: Vec<[usize; NIVEIS.len()]>,
    /// Sem mexer nas fotos.
    sem_perda: usize,
    /// O nível de cada foto na cópia que se está fazendo: o escolhido ou, nas que ainda cabem melhores, o de cima.
    niveis: Vec<usize>,
    refeitas: BTreeMap<ObjectId, Object>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Passo {
    Apertar(usize),
    Medir(usize),
    /// Já se sabe tudo o que é preciso para escolher.
    Medido,
    Refazer { nivel: usize, de: usize },
    Refeito { nivel: usize },
}

impl Diminuindo {
    pub fn nova(bytes: Vec<u8>, senha: &str) -> Result<Self, Falha> {
        let motor = motor()?;
        let pdf = Inteiro::abrir(&bytes, senha, &motor.abrir(&bytes, Some(senha))?)?;
        let a_apertar = pdf.objetos().iter().filter(|(_, o)| matches!(o, Object::Stream(_))).map(|(id, _)| *id).collect();
        Ok(Self { bytes, senha: senha.into(), pdf, passo: Passo::Apertar(0), a_apertar, fotos: Vec::new(), medidas: Vec::new(), sem_perda: 0, niveis: Vec::new(), refeitas: BTreeMap::new() })
    }

    /// Um pedaço do trabalho. Devolve quanto já foi, de 0 a 1; em 1, é hora de [`Self::escolher`] ou [`Self::acabar`].
    pub fn andar(&mut self) -> Result<f64, Falha> {
        let parte = |feitos: usize, todos: usize| feitos as f64 / todos.max(1) as f64;
        match self.passo {
            Passo::Apertar(de) if de < self.a_apertar.len() => {
                let ate = self.apertar_desde(de);
                self.passo = Passo::Apertar(ate);
                Ok(0.3 * parte(ate, self.a_apertar.len()))
            }
            Passo::Apertar(_) => {
                self.juntar_repetidos();
                self.fotos = fotos::fotos(&self.pdf);
                self.sem_perda = self.conferir_sem_perda()?;
                self.passo = if self.fotos.is_empty() { Passo::Medido } else { Passo::Medir(0) };
                Ok(if self.fotos.is_empty() { 1.0 } else { 0.35 })
            }
            Passo::Medir(de) => {
                let ate = self.ate_onde(de);
                let pdf = &self.pdf;
                let medidas = em_paralelo(&self.fotos[de..ate], |f| medir(pdf, f));
                for (f, m) in self.fotos[de..ate].iter().zip(medidas) {
                    let original = conteudo(pdf, f.id);
                    self.medidas.push(m.unwrap_or([original; NIVEIS.len()]));
                }
                let acabou = ate == self.fotos.len();
                self.passo = if acabou { Passo::Medido } else { Passo::Medir(ate) };
                Ok(if acabou { 1.0 } else { 0.35 + 0.65 * parte(ate, self.fotos.len()) })
            }
            Passo::Refazer { nivel, de } => {
                let ate = self.ate_onde(de);
                let pdf = &self.pdf;
                let juntas: Vec<_> = (de..ate).map(|i| (&self.fotos[i], &self.medidas[i], self.niveis[i])).collect();
                let novas = em_paralelo(&juntas, |&(f, m, nivel)| {
                    let original = pdf.objetos().get(&f.id)?.as_stream().ok()?;
                    if m[nivel] == original.content.len() {
                        return None;
                    }
                    Some(trocar(original, &refazer(f, &abrir(pdf, f)?, NIVEIS[nivel])?))
                });
                self.refeitas.extend(juntas.iter().zip(novas).filter_map(|((f, ..), nova)| Some((f.id, nova?))));
                let acabou = ate == self.fotos.len();
                self.passo = if acabou { Passo::Refeito { nivel } } else { Passo::Refazer { nivel, de: ate } };
                Ok(if acabou { 1.0 } else { 0.95 * parte(ate, self.fotos.len()) })
            }
            Passo::Medido | Passo::Refeito { .. } => Ok(1.0),
        }
    }

    /// Escolhe o melhor nível em que o arquivo cabe em `limite` bytes, e começa a refazer as fotos nele.
    pub fn escolher(&mut self, limite: usize) -> Result<(), Falha> {
        if matches!(self.passo, Passo::Apertar(_) | Passo::Medir(_)) {
            return Err(Falha::nova(Motivo::PedidoErrado, "ainda não acabou de medir"));
        }
        let nivel = if self.sem_perda <= limite || self.fotos.is_empty() {
            None
        } else {
            Some((0..NIVEIS.len()).find(|&n| self.previsto(n) <= limite).unwrap_or(NIVEIS.len() - 1))
        };
        self.comecar(nivel, limite);
        Ok(())
    }

    fn comecar(&mut self, nivel: Option<usize>, limite: usize) {
        self.refeitas.clear();
        self.niveis = vec![nivel.unwrap_or(0); self.fotos.len()];
        if let Some(nivel @ 1..) = nivel {
            // Entre um nível e o outro sobra espaço: as fotos que melhoram gastando menos sobem um degrau.
            let mut sobra = limite.saturating_sub(self.previsto(nivel));
            let mut custos: Vec<(usize, usize)> = self.medidas.iter().map(|m| m[nivel - 1] - m[nivel].min(m[nivel - 1])).zip(0..).collect();
            custos.sort();
            for (custo, i) in custos {
                if custo > sobra {
                    break;
                }
                sobra -= custo;
                self.niveis[i] = nivel - 1;
            }
        }
        self.passo = nivel.map_or(Passo::Medido, |nivel| Passo::Refazer { nivel, de: 0 });
    }

    fn previsto(&self, nivel: usize) -> usize {
        let poupado: usize = self.fotos.iter().zip(&self.medidas).map(|(f, m)| (conteudo(&self.pdf, f.id) - m[nivel]).saturating_sub(FOLGA_POR_FOTO)).sum();
        self.sem_perda + FOLGA - poupado.min(self.sem_perda)
    }

    /// O arquivo pronto e conferido. `None`: ele passou um pouco do limite, ou uma foto saiu errada; continue a andar.
    /// Vem vazio quando sairia do tamanho do original, ou maior.
    pub fn acabar(&mut self, limite: usize) -> Result<Option<(Diminuido, Vec<u8>)>, Falha> {
        let nivel = match self.passo {
            Passo::Medido => None,
            Passo::Refeito { nivel } => Some(nivel),
            _ => return Err(Falha::nova(Motivo::PedidoErrado, "ainda não acabou")),
        };
        let pronto = self.pdf.escrever(&self.refeitas, self.pdf.cifra())?;
        if let Some(nivel) = nivel {
            if pronto.len() > limite && nivel + 1 < NIVEIS.len() {
                self.comecar(Some(nivel + 1), limite);
                return Ok(None);
            }
            if self.tirar_as_que_sairam_erradas(&pronto)? {
                self.escolher(limite)?;
                return Ok(None);
            }
        }
        let mudadas: Vec<&Foto> = self.fotos.iter().filter(|f| self.refeitas.contains_key(&f.id)).collect();
        let area = |q: Quadro| (q.x2 - q.x1) * (q.y2 - q.y1);
        // Entre iguais, a primeira do PDF.
        let maior = |fotos: &mut dyn Iterator<Item = &Foto>| fotos.filter_map(|f| f.aparece).max_by(|a, b| area(a.quadro).total_cmp(&area(b.quadro)).then(b.pagina.cmp(&a.pagina)));
        let maior = maior(&mut mudadas.iter().copied()).or_else(|| maior(&mut self.fotos.iter()));
        let menor_que_antes = pronto.len() < self.bytes.len();
        let depois = pronto.len().min(self.bytes.len());
        let resumo = Diminuido {
            antes: self.bytes.len(),
            depois,
            cabe: depois <= limite,
            fotos: if menor_que_antes { mudadas.len() } else { 0 },
            por_polegada: nivel.filter(|_| !mudadas.is_empty()).map(|n| NIVEIS[n].por_polegada),
            onde: maior.map(|a| (a.pagina as u32 + 1, a.quadro)),
        };
        Ok(Some((resumo, if menor_que_antes { pronto } else { Vec::new() })))
    }

    /// Compara as páginas com as do original. Se a cor de uma foto mudou, as montadas como ela ficam como estavam.
    fn tirar_as_que_sairam_erradas(&mut self, pronto: &[u8]) -> Result<bool, Falha> {
        let motor = motor()?;
        let (antes, depois) = (motor.abrir(&self.bytes, Some(&self.senha))?, motor.abrir(pronto, Some(&self.senha))?);
        mesmas_paginas(&antes, &depois)?;
        // Uma página de cada espécie de foto, além das espalhadas pelo documento.
        let mudadas = || self.fotos.iter().filter(|f| self.refeitas.contains_key(&f.id));
        let das_especies: BTreeMap<&str, usize> = mudadas().filter_map(|f| Some((f.especie.as_str(), f.aparece?.pagina))).collect();
        let paginas: BTreeSet<usize> = amostras(antes.paginas()).into_iter().chain(das_especies.into_values()).collect();
        let mut erradas = Vec::new();
        for indice in paginas {
            if diferenca(&antes, &depois, indice, true)?.is_some_and(|d| d.pedaco > COR_TROCADA) {
                erradas.push(indice);
            }
        }
        if erradas.is_empty() {
            return Ok(false);
        }
        let mut proibidas: BTreeSet<String> = mudadas().filter(|f| f.aparece.is_some_and(|a| erradas.contains(&a.pagina))).map(|f| f.especie.clone()).collect();
        if proibidas.is_empty() {
            // Não se sabe qual foi.
            proibidas = mudadas().map(|f| f.especie.clone()).collect();
        }
        let ficam: Vec<bool> = self.fotos.iter().map(|f| !proibidas.contains(&f.especie)).collect();
        let mut fica = ficam.iter();
        self.fotos.retain(|_| *fica.next().unwrap());
        let mut fica = ficam.iter();
        self.medidas.retain(|_| *fica.next().unwrap());
        Ok(true)
    }

    fn conferir_sem_perda(&self) -> Result<usize, Falha> {
        let pronto = self.pdf.escrever(&BTreeMap::new(), self.pdf.cifra())?;
        let motor = motor()?;
        mesmo_desenho(&motor.abrir(&self.bytes, Some(&self.senha))?, &motor.abrir(&pronto, Some(&self.senha))?)?;
        Ok(pronto.len())
    }

    /// Até que foto vai este passo.
    fn ate_onde(&self, de: usize) -> usize {
        let mut soma = 0;
        let cabem = self.fotos[de..].iter().take_while(|f| {
            soma += f.aberta();
            soma <= POR_PASSO
        });
        de + cabem.count().max(1)
    }

    fn apertar_desde(&mut self, de: usize) -> usize {
        let mut soma = 0;
        let cabem = self.a_apertar[de..].iter().take_while(|id| {
            soma += conteudo(&self.pdf, **id);
            soma <= POR_PASSO / 8
        });
        let ate = de + cabem.count().max(1);
        let pdf = &self.pdf;
        let novos = em_paralelo(&self.a_apertar[de..ate], |id| mais_apertado(pdf.objetos().get(id)?.as_stream().ok()?));
        for (id, novo) in self.a_apertar[de..ate].iter().zip(novos) {
            if let Some(novo) = novo {
                self.pdf.objetos_mut().insert(*id, Object::Stream(novo));
            }
        }
        ate
    }

    /// A mesma foto ou a mesma letra guardada muitas vezes, que é o que sobra de juntar vários PDFs.
    fn juntar_repetidos(&mut self) {
        // O desenho de cada página fica só dela.
        let das_paginas: BTreeSet<ObjectId> = (0..self.pdf.paginas().len())
            .filter_map(|i| self.pdf.pagina(i)?.get(b"Contents").ok())
            .flat_map(|c| match c {
                Object::Array(v) => v.iter().filter_map(|o| o.as_reference().ok()).collect(),
                o => o.as_reference().into_iter().collect::<Vec<_>>(),
            })
            .collect();
        // Duas voltas: na primeira, as transparências repetidas viram uma; na segunda, as fotos que as usam.
        for _ in 0..2 {
            let mut primeiros: HashMap<[u8; 32], ObjectId> = HashMap::new();
            let mut iguais: BTreeMap<ObjectId, ObjectId> = BTreeMap::new();
            for (&id, o) in self.pdf.objetos() {
                let Object::Stream(s) = o else { continue };
                if das_paginas.contains(&id) || !pode_ser_um_so(&s.dict) {
                    continue;
                }
                let mut campos: Vec<_> = s.dict.iter().map(|(c, v)| format!("{c:?} {v:?}")).collect();
                campos.sort();
                let resumo = Sha256::new().chain_update(campos.join("\n")).chain_update(&s.content).finalize();
                if let Some(primeiro) = primeiros.insert(resumo.into(), id) {
                    primeiros.insert(resumo.into(), primeiro);
                    iguais.insert(id, primeiro);
                }
            }
            if iguais.is_empty() {
                return;
            }
            self.pdf.trocar_referencias(&iguais);
        }
    }
}

/// Fotos, letras e perfis de cor. Os desenhos que outro programa pode querer mudar em separado ficam em separado.
fn pode_ser_um_so(d: &Dictionary) -> bool {
    match d.get(b"Subtype").and_then(Object::as_name) {
        Ok(tipo) => matches!(tipo, b"Image" | b"Type1C" | b"CIDFontType0C" | b"OpenType"),
        Err(_) => !d.has(b"Type") && !d.has(b"PatternType") && !d.has(b"FunctionType") && !d.has(b"ShadingType"),
    }
}

fn conteudo(pdf: &Inteiro, id: ObjectId) -> usize {
    pdf.objetos().get(&id).and_then(|o| o.as_stream().ok()).map_or(0, |s| s.content.len())
}

fn medir(pdf: &Inteiro, foto: &Foto) -> Option<[usize; NIVEIS.len()]> {
    let aberta = abrir(pdf, foto)?;
    let original = conteudo(pdf, foto.id);
    let mut medidas = [original; NIVEIS.len()];
    for (medida, nivel) in medidas.iter_mut().zip(NIVEIS) {
        let nova = refazer(foto, &aberta, nivel)?.jpeg.len();
        if (nova as f64) < original as f64 * VALE {
            *medida = nova;
        }
    }
    Some(medidas)
}

/// O mesmo conteúdo, guardado em menos espaço. `None` quando já está bem guardado, ou não se sabe abrir.
fn mais_apertado(s: &Stream) -> Option<Stream> {
    let d = &s.dict;
    // Há programas que leem esta ficha direto do arquivo, sem abri-lo.
    if d.has_type(b"Metadata") || d.has(b"F") || s.content.is_empty() {
        return None;
    }
    let filtros = if d.has(b"Filter") { s.filters().ok()? } else { Vec::new() };
    let so_um = matches!(filtros[..], [b"FlateDecode" | b"Fl"]);
    // Numa foto já apertada com capricho, tentar de novo demora e não ganha nada.
    let com_capricho = s.content.get(1).is_some_and(|b| b >> 6 >= 2);
    if so_um && com_capricho && d.get(b"Subtype").and_then(Object::as_name).is_ok_and(|t| t == b"Image") {
        return None;
    }
    let mut novo = d.clone();
    let aberto = if so_um {
        // Abre só a última camada: o preparo que a foto ganhou antes de apertar (`Predictor`) continua como está.
        let mut aberto = Vec::new();
        let lidos = flate2::read::ZlibDecoder::new(&s.content[..]).take(MAIOR_ABERTO as u64 + 1).read_to_end(&mut aberto).ok()?;
        (lidos <= MAIOR_ABERTO).then_some(aberto)?
    } else {
        if !filtros.iter().all(|f| SEM_PERDA.contains(f)) {
            return None;
        }
        novo.remove(b"DecodeParms");
        s.decompressed_content_with_limit(MAIOR_ABERTO).ok()?
    };
    novo.set("Filter", Object::Name(b"FlateDecode".to_vec()));
    let apertado = apertar(&aberto);
    (apertado.len() + 24 < s.content.len()).then(|| Stream::new(novo, apertado))
}

/// Faz tudo ao mesmo tempo, na ordem. `None` para o que não deu: uma foto estragada não derruba as outras.
pub(crate) fn em_paralelo<T: Sync, R: Send>(itens: &[T], fazer: impl Fn(&T) -> Option<R> + Sync) -> Vec<Option<R>> {
    let quantos = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 8).min(itens.len().max(1));
    let proximo = AtomicUsize::new(0);
    let mut feitos: Vec<(usize, Option<R>)> = std::thread::scope(|s| {
        let linhas: Vec<_> = (0..quantos)
            .map(|_| {
                s.spawn(|| {
                    let mut deste = Vec::new();
                    while let Some((i, item)) = Some(proximo.fetch_add(1, Ordering::Relaxed)).and_then(|i| Some((i, itens.get(i)?))) {
                        deste.push((i, catch_unwind(AssertUnwindSafe(|| fazer(item))).ok().flatten()));
                    }
                    deste
                })
            })
            .collect();
        linhas.into_iter().flat_map(|l| l.join().unwrap_or_default()).collect()
    });
    feitos.sort_by_key(|(i, _)| *i);
    feitos.into_iter().map(|(_, r)| r).collect()
}

thread_local! {
    /// O PDF em que se está trabalhando neste processo.
    static ABERTO: RefCell<Option<Diminuindo>> = const { RefCell::new(None) };
}

pub fn comecar(bytes: Vec<u8>, senha: &str) -> Result<(), Falha> {
    let novo = Diminuindo::nova(bytes, senha)?;
    ABERTO.with_borrow_mut(|a| *a = Some(novo));
    Ok(())
}

pub fn com_o_aberto<T>(fazer: impl FnOnce(&mut Diminuindo) -> Result<T, Falha>) -> Result<T, Falha> {
    ABERTO.with_borrow_mut(|a| fazer(a.as_mut().ok_or_else(|| Falha::nova(Motivo::Caiu, "o PDF não está mais aberto"))?))
}

/// Do começo ao fim, para os testes. O programa anda passo a passo (`cliente.rs`).
pub fn diminuir(bytes: &[u8], senha: &str, limite: usize) -> Result<(Diminuido, Vec<u8>), Falha> {
    let mut d = Diminuindo::nova(bytes.to_vec(), senha)?;
    while d.andar()? < 1.0 {}
    d.para(limite)
}

impl Diminuindo {
    pub fn para(&mut self, limite: usize) -> Result<(Diminuido, Vec<u8>), Falha> {
        self.escolher(limite)?;
        loop {
            while self.andar()? < 1.0 {}
            if let Some(pronto) = self.acabar(limite)? {
                return Ok(pronto);
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn uma_foto_com_a_cor_errada_volta_a_ser_a_original() {
        let bytes = include_bytes!("../tests/pdfs/fotos.pdf");
        let mut d = Diminuindo::nova(bytes.to_vec(), "").unwrap();
        while d.andar().unwrap() < 1.0 {}
        d.escolher(300_000).unwrap();
        while d.andar().unwrap() < 1.0 {}
        let quantas = d.fotos.len();
        // A cinza, na primeira página, sai com o claro e o escuro trocados.
        let cinza = d.fotos.iter().find(|f| f.cores == 1).unwrap().id;
        let Some(Object::Stream(s)) = d.refeitas.get_mut(&cinza) else { panic!("a foto não se refez") };
        s.dict.set("Decode", Object::Array(vec![1.into(), 0.into()]));
        assert_eq!(d.acabar(300_000).unwrap(), None);
        assert!(d.fotos.len() < quantas && d.fotos.iter().all(|f| f.id != cinza));
        let (dito, pdf) = d.para(1).unwrap();
        assert!(dito.fotos > 0);
        assert!(motor().unwrap().abrir(&pdf, None).is_ok());
    }
}
