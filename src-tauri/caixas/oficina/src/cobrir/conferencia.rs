//! A última conferência, com a cópia pronta e aberta de novo: o que se cobriu não está em lugar nenhum, a tarja está no
//! lugar, e o resto da página é o que era.

use super::dado::{dobrado, sem_porcento, Dado};
use super::figuras::{e_figura, CINZA_DA_TARJA};
use super::geometria::{tamanho, Caixa, Matriz, Ponto, Tarja};
use super::limpo::{aberto, texto};
use crate::conferir::diferenca_fora_de;
use crate::falha::{Falha, Motivo};
use crate::inteiro::Inteiro;
use crate::pdfium::Pdf;
use lopdf::Object;
use std::cell::Cell;

/// Quanto a cor de um pedaço da página pode mudar, de 0 a 255, sem ser outra coisa: uma foto escrita de novo.
const PARECIDO: f64 = 4.0;
/// O mesmo numa página que virou imagem.
const PARECIDA: f64 = 9.0;
/// Quanto uma letra pode estar longe de onde se mandou, em pontos.
const LONGE: f64 = 0.6;

pub struct Esperada {
    pub letras: Vec<(char, Ponto)>,
    pub tarjas: Vec<Tarja>,
    pub imagem: bool,
}

/// O que há de errado com a página, se houver. `lugar`: do que se vê na tela à página.
pub fn pagina(antes: &Pdf, depois: &Pdf, indice: usize, lugar: Matriz, esperada: &Esperada, fora: &[Caixa]) -> Result<Option<&'static str>, Falha> {
    if antes.pagina(indice).is_none() {
        return Ok(None);
    }
    let Some(lidas) = depois.pagina(indice).map(|p| p.letras_lidas().unwrap_or_default()) else { return Ok(Some("a página não abre na cópia")) };
    let lidas: Vec<(char, Ponto)> = lidas.iter().filter(|l| !l.suposta).map(|l| (l.sinal, l.origem)).collect();
    if let Some(estranho) = letras(&esperada.letras, &lidas) {
        return Ok(Some(estranho));
    }
    let Some(volta) = lugar.inversa() else { return Ok(Some("a página não tem tamanho")) };
    // Da página ao ponto do desenho, contado do alto.
    let na_imagem = |(l, a): (i32, i32)| volta.depois(Matriz([f64::from(l), 0.0, 0.0, -f64::from(a), 0.0, f64::from(a)]));
    let tarja_ruim = Cell::new(false);
    let vez = Cell::new(0);
    let d = diferenca_fora_de(antes, depois, indice, |desenho, medidas| {
        let m = na_imagem(medidas);
        // O segundo desenho é o da cópia.
        vez.set(vez.get() + 1);
        if vez.get() == 2 && !esperada.tarjas.iter().all(|t| esta_escura(desenho, medidas, m, t)) {
            tarja_ruim.set(true);
        }
        for c in esperada.tarjas.iter().map(Tarja::caixa).chain(fora.iter().copied()) {
            tapar(desenho, medidas, m, c);
        }
    })?;
    if tarja_ruim.get() {
        return Ok(Some("a tarja não está no lugar"));
    }
    let limite = if esperada.imagem { PARECIDA } else { PARECIDO };
    Ok(d.is_some_and(|d| d.pedaco > limite).then_some("o resto da página mudou"))
}

/// As letras que se leem na cópia são as que se esperava, e cada uma está no seu lugar.
fn letras(quer: &[(char, Ponto)], lidas: &[(char, Ponto)]) -> Option<&'static str> {
    let perto = |a: &(char, Ponto), b: &(char, Ponto)| a.0 == b.0 && tamanho([a.1[0] - b.1[0], a.1[1] - b.1[1]]) < LONGE;
    if quer.len() == lidas.len() && quer.iter().zip(lidas).all(|(a, b)| perto(a, b)) {
        return None;
    }
    // A ordem pode mudar: o PDFium lê pela posição, e algumas andaram.
    let mut faltam: std::collections::HashMap<char, Vec<Ponto>> = std::collections::HashMap::new();
    for (c, p) in quer {
        faltam.entry(*c).or_default().push(*p);
    }
    for (c, p) in lidas {
        let achada = faltam.get_mut(c).and_then(|v| {
            let i = v.iter().position(|q| tamanho([p[0] - q[0], p[1] - q[1]]) < LONGE)?;
            Some(v.swap_remove(i))
        });
        if achada.is_none() {
            // A mesma letra escrita duas vezes no mesmo lugar conta como uma.
            if quer.iter().any(|q| perto(q, &(*c, *p))) {
                continue;
            }
            return Some("apareceu uma letra que não devia estar lá");
        }
    }
    let sobraram = faltam.values().flatten().filter(|p| !lidas.iter().any(|(_, q)| tamanho([p[0] - q[0], p[1] - q[1]]) < LONGE)).count();
    (sobraram > 0).then_some("sumiu uma letra que não estava coberta")
}

fn cada_ponto((l, a): (i32, i32), c: Caixa, mut fazer: impl FnMut(usize, usize)) {
    let ate = |n: f64, fim: i32| (n.max(0.0) as usize).min(fim as usize);
    for y in ate(c.y1.floor(), a)..ate(c.y2.ceil(), a) {
        for x in ate(c.x1.floor(), l)..ate(c.x2.ceil(), l) {
            fazer(x, y);
        }
    }
}

fn tapar(desenho: &mut [u8], medidas: (i32, i32), m: Matriz, c: Caixa) {
    let c = Caixa::de(c.cantos().map(|p| m.ponto(p))).expect("tem quatro cantos").folgada(1.0);
    cada_ponto(medidas, c, |x, y| desenho[(y * medidas.0 as usize + x) * 4..][..4].fill(255));
}

fn esta_escura(desenho: &[u8], medidas: (i32, i32), m: Matriz, t: &Tarja) -> bool {
    let t = Tarja { m: t.m.depois(m) };
    let miolo = t.folgada(-1.0);
    let mut escura = true;
    if miolo.m.boa() && tamanho(t.m.vetor([1.0, 0.0])) > 3.0 && tamanho(t.m.vetor([0.0, 1.0])) > 3.0 {
        cada_ponto(medidas, miolo.caixa(), |x, y| {
            let p = &desenho[(y * medidas.0 as usize + x) * 4..][..3];
            escura &= !miolo.tem([x as f64 + 0.5, y as f64 + 0.5]) || p.iter().all(|c| c.abs_diff(CINZA_DA_TARJA) <= 12);
        });
    }
    escura
}

/// Procura cada dado em tudo o que o arquivo tem, aberto, e de todos os jeitos em que se escreve.
///
/// `a_vista`: o texto que continua à mostra. Um dado que se cobriu num lugar e se deixou em outro está nele, e então
/// também no desenho daquela página.
pub fn procurar(copia: &Inteiro, bytes: &[u8], dados: &[Dado], a_vista: &[&str]) -> Result<(), Falha> {
    // Um texto curto aparece por acaso no meio de qualquer coisa.
    const CURTO: usize = 5;
    let a_vista: Vec<String> = a_vista.iter().map(|t| dobrado(t)).collect();
    let dados: Vec<&Dado> = dados.iter().filter(|d| d.dobrado.chars().count() >= CURTO).collect();
    let sumidos: Vec<&str> = dados.iter().map(|d| &d.dobrado[..]).filter(|d| !a_vista.iter().any(|t| t.contains(d))).collect();
    let todos: Vec<&str> = dados.iter().map(|d| &d.dobrado[..]).collect();
    let achou = |onde: &'static str| Err(Falha::nova(Motivo::Estrutura, format!("o que foi coberto ainda está {onde}")));

    for (id, o) in copia.objetos() {
        let mut soltos = Vec::new();
        textos_soltos(o, &mut soltos);
        if soltos.iter().any(|b| tem(b, &todos)) {
            return achou("num texto escondido do arquivo");
        }
        let Object::Stream(s) = o else { continue };
        if e_figura(copia, &s.dict) {
            // Nos pontos de uma foto não há letras; o que se procura é o que pudesse vir junto deles.
            if tem_escrito(&s.content, &dados) {
                return achou("numa foto");
            }
            continue;
        }
        let conteudo = aberto(copia, s).ok_or_else(|| Falha::nova(Motivo::Estrutura, format!("o objeto {} não se abriu", id.0)))?;
        if tem(&conteudo, &sumidos) || hexadecimais(&conteudo).iter().any(|b| tem(b, &sumidos)) {
            return achou("num pedaço do arquivo");
        }
    }
    // Fora de qualquer objeto também se pode esconder alguma coisa.
    if tem_escrito(bytes, &dados.into_iter().filter(|d| sumidos.contains(&&d.dobrado[..])).collect::<Vec<_>>()) {
        return achou("solto no arquivo");
    }
    Ok(())
}

fn textos_soltos<'a>(o: &'a Object, saida: &mut Vec<&'a [u8]>) {
    let mut do_dicionario = |d: &'a lopdf::Dictionary| {
        for (chave, o) in d.iter() {
            saida.push(chave);
            textos_soltos(o, saida);
        }
    };
    match o {
        Object::String(b, _) | Object::Name(b) => saida.push(b),
        Object::Array(v) => v.iter().for_each(|o| textos_soltos(o, saida)),
        Object::Dictionary(d) => do_dicionario(d),
        Object::Stream(s) => do_dicionario(&s.dict),
        _ => {}
    }
}

/// O dado está nestes bytes, em alguma escrita, com ou sem pontuação e com as letras juntas ou separadas.
fn tem(b: &[u8], dados: &[&str]) -> bool {
    if dados.is_empty() || b.is_empty() {
        return false;
    }
    let mut leituras = vec![String::from_utf8_lossy(b).into_owned(), b.iter().map(|b| *b as char).collect(), texto(b)];
    for de in 0..2.min(b.len()) {
        leituras.push(String::from_utf16_lossy(&b[de..].chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect::<Vec<_>>()));
        leituras.push(String::from_utf16_lossy(&b[de..].chunks_exact(2).map(|p| u16::from_le_bytes([p[0], p[1]])).collect::<Vec<_>>()));
    }
    if b.contains(&b'%') {
        leituras.push(String::from_utf8_lossy(&sem_porcento(b)).into_owned());
    }
    leituras.iter().map(|t| dobrado(t)).any(|t| dados.iter().any(|d| t.contains(d)))
}

/// Os bytes dos textos escritos em hexadecimal.
fn hexadecimais(b: &[u8]) -> Vec<Vec<u8>> {
    b.split(|c| !c.is_ascii_hexdigit()).filter(|p| p.len() >= 6 && p.len() % 2 == 0).map(|p| {
        p.chunks_exact(2).map(|p| p.iter().fold(0, |n, c| n << 4 | (*c as char).to_digit(16).unwrap_or(0) as u8)).collect()
    }).collect()
}

/// O dado escrito por extenso, byte por byte.
fn tem_escrito(b: &[u8], dados: &[&Dado]) -> bool {
    dados.iter().filter(|d| d.texto.len() >= 6).any(|d| {
        let largo = |f: fn(u16) -> [u8; 2]| d.texto.encode_utf16().flat_map(f).collect::<Vec<u8>>();
        let latino: Vec<u8> = d.texto.chars().map(|c| u8::try_from(u32::from(c)).unwrap_or(b'?')).collect();
        [d.texto.as_bytes().to_vec(), latino, largo(u16::to_be_bytes), largo(u16::to_le_bytes)].iter().any(|f| achar(b, f))
    })
}

fn achar(b: &[u8], o_que: &[u8]) -> bool {
    let primeiro = o_que[0];
    let mut i = 0;
    while let Some(p) = b[i..].iter().position(|c| *c == primeiro) {
        if b[i + p..].starts_with(o_que) {
            return true;
        }
        i += p + 1;
    }
    false
}
