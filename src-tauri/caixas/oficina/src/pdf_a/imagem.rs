//! A página que não tem jeito vira uma imagem, com o texto invisível por trás: continua a se ler, a se copiar e a se
//! achar na busca.

use crate::cobrir::desenho::escrever_numero;
use crate::cobrir::foto::{Chapa, Foto};
use crate::cobrir::limpo::nome;
use crate::cobrir::pagina::folha;
use crate::falha::Falha;
use crate::inteiro::{apertar, Inteiro};
use crate::pdfium::{LetraLida, Pdf};
use crate::reconhecido::{escrever, letra, LinhaLida, LARGURA};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};

/// O nome da letra invisível na página.
const LETRA: &str = "Lido";

/// A página já desenhada, com as letras dela. Virar imagem é o que demora, e isso se faz com várias ao mesmo tempo.
pub struct Tirada {
    i: usize,
    chapa: Chapa,
    texto: String,
    com_anotacoes: bool,
    /// Há nela um texto que ninguém consegue desenhar.
    pub em_branco: bool,
}

/// `com_anotacoes`: o defeito está no desenho de uma anotação. Elas entram na imagem, e as da página ficam sem desenho.
/// `letra_a_letra`: as letras caem umas em cima das outras, e em palavras elas trocavam de ordem.
pub fn tirar(original: &Pdf, pdf: &Inteiro, i: usize, com_anotacoes: bool, letra_a_letra: bool) -> Result<Tirada, Falha> {
    let giro = pdf.pagina(i).and_then(|p| pdf.herdado(p, "Rotate")).and_then(|g| g.as_i64().ok()).unwrap_or(0);
    let chapa = Chapa::da_pagina(original, i, folha(pdf, i), giro, com_anotacoes)?;
    let letras = original.pagina(i).and_then(|p| p.letras_lidas()).unwrap_or_default();
    // Sem a letra no PDF nem uma parecida no computador, não há o que desenhar.
    let sem_tinta = |l: &LetraLida| l.tinta.is_none_or(|t| (t.x2 - t.x1).min(t.y2 - t.y1) < 0.01 * (l.quadro.x2 - l.quadro.x1).max(l.quadro.y2 - l.quadro.y1));
    let em_branco = letras.iter().any(|l| l.emprestada && !l.invisivel && !l.suposta && l.sinal.is_alphanumeric() && sem_tinta(l));
    let texto = if letra_a_letra { uma_a_uma(&letras) } else { escrever(&linhas(&letras), LETRA) };
    Ok(Tirada { i, chapa, texto, com_anotacoes, em_branco })
}

impl Tirada {
    pub fn revelar(self) -> Result<Revelada, Falha> {
        Ok(Revelada { i: self.i, foto: self.chapa.revelar()?, texto: self.texto, com_anotacoes: self.com_anotacoes })
    }
}

pub struct Revelada {
    i: usize,
    foto: Foto,
    texto: String,
    com_anotacoes: bool,
}

pub fn por(pdf: &mut Inteiro, Revelada { i, foto, texto, com_anotacoes }: Revelada, fonte: &mut Option<ObjectId>) {
    let Some(mut nova) = pdf.pagina(i).cloned() else { return };
    let mut desenho = texto.into_bytes();
    desenho.extend_from_slice(b"q\n");
    for n in foto.lugar.0 {
        escrever_numero(n, &mut desenho);
        desenho.push(b' ');
    }
    desenho.extend_from_slice(b"cm\n/X1 Do\nQ\n");
    let fonte = *fonte.get_or_insert_with(|| {
        let ids = [(); 6].map(|()| pdf.por(Object::Null));
        pdf.objetos_mut().extend(letra(ids[0], [ids[1], ids[2], ids[3], ids[4], ids[5]]));
        ids[0]
    });
    let figura = pdf.por(foto.figura);
    let desenho = pdf.por(Stream::new(dictionary! { "Filter" => "FlateDecode" }, apertar(&desenho)));
    nova.set("Contents", desenho);
    nova.set("Resources", dictionary! { "XObject" => dictionary! { "X1" => figura }, "Font" => dictionary! { LETRA => fonte } });
    nova.remove(b"Group");
    if com_anotacoes {
        calar(pdf, &nova);
    }
    let id = pdf.paginas()[i];
    pdf.objetos_mut().insert(id, nova.into());
}

/// O que elas mostravam já está na imagem.
fn calar(pdf: &mut Inteiro, p: &Dictionary) {
    let Some(Object::Array(v)) = pdf.campo(p, "Annots").cloned() else { return };
    for id in v.iter().filter_map(|a| a.as_reference().ok()) {
        let Some(Object::Dictionary(d)) = pdf.objetos().get(&id) else { continue };
        let Some(n) = pdf.dicionario(d, "AP").and_then(|ap| pdf.campo(ap, "N")) else { continue };
        let mut d = d.clone();
        let estados: Option<Vec<Vec<u8>>> = match n {
            Object::Dictionary(e) => Some(e.iter().map(|(k, _)| k.clone()).collect()),
            _ => None,
        };
        let caixa = d.get(b"Rect").ok().and_then(|r| pdf.seguir(r)).cloned().unwrap_or(vec![Object::Integer(0); 4].into());
        debug_assert!(!nome(pdf, &d, "Subtype").is_empty());
        let vazio = pdf.por(Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => caixa, "Resources" => Dictionary::new() }, Vec::new()));
        d.set("AP", dictionary! { "N" => match estados {
            Some(e) => e.into_iter().map(|k| (k, Object::Reference(vazio))).collect::<Dictionary>().into(),
            None => Object::Reference(vazio),
        } });
        pdf.objetos_mut().insert(id, d.into());
    }
}

/// Para onde uma letra corre, e para onde é o alto dela.
fn rumo(l: &LetraLida) -> ([f64; 2], [f64; 2]) {
    let s = if l.ao_contrario { -1.0 } else { 1.0 };
    let vai = [s * l.angulo.cos(), -s * l.angulo.sin()];
    (vai, [-vai[1], vai[0]])
}

/// Mais perto que isso, em pedaços do tamanho da letra, uma está em cima da outra. E quantas o PDFium olha para trás.
const PERTO: f64 = 0.1;
const SETE: usize = 7;

/// Cada letra no lugar exato dela, na ordem em que o PDF as escreve, mesmo que ele ande para trás ou não ande.
fn uma_a_uma(letras: &[LetraLida]) -> String {
    use std::fmt::Write;
    let mut s = String::new();
    // De que pedaço são as que se escrevem agora, para onde vão, onde ele começa, de que tamanho é e até onde já se escreveu.
    let mut atual: Option<(usize, [f64; 2], [f64; 2], f64, f64)> = None;
    let mut ultimas: Vec<(char, f64)> = Vec::new();
    for l in letras.iter().filter(|l| !l.suposta && !l.sinal.is_whitespace() && !l.sinal.is_control() && u32::from(l.sinal) <= 0xffff) {
        let (vai, sobe) = rumo(l);
        let lado = |v: [f64; 2]| [[l.quadro.x1, l.quadro.y1], [l.quadro.x2, l.quadro.y1], [l.quadro.x1, l.quadro.y2], [l.quadro.x2, l.quadro.y2]].map(|p| p[0] * v[0] + p[1] * v[1]);
        let alto = lado(sobe).iter().fold((f64::MAX, f64::MIN), |(a, b), n| (a.min(*n), b.max(*n)));
        let tamanho = (alto.1 - alto.0).clamp(0.5, 5000.0);
        let onde = |de: [f64; 2]| [(l.origem[0] - de[0]) * vai[0] + (l.origem[1] - de[1]) * vai[1], (l.origem[0] - de[0]) * sobe[0] + (l.origem[1] - de[1]) * sobe[1]];
        let mesmo = atual.filter(|a| a.0 == l.pedaco && a.1 == vai && onde(a.2)[1].abs() < 0.01 * a.3 && onde(a.2)[0].abs() < 1e5);
        let (pedaco, vai, de, tamanho, ate) = mesmo.unwrap_or_else(|| {
            if atual.is_some() {
                s.push_str("]TJ\n");
            }
            let _ = write!(s, "/{LETRA} {tamanho:.2} Tf {:.5} {:.5} {:.5} {:.5} {:.2} {:.2} Tm [", vai[0], vai[1], sobe[0], sobe[1], l.origem[0], l.origem[1]);
            (l.pedaco, vai, l.origem, tamanho, 0.0)
        });
        // Duas letras iguais no mesmo lugar o PDFium lê como uma só: a segunda anda um pouco.
        let mut aqui = onde(de)[0];
        if mesmo.is_none() {
            ultimas.clear();
        }
        while let Some((_, a)) = ultimas.iter().find(|(c, a)| *c == l.sinal && (aqui - a).abs() < PERTO * tamanho) {
            aqui = a + (PERTO + 0.01) * tamanho;
        }
        ultimas.truncate(SETE);
        ultimas.insert(0, (l.sinal, aqui));
        let _ = write!(s, "{:.0}<{:04X}>", (ate - aqui) * 1000.0 / tamanho, u32::from(l.sinal));
        atual = Some((pedaco, vai, de, tamanho, aqui + LARGURA * tamanho));
    }
    if s.is_empty() { s } else { format!("q BT 3 Tr\n{s}]TJ\nET Q\n") }
}

/// As letras de uma página, em linhas e palavras, na ordem em que se leem.
fn linhas(letras: &[LetraLida]) -> Vec<LinhaLida> {
    let mut linhas: Vec<LinhaLida> = Vec::new();
    // O começo da linha, a direção dela e onde a última palavra acaba.
    let mut atual: Option<([f64; 2], [f64; 2], f64)> = None;
    let mut solta = true;
    for l in letras {
        let espaco = l.suposta || l.sinal.is_whitespace() || l.sinal.is_control();
        if espaco || l.sem_nome {
            solta = true;
            if matches!(l.sinal, '\n' | '\r') {
                atual = None;
            }
            continue;
        }
        let (vai, sobe) = rumo(l);
        let em = |p: [f64; 2], de: [f64; 2]| [(p[0] - de[0]) * vai[0] + (p[1] - de[1]) * vai[1], (p[0] - de[0]) * sobe[0] + (p[1] - de[1]) * sobe[1]];
        let q = l.quadro;
        let cantos = [[q.x1, q.y1], [q.x2, q.y1], [q.x1, q.y2], [q.x2, q.y2]].map(|p| em(p, l.origem));
        let pontas = |k: usize| cantos.iter().map(|c| c[k]).fold((f64::MAX, f64::MIN), |(a, b), n| (a.min(n), b.max(n)));
        let ((de, ate), (pe, alto)) = (pontas(0), pontas(1));
        let (mede, tamanho) = ((ate - de).max(0.01), (alto - pe).max(0.5));
        let mesma = atual.filter(|(comeco, d, fim)| {
            let [anda, desce] = em(l.origem, *comeco);
            (d[0] * vai[0] + d[1] * vai[1]) > 0.999 && desce.abs() < 0.2 * tamanho && anda >= fim - 0.5 * tamanho && anda < fim + 4.0 * tamanho
        });
        let comeco = match mesma {
            Some((comeco, ..)) => comeco,
            None => {
                linhas.push(LinhaLida { x: l.origem[0], y: l.origem[1], angulo: vai[1].atan2(vai[0]).to_degrees(), tamanho, palavras: Vec::new() });
                solta = true;
                l.origem
            }
        };
        let aqui = em(l.origem, comeco)[0];
        if let Some(linha) = linhas.last_mut() {
            match linha.palavras.last_mut().filter(|_| !solta) {
                Some((t, de, m)) => {
                    t.push(l.sinal);
                    *m = (aqui + mede - *de).max(*m);
                }
                None => linha.palavras.push((l.sinal.into(), aqui, mede)),
            }
        }
        solta = false;
        atual = Some((comeco, vai, aqui + mede));
    }
    linhas
}
