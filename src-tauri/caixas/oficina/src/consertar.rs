//! Consertar: de um PDF que não abre, ou que abre faltando páginas, um PDF são com tudo o que deu para recuperar. O arquivo
//! se lê inteiro sem confiar no índice (`achar.rs`, `mapa.rs`), as páginas se acham (`arvore.rs`), de cada uma se salva o que
//! se lê (`salvar.rs`), e sai um arquivo novo. O que faltou em cada página se diz: nunca se diz que veio tudo se não veio.

mod abrir;
mod acabar;
mod achar;
mod arvore;
#[cfg(test)]
mod calados;
mod ccitt;
mod desenho;
#[cfg(test)]
mod estragador;
mod exigido;
mod fora;
mod jbig2;
mod jpeg;
mod jpx;
mod mapa;
#[cfg(test)]
mod medida;
mod oque;
mod quebras;
mod salvar;
#[cfg(test)]
mod testes;

use crate::falha::{Falha, Motivo};
use crate::inteiro::Inteiro;
use crate::montar::{self, Escolhida, Origem, Passo};
use crate::pdfium::{motor, Motor};
use achar::{varrer, Varrido};
use lopdf::{EncryptionState, Object, Stream};
use mapa::Mapa;
pub use oque::OQue;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::ops::Range;
use std::path::PathBuf;

/// O que se diz de um conserto. O PDF novo vai no anexo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "deu", rename_all = "kebab-case")]
pub enum Conserto {
    /// Não está estragado: não se faz arquivo nenhum.
    EmOrdem { paginas: u32 },
    NaoEPdf { o_que: OQue },
    /// Nenhuma página se salvou.
    Nada,
    Consertado(Consertado),
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Consertado {
    pub paginas: u32,
    /// As que não saíram inteiras, na ordem.
    pub faltas: Vec<Falta>,
    /// Páginas que faltam e não se sabe onde ficavam. Não estão no arquivo novo.
    pub sem_lugar: u32,
    /// O arquivo está cortado de um jeito que não dá para saber se havia mais páginas.
    pub incerta: bool,
    /// O arquivo está cortado no meio da última mudança feita nele, e dela pode faltar alguma coisa.
    pub ultima_mudanca: bool,
    /// A lista que dizia a ordem das páginas se perdeu: elas estão na ordem em que estavam no arquivo.
    pub sem_ordem: bool,
    /// Quantos PDFs havia colados neste.
    pub colados: u32,
    /// Os que havia colados neste, e de que não se salvou nenhuma página.
    pub perdidos: u32,
    /// Os que havia colados neste, com uma senha que não é a que se deu.
    pub trancados: u32,
    /// A lista das páginas é a de antes da última mudança: uma página apagada pode ter voltado.
    pub lista_antiga: bool,
    /// O sumário perdeu alguma coisa.
    pub sumario: bool,
    /// Um campo do formulário perdeu alguma coisa, talvez o que estava escrito nele.
    pub formulario: bool,
    /// Um anexo se perdeu, ou não veio inteiro.
    pub anexos: bool,
    /// Um link perdeu o destino.
    pub links: bool,
    /// Perdeu-se alguma coisa que não aparece nas páginas, e que não é nenhuma dessas.
    pub escondido: bool,
    /// Tinha assinatura digital, que não vale para um arquivo diferente.
    pub assinado: bool,
}

/// O que faltou numa página.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Falta {
    /// A partir de 1.
    pub pagina: u32,
    pub em_branco: bool,
    pub pedaco: bool,
    pub figura: bool,
    pub letra: bool,
}

impl Falta {
    fn de(pagina: usize, bits: u8) -> Option<Self> {
        let tem = |b: u8| bits & b != 0;
        (bits != 0).then(|| Self { pagina: pagina as u32 + 1, em_branco: tem(salvar::EM_BRANCO), pedaco: tem(salvar::PEDACO), figura: tem(salvar::FIGURA), letra: tem(salvar::LETRA) })
    }
}

/// `vistas`: quantas páginas a tela mostra dele hoje. Se são menos do que há, ele não está em ordem para quem o lê.
pub fn consertar(bytes: &[u8], senha: &str, vistas: Option<u32>) -> Result<(Conserto, Vec<u8>), Falha> {
    let mut lido = varrer(bytes);
    if let Some(o_que) = oque::olhar(bytes, !lido.achados.is_empty()) {
        return Ok((Conserto::NaoEPdf { o_que }, Vec::new()));
    }
    let (conserto, pdf) = match sem_o_repetido(bytes, &lido) {
        Some(b) => recompor(&b, &mut varrer(&b), senha, vistas, true)?,
        None => recompor(bytes, &mut lido, senha, vistas, false)?,
    };
    Ok(match conserto {
        Recomposto::EmOrdem(paginas) => (Conserto::EmOrdem { paginas }, Vec::new()),
        Recomposto::Nada => (Conserto::Nada, Vec::new()),
        Recomposto::Pronto(c) => (Conserto::Consertado(c), pdf),
    })
}

/// Para abrir na memória um arquivo estragado: o PDF são, se dá para fazer, e o que faltou nele. `None` quando não há o que
/// consertar aqui, ou quando não é um PDF só.
pub(crate) fn na_memoria(motor: &Motor, bytes: &[u8], senha: &str) -> Option<(Consertado, Vec<u8>)> {
    let mut lido = varrer(bytes);
    let parte = partes(bytes, &lido).try_into().map(|[parte]: [Range<usize>; 1]| parte).ok()?;
    let comeca_bem = comeca_bem(bytes, &lido);
    match uma(motor, bytes, &mut lido, parte, senha, comeca_bem, None) {
        Ok((Recomposto::Pronto(c), feito)) => Some((c, feito.pdf)),
        _ => None,
    }
}

/// Lixo antes do começo já é um defeito: o índice conta os bytes desde o "%PDF".
fn comeca_bem(bytes: &[u8], lido: &Varrido) -> bool {
    lido.comecos.first().is_some_and(|c| bytes[..*c].iter().all(|b| b.is_ascii_whitespace() || matches!(b, 0xef | 0xbb | 0xbf)))
}

enum Recomposto {
    EmOrdem(u32),
    Nada,
    Pronto(Consertado),
}

/// Um download que parou e voltou pode trazer duas vezes o mesmo pedaço. Dentro de um conteúdo, que diz de que tamanho é,
/// ele se reconhece: o que há a mais é igual ao que vem antes.
fn sem_o_repetido(b: &[u8], lido: &Varrido) -> Option<Vec<u8>> {
    if aponta_um_indice(b, lido) {
        return None;
    }
    let (onde, demais) = lido.achados.iter().filter_map(|a| a.fluxo.as_ref()).find_map(|f| {
        // O fim da última linha não se conta no conteúdo.
        let demais = f.onde.len().checked_sub(f.dito?).filter(|n| *n >= 16)?;
        (demais..=demais + 2).find_map(|k| {
            let mut iguais = 0;
            (f.onde.start.saturating_sub(k)..(f.onde.end + 2).min(b.len()) - k).find_map(|i| {
                iguais = if b[i] == b[i + k] { iguais + 1 } else { 0 };
                (iguais == k).then_some((i + 1, k))
            })
        })
    })?;
    // Uma fila do mesmo byte também é igual a ela mesma, e é outro defeito.
    let variado = b[onde..onde + demais].iter().fold([false; 256], |mut v, c| (v[usize::from(*c)] = true, v).1).iter().filter(|v| **v).count() > 8;
    variado.then(|| [&b[..onde], &b[onde + demais..]].concat())
}

/// `mexido`: já se tirou um defeito dele.
fn recompor(bytes: &[u8], lido: &mut Varrido, senha: &str, vistas: Option<u32>, mexido: bool) -> Result<(Recomposto, Vec<u8>), Falha> {
    let partes = partes(bytes, lido);
    let mut prontos: Vec<(Consertado, Feito)> = Vec::new();
    let mut falha = None;
    let (mut perdidos, mut trancados) = (0, 0);
    for parte in &partes {
        let pode_estar_bom = !mexido && partes.len() == 1 && comeca_bem(bytes, lido);
        match uma(&*motor()?, bytes, lido, parte.clone(), senha, pode_estar_bom, vistas) {
            Ok((Recomposto::Pronto(c), feito)) => prontos.push((c, feito)),
            Ok((Recomposto::EmOrdem(n), _)) => return Ok((Recomposto::EmOrdem(n), Vec::new())),
            Ok((Recomposto::Nada, _)) => perdidos += 1,
            Err(f) => {
                *(if matches!(f.motivo, Motivo::PedeSenha | Motivo::SenhaErrada) { &mut trancados } else { &mut perdidos }) += 1;
                falha = Some(f);
            }
        }
    }
    let quantos = prontos.len() as u32;
    let (mut c, pdf) = match (prontos.pop(), falha) {
        (Some((c, feito)), _) if prontos.is_empty() => {
            // A assinatura não vale num arquivo diferente: fica o desenho dela, e o campo se vai.
            let sem_ela = c.assinado.then(|| pela_montagem(&[(&feito, c.paginas)]).and_then(|novo| trancar(novo, &feito))).and_then(Result::ok);
            (c, sem_ela.unwrap_or(feito.pdf))
        }
        (Some(ultimo), _) => {
            prontos.push(ultimo);
            colar(prontos)?
        }
        (None, Some(f)) => return Err(f),
        (None, None) => return Ok((Recomposto::Nada, Vec::new())),
    };
    (c.colados, c.perdidos, c.trancados) = (quantos, perdidos, trancados);
    Ok((Recomposto::Pronto(c), pdf))
}

/// Um dos PDFs do arquivo.
fn uma(motor: &Motor, bytes: &[u8], lido: &mut Varrido, parte: Range<usize>, senha: &str, pode_estar_bom: bool, vistas: Option<u32>) -> Result<(Recomposto, Feito), Falha> {
    // Sem índice, o PDFium faz um a seu modo, que aqui não serve para nada e pode não acabar nunca.
    let original = if pode_estar_bom && aponta_um_indice(bytes, lido) && mapa::indices_cabem(bytes, lido) { motor.abrir(bytes, Some(senha)) } else { Err(Falha::nova(Motivo::Estragado, "tem mais que um PDF aqui")) };
    if let Err(f) = &original {
        // Com o índice certo, a senha errada é só uma senha errada.
        if f.motivo == Motivo::PedeSenha {
            return Err(f.clone());
        }
    }
    let original = original.ok();
    let indice_certo = original.as_ref().is_some_and(|p| p.indice_certo());
    let (quebras, desfeito) = quebras::olhar(bytes);
    // Um byte a mais ou a menos por linha tiraria o índice do lugar.
    let mexido = quebras.or(desfeito.as_ref().map(|_| quebras::Quebras::FaltaCr)).filter(|q| *q == quebras::Quebras::EraCr || !indice_certo);
    let mut mapa = match (Mapa::novo(bytes, lido, parte.clone(), senha, quebras.filter(|_| !indice_certo)), &original) {
        // Uma cifra que só o PDFium entende: se para ele está tudo certo, está em ordem.
        (Err(f), Some(p)) if f.motivo != Motivo::Estragado && indice_certo && p.cifrado() && p.paginas() > 0 && (0..p.paginas()).all(|i| p.tem_pagina(i)) => return Ok((Recomposto::EmOrdem(p.paginas() as u32), Feito::default())),
        // Sem a trava da senha, nada do que está cifrado se lê.
        (Err(f), _) if f.motivo == Motivo::Estragado => return Ok((Recomposto::Nada, Feito::default())),
        (m, _) => m?,
    };
    let mut relido;
    if let Some(desfeito) = desfeito.as_ref().filter(|_| !indice_certo && partes_iguais(&parte, bytes)) {
        relido = varrer(desfeito);
        let outro = Mapa::novo(desfeito, &mut relido, 0..desfeito.len(), senha, Some(quebras::Quebras::FaltaCr))?;
        if outro.inteiros() > mapa.inteiros() {
            mapa = outro;
        }
    }
    // Um índice que continua num lugar que não existe não conta tudo.
    let indice_certo = indice_certo && mapa.finais.iter().all(|d| d.get(b"Prev").and_then(Object::as_i64).map_or(true, |i| usize::try_from(i).is_ok_and(|i| i < bytes.len()))) && !mapa.desmentido && !lido.tortos.iter().any(|i| parte.contains(i));
    let mexido = mexido.filter(|q| *q != quebras::Quebras::EraCr || !mapa.quebras_certas());
    let renomeado = fora::arrumar_nomes(&mut mapa);
    let arvore = arvore::arvore(&mapa);
    let salvo = salvar::salvar(&mut mapa, &arvore, indice_certo && !arvore.mudou, mexido, mexido.is_some() || memchr::memchr(b'\r', bytes).is_none());
    let paginas = salvo.paginas.len();
    if salvo.faltas.iter().all(|f| f & salvar::EM_BRANCO != 0) {
        return Ok((Recomposto::Nada, Feito::default()));
    }
    let em_ordem = !arvore.torta && !arvore.incerta && !arvore.mudou;
    // Uma lista de páginas esquisita, mas que não perdeu nada, não é um estrago.
    let esquisita = || indice_certo && !arvore.muda && !mapa.sem_final && arvore.folhas.iter().all(|f| f.is_some_and(|n| mapa.coisas.contains_key(&n))) && !mapa.coisas.values().any(|c| c.estrago && c.objeto.as_dict().is_ok_and(|d| d.has(b"Kids")));
    let inteiro = !salvo.estrago && !renomeado && original.as_ref().is_some_and(|p| p.cifrado() == mapa.cifra.is_some()) && arvore.sem_lugar == 0 && !mapa.parou && (em_ordem || esquisita());
    if let Some(p) = original.as_ref().filter(|p| inteiro && indice_certo && p.paginas() == paginas && vistas.is_none_or(|v| v as usize == paginas)) {
        if (0..paginas).all(|i| p.tem_pagina(i)) {
            return Ok((Recomposto::EmOrdem(paginas as u32), Feito::default()));
        }
    }
    let assinado = mapa.coisas.values().filter_map(|c| c.objeto.as_dict().ok()).any(|d| d.has(b"ByteRange") && d.has(b"Contents"));
    let faltas = salvo.faltas.iter().enumerate().filter_map(|(i, f)| Falta::de(i, *f)).collect();
    let consertado = Consertado { paginas: paginas as u32, faltas, sem_lugar: arvore.sem_lugar as u32, incerta: arvore.incerta || mapa.parou, ultima_mudanca: arvore.mudou || salvo.comeco_antigo, sem_ordem: arvore.sem_ordem, lista_antiga: arvore.antiga, colados: 1, sumario: salvo.fora.sumario, formulario: salvo.fora.formulario, anexos: salvo.fora.anexos, links: salvo.fora.links, escondido: salvo.fora.resto, assinado, ..Consertado::default() };
    let feito = escrever(mapa, &salvo, senha)?;
    conferir(motor, &feito.pdf, senha, paginas)?;
    Ok((Recomposto::Pronto(consertado), feito))
}

fn partes_iguais(parte: &Range<usize>, bytes: &[u8]) -> bool {
    parte.end == bytes.len()
}

/// Um PDF são, e a trava dele, se o de antes tinha uma.
#[derive(Default)]
struct Feito {
    pdf: Vec<u8>,
    senha: String,
    trava: Option<(EncryptionState, Object)>,
}

fn escrever(mapa: Mapa, salvo: &salvar::Salvo, senha: &str) -> Result<Feito, Falha> {
    let Mapa { coisas, cifra, identidade, .. } = mapa;
    let objetos: BTreeMap<_, _> = coisas
        .into_iter()
        .map(|(n, c)| {
            let o = match (c.objeto, c.dados) {
                (Object::Dictionary(dict), Some(dados)) => Object::Stream(Stream { dict, content: dados.into_owned(), allows_compression: false, start_position: None }),
                (o, _) => o,
            };
            ((n, 0), o)
        })
        .collect();
    let trava: Option<(EncryptionState, Object)> = cifra.map(|c| (c, identidade.unwrap_or_else(|| Object::Array(vec![Object::string_literal(""), Object::string_literal("")]))));
    let inteiro = Inteiro::solto(objetos, (salvo.catalogo, 0), salvo.sobre.map(|n| (n, 0)), salvo.paginas.iter().map(|n| (*n, 0)).collect(), trava.clone());
    Ok(Feito { pdf: inteiro.escrever(&BTreeMap::new(), trava.as_ref().map(|t| &t.0))?, senha: senha.into(), trava })
}

fn conferir(motor: &Motor, pdf: &[u8], senha: &str, paginas: usize) -> Result<(), Falha> {
    let novo = motor.abrir(pdf, Some(senha))?;
    if novo.paginas() != paginas || (0..paginas).any(|i| !novo.tem_pagina(i)) {
        return Err(Falha::nova(Motivo::Estrutura, "o PDF consertado não abriu inteiro"));
    }
    Ok(())
}

/// Onde começa e acaba cada PDF. Quase sempre é um só.
fn partes(b: &[u8], lido: &Varrido) -> Vec<Range<usize>> {
    let dali = |onde: &Range<usize>| &lido.achados[lido.achados.partition_point(|a| a.lugar < onde.start)..lido.achados.partition_point(|a| a.lugar < onde.end)];
    let tem = |onde: &Range<usize>, tipo: &[u8]| dali(onde).iter().any(|a| mapa::e_do_tipo(&a.objeto, tipo));
    let mut cortes = vec![0];
    for (i, &c) in lido.comecos.iter().enumerate().skip(1) {
        let de = *cortes.last().unwrap_or(&0);
        // Uma versão nova do mesmo PDF também pode trazer um começo; ela não se sustenta sozinha.
        let sozinho = |r: Range<usize>| tem(&r, b"Page") || tem(&r, b"ObjStm");
        // O de antes pode ter sido cortado antes da primeira página. Então quem diz que este é outro é o índice dele.
        let ate = lido.comecos.get(i + 1).copied().unwrap_or(b.len());
        let e_outro = || !dali(&(de..c)).is_empty() && onde_diz_o_fim(&b[c..ate]).is_some_and(|i| e_indice(b, c.saturating_add(i)));
        if (sozinho(de..c) || e_outro()) && sozinho(c..b.len()) && !continua(b, c) {
            cortes.push(c);
        }
    }
    let mut v: Vec<Range<usize>> = cortes.iter().enumerate().map(|(i, de)| *de..cortes.get(i + 1).copied().unwrap_or(b.len())).collect();
    // Um download que recomeçou deixa um pedaço do mesmo PDF antes dele, ou depois.
    let comeco = |r: &Range<usize>| lido.comecos.iter().find(|c| r.contains(c)).map_or(r.start, |c| *c);
    let mut i = 0;
    while v.len() > 1 && i < v.len() {
        let este = &b[comeco(&v[i])..v[i].end];
        let e_pedaco = |outro: &Range<usize>| {
            let outro = &b[comeco(outro)..outro.end];
            este.len() <= outro.len() && outro.starts_with(&este[..este.len() - este.len().min(16)])
        };
        if v.iter().enumerate().any(|(j, outro)| j != i && e_pedaco(outro)) {
            v.remove(i);
        } else {
            i += 1;
        }
    }
    v
}

/// O fim do arquivo diz onde está o índice, e lá há um.
fn aponta_um_indice(b: &[u8], lido: &Varrido) -> bool {
    let comeco = lido.comecos.first().copied().unwrap_or(0);
    onde_diz_o_fim(b).is_some_and(|i| e_indice(b, i) || e_indice(b, i.saturating_add(comeco)))
}

fn onde_diz_o_fim(b: &[u8]) -> Option<usize> {
    let p = memchr::memmem::rfind(b, b"startxref")?;
    Some(b[p + 9..].iter().skip_while(|c| achar::separa(**c)).take_while(|c| c.is_ascii_digit()).fold(0usize, |n, c| n.saturating_mul(10).saturating_add(usize::from(c - b'0'))))
}

fn e_indice(b: &[u8], i: usize) -> bool {
    let resto = b.get(i..).unwrap_or(&[]);
    let resto = &resto[resto.iter().take(40).take_while(|c| achar::separa(**c)).count()..];
    resto.starts_with(b"xref") || resto.iter().take(20).position(|c| *c == b'o').is_some_and(|p| resto[p..].starts_with(b"obj"))
}

/// O que começa em `c` é a continuação do que vem antes: o fim dele aponta um índice contando desde o começo do arquivo.
fn continua(b: &[u8], c: usize) -> bool {
    let Some(numero) = onde_diz_o_fim(&b[c..]) else { return false };
    numero >= c && e_indice(b, numero) && !e_indice(b, c.saturating_add(numero))
}

/// Refaz o PDF pela montagem das ferramentas.
fn pela_montagem(pdfs: &[(&Feito, u32)]) -> Result<Vec<u8>, Falha> {
    let total: u32 = pdfs.iter().map(|p| p.1).sum();
    let mut lugar = 0;
    let passos = pdfs.iter().enumerate().map(|(i, (feito, paginas))| {
        let de = Origem { caminho: PathBuf::from(format!("{i}")), senha: feito.senha.clone(), total: *paginas, titulo: None, anexos: true };
        let paginas = (1..=*paginas).map(|numero| Escolhida { lugar: lugar + numero as usize - 1, numero, giro: 0 }).collect::<Vec<_>>();
        lugar += paginas.len();
        (Passo { fonte: i, fontes: pdfs.len(), lugares: total as usize, de, paginas }, &feito.pdf[..])
    });
    montar::de_uma_vez(passos.collect())
}

/// Com a mesma senha de antes.
fn trancar(pdf: Vec<u8>, como: &Feito) -> Result<Vec<u8>, Falha> {
    let Some((cifra, identidade)) = &como.trava else { return Ok(pdf) };
    let mut novo = Inteiro::abrir(&pdf, "", &motor()?.abrir(&pdf, None)?)?;
    novo.cifrar_com(cifra, identidade);
    novo.escrever(&BTreeMap::new(), Some(cifra))
}

/// Dois PDFs num arquivo só viram um PDF com as páginas dos dois.
fn colar(prontos: Vec<(Consertado, Feito)>) -> Result<(Consertado, Vec<u8>), Falha> {
    let mut pdf = pela_montagem(&prontos.iter().map(|(c, feito)| (feito, c.paginas)).collect::<Vec<_>>())?;
    // O que estava trancado continua trancado.
    if let Some((_, com_trava)) = prontos.iter().find(|(_, f)| f.trava.is_some()) {
        pdf = trancar(pdf, com_trava)?;
    }
    let mut tudo = Consertado::default();
    for (c, _) in prontos {
        tudo.faltas.extend(c.faltas.into_iter().map(|f| Falta { pagina: f.pagina + tudo.paginas, ..f }));
        tudo.paginas += c.paginas;
        tudo.sem_lugar += c.sem_lugar;
        tudo.incerta |= c.incerta;
        tudo.ultima_mudanca |= c.ultima_mudanca;
        tudo.sem_ordem |= c.sem_ordem;
        tudo.lista_antiga |= c.lista_antiga;
        tudo.sumario |= c.sumario;
        tudo.formulario |= c.formulario;
        tudo.anexos |= c.anexos;
        tudo.links |= c.links;
        tudo.escondido |= c.escondido;
        tudo.assinado |= c.assinado;
    }
    Ok((tudo, pdf))
}
