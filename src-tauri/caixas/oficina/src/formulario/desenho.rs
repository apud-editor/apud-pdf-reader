//! O desenho de um campo preenchido, feito de novo a cada mudança. Sem ele, o que a pessoa escreveu só apareceria nos
//! programas que redesenham os campos por conta própria.

use super::letras::{cor, Escolhida};
use super::Alinhar;
use crate::aparencia::partir;
use crate::documento::Documento;
use crate::ler::arredondar;
use crate::letra::{largura, Letra};
use crate::Quadro;
use lopdf::{dictionary, Dictionary, Object, Stream};
use std::fmt::Write;

/// O tamanho da letra quando o PDF não diz nenhum. A tela faz a mesma conta (src/formulario/letra.ts), e os dois lados leem
/// os mesmos exemplos, em testes/contratos/letra-do-campo.json.
const LETRA: f64 = 12.0;
const MENOR: f64 = 4.0;
const ENTRELINHA: f64 = 1.2;
/// Quanto da altura do campo uma letra pode tomar: quando o tamanho é livre, e quando o PDF o disse.
const FOLGA_LIVRE: f64 = 1.35;
const FOLGA: f64 = 1.1;
/// Do meio da linha até o pé da letra, no tamanho 1.
const PE: f64 = 0.36;
/// Do alto da linha até o pé da letra.
const ALTO: f64 = 0.93;
/// O fundo do que está escolhido numa lista, o mesmo azul dos outros programas.
const ESCOLHIDO: &str = "0.6 0.757 0.855 rg";

/// Quanto o texto do campo está deitado, no sentido contrário ao do relógio.
pub fn giro(doc: &Documento, d: &Dictionary) -> u16 {
    let mk = doc.campo(d, "MK").and_then(|m| doc.dicionario(m));
    let r = mk.and_then(|m| doc.campo(m, "R")).and_then(|o| o.as_i64().ok()).unwrap_or(0).rem_euclid(360);
    if r % 90 == 0 { r as u16 } else { 0 }
}

/// O tamanho com que uma linha começa, antes de ver se o texto cabe.
fn sem_texto(alto: f64, pedido: f64) -> f64 {
    if pedido > 0.0 { pedido.min(alto / FOLGA) } else { LETRA.min(alto / FOLGA_LIVRE) }
}

/// Uma linha só: a letra diminui até o texto caber. O que ficasse cortado se perderia no papel e nos outros programas.
fn numa_linha(linha: &[Letra], cabe: f64, alto: f64, pedido: f64) -> f64 {
    let tamanho = sem_texto(alto, pedido);
    let larga = largura(linha, tamanho);
    if larga > cabe { (tamanho * cabe / larga).max(MENOR.min(tamanho)) } else { tamanho }
}

/// Várias linhas, já partidas onde cada uma acaba.
fn em_varias_linhas(linhas: &[Vec<Letra>], largo: f64, alto: f64, pedido: f64) -> (Vec<Vec<Letra>>, f64) {
    let mut tamanho = if pedido > 0.0 { pedido } else { LETRA };
    let mut partidas = partir(linhas, largo, tamanho);
    while tamanho > MENOR && partidas.len() as f64 * tamanho * ENTRELINHA > alto {
        tamanho = (tamanho - 0.5).max(MENOR);
        partidas = partir(linhas, largo, tamanho);
    }
    (partidas, tamanho)
}

fn nas_casas(casa: f64, alto: f64, pedido: f64) -> f64 {
    sem_texto(alto, pedido).min(casa * 1.5)
}

enum Borda {
    Inteira,
    Tracejada(Vec<f64>),
    SoEmbaixo,
}

/// A caixa do campo: o tamanho dela, já com o texto em pé, o fundo e a borda.
pub struct Caixa {
    largo: f64,
    alto: f64,
    giro: u16,
    fundo: Option<String>,
    cor_da_borda: Option<String>,
    grossura: f64,
    borda: Borda,
}

impl Caixa {
    pub fn de(doc: &Documento, d: &Dictionary, q: &Quadro) -> Self {
        let numeros = |o: Option<&Object>| -> Vec<f64> {
            let Some(Object::Array(v)) = o else { return Vec::new() };
            v.iter().filter_map(|n| doc.seguir(n)?.as_float_f64().ok()).filter(|n| n.is_finite()).collect()
        };
        let mk = doc.campo(d, "MK").and_then(|m| doc.dicionario(m));
        let da_caixa = |chave: &str| cor(&numeros(mk.and_then(|m| doc.campo(m, chave))));
        let bs = doc.campo(d, "BS").and_then(|b| doc.dicionario(b));
        let grossura = match bs {
            Some(b) => doc.campo(b, "W").and_then(|o| o.as_float_f64().ok()),
            None => numeros(doc.campo(d, "Border")).get(2).copied(),
        };
        let borda = match bs.and_then(|b| doc.campo(b, "S")).and_then(|o| o.as_name().ok()) {
            Some(b"D") => {
                let traco: Vec<f64> = numeros(bs.and_then(|b| doc.campo(b, "D"))).into_iter().filter(|n| *n > 0.0).take(4).collect();
                Borda::Tracejada(if traco.is_empty() { vec![3.0] } else { traco })
            }
            Some(b"U") => Borda::SoEmbaixo,
            _ => Borda::Inteira,
        };
        let giro = giro(doc, d);
        let (l, a) = (q.x2 - q.x1, q.y2 - q.y1);
        let (largo, alto) = if giro.is_multiple_of(180) { (l, a) } else { (a, l) };
        let grossura = grossura.filter(|g| g.is_finite()).unwrap_or(1.0).clamp(0.0, largo.min(alto) / 4.0);
        Self { largo, alto, giro, fundo: da_caixa("BG"), cor_da_borda: da_caixa("BC").filter(|_| grossura > 0.0), grossura, borda }
    }

    fn margem(&self) -> f64 {
        if self.cor_da_borda.is_some() { self.grossura + 2.0 } else { 2.0 }
    }

    fn pintada(&self, redonda: bool) -> String {
        let (l, a, g) = (self.largo, self.alto, self.grossura);
        let caminho = |s: &mut String, folga: f64, fim: &str| {
            if redonda {
                circulo(s, l / 2.0, a / 2.0, l.min(a) / 2.0 - folga);
            } else {
                let _ = write!(s, "{} {} {} {} re", n(folga), n(folga), n(l - 2.0 * folga), n(a - 2.0 * folga));
            }
            let _ = writeln!(s, " {fim}");
        };
        let mut s = String::new();
        if let Some(fundo) = &self.fundo {
            let _ = writeln!(s, "{fundo}");
            caminho(&mut s, 0.0, "f");
        }
        if let Some(cor) = &self.cor_da_borda {
            let _ = writeln!(s, "{} {} w", em_traco(cor), n(g));
            match &self.borda {
                Borda::SoEmbaixo => {
                    let _ = writeln!(s, "0 {} m {} {} l S", n(g / 2.0), n(l), n(g / 2.0));
                    return s;
                }
                Borda::Tracejada(traco) => {
                    let _ = writeln!(s, "[{}] 0 d", traco.iter().map(|t| n(*t).to_string()).collect::<Vec<_>>().join(" "));
                }
                Borda::Inteira => {}
            }
            caminho(&mut s, g / 2.0, "S");
        }
        s
    }

    /// `dentro` é o que muda no campo. Os outros programas procuram este trecho para trocá-lo.
    fn fechada(&self, dentro: &str, recursos: Dictionary) -> Stream {
        let m = self.grossura.max(1.0).min(self.largo.min(self.alto) / 4.0);
        let recorte = format!("{} {} {} {} re W n", n(m), n(m), n(self.largo - 2.0 * m), n(self.alto - 2.0 * m));
        let dentro = if dentro.is_empty() { String::new() } else { format!("q\n{recorte}\n{dentro}Q\n") };
        self.envelope(format!("q\n{}Q\n/Tx BMC\n{dentro}EMC\n", self.pintada(false)), recursos)
    }

    fn envelope(&self, desenho: String, recursos: Dictionary) -> Stream {
        let (l, a) = (n(self.largo), n(self.alto));
        let mut d = dictionary! {
            "Type" => "XObject", "Subtype" => "Form", "FormType" => 1, "Resources" => recursos,
            "BBox" => vec![Object::Integer(0), Object::Integer(0), Object::Real(l), Object::Real(a)],
        };
        let deitada: Option<[f64; 6]> = match self.giro {
            90 => Some([0.0, 1.0, -1.0, 0.0, a, 0.0]),
            180 => Some([-1.0, 0.0, 0.0, -1.0, l, a]),
            270 => Some([0.0, -1.0, 1.0, 0.0, 0.0, l]),
            _ => None,
        };
        if let Some(m) = deitada {
            d.set("Matrix", m.map(Object::Real).to_vec());
        }
        Stream::new(d, desenho.into_bytes())
    }

    fn comeco(&self, linha: &[Letra], tamanho: f64, alinhar: Alinhar) -> f64 {
        let (m, larga) = (self.margem(), largura(linha, tamanho));
        let sobra = self.largo - 2.0 * m - larga;
        match alinhar {
            Alinhar::Meio if sobra > 0.0 => m + sobra / 2.0,
            Alinhar::Fim if sobra > 0.0 => m + sobra,
            _ => m,
        }
    }

    /// Uma linha, no meio da altura do campo.
    pub fn uma_linha(&self, e: &Escolhida, cor: &str, pedido: f64, alinhar: Alinhar, recursos: Dictionary) -> Stream {
        let linha: Vec<Letra> = e.linhas.join(&e.linhas.iter().flatten().find(|l| l.qual == ' ').copied().into_iter().collect::<Vec<_>>()[..]);
        if linha.is_empty() {
            return self.fechada("", Dictionary::new());
        }
        let tamanho = numa_linha(&linha, self.largo - 2.0 * self.margem(), self.alto, pedido);
        let mut t = Texto::novo(e, cor, tamanho);
        t.linha(self.comeco(&linha, tamanho, alinhar), self.alto / 2.0 - PE * tamanho, &linha);
        self.fechada(&t.fim(), recursos)
    }

    /// Várias linhas, a partir do alto.
    pub fn varias_linhas(&self, e: &Escolhida, cor: &str, pedido: f64, alinhar: Alinhar, recursos: Dictionary) -> Stream {
        if e.linhas.iter().all(Vec::is_empty) {
            return self.fechada("", Dictionary::new());
        }
        let m = self.margem();
        let (partidas, tamanho) = em_varias_linhas(&e.linhas, self.largo - 2.0 * m, self.alto - 2.0 * m, pedido);
        let mut t = Texto::novo(e, cor, tamanho);
        for (i, linha) in partidas.iter().enumerate().filter(|(_, l)| !l.is_empty()) {
            let y = self.alto - m - (ALTO + i as f64 * ENTRELINHA) * tamanho;
            t.linha(self.comeco(linha, tamanho, alinhar), y, linha);
        }
        self.fechada(&t.fim(), recursos)
    }

    /// Cada letra no meio da casa dela.
    pub fn casas(&self, e: &Escolhida, cor: &str, pedido: f64, quantas: u32, recursos: Dictionary) -> Stream {
        let casa = self.largo / f64::from(quantas);
        let tamanho = nas_casas(casa, self.alto, pedido);
        let mut dentro = String::new();
        if let Some(borda) = &self.cor_da_borda {
            let _ = writeln!(dentro, "q {} {} w", em_traco(borda), n(self.grossura));
            for i in 1..quantas.min(1000) {
                let x = n(casa * f64::from(i));
                let _ = writeln!(dentro, "{x} 0 m {x} {} l S", n(self.alto));
            }
            dentro.push_str("Q\n");
        }
        let mut t = Texto::novo(e, cor, tamanho);
        for (i, l) in e.linhas.iter().flatten().take(quantas as usize).enumerate().filter(|(_, l)| l.qual != ' ') {
            let uma = std::slice::from_ref(l);
            t.linha(casa * i as f64 + (casa - largura(uma, tamanho)) / 2.0, self.alto / 2.0 - PE * tamanho, uma);
        }
        dentro.push_str(&t.fim());
        self.fechada(&dentro, recursos)
    }

    /// Uma opção por linha, com as escolhidas pintadas. Começa numa altura em que a primeira escolhida apareça.
    pub fn lista(&self, e: &Escolhida, cor: &str, pedido: f64, escolhidas: &[usize], recursos: Dictionary) -> (Stream, usize) {
        let m = self.margem();
        let tamanho = if pedido > 0.0 { pedido } else { LETRA };
        let linha = tamanho * ENTRELINHA;
        let cabem = (((self.alto - 2.0 * m) / linha).floor() as usize).max(1);
        let primeira = escolhidas.first().map_or(0, |i| (i + 1).saturating_sub(cabem));
        let (mut fundo, mut t) = (format!("{ESCOLHIDO}\n"), Texto::novo(e, cor, tamanho));
        for (vez, i) in (primeira..e.linhas.len()).take(cabem + 1).enumerate() {
            let alto = self.alto - m - vez as f64 * linha;
            if escolhidas.contains(&i) {
                let _ = writeln!(fundo, "0 {} {} {} re f", n(alto - linha), n(self.largo), n(linha));
            }
            t.linha(m, alto - ALTO * tamanho, &e.linhas[i]);
        }
        (self.fechada(&format!("{fundo}{}", t.fim()), recursos), primeira)
    }

    /// A caixa de marcar ou a bolinha, para o PDF que não trouxe o desenho dela.
    pub fn marca(&self, redonda: bool, ligada: bool, cor: &str) -> Stream {
        let mut s = format!("q\n{}Q\n", self.pintada(redonda));
        let (x, y, lado) = (self.largo / 2.0, self.alto / 2.0, self.largo.min(self.alto));
        let tinta = if cor.is_empty() { "0 g" } else { cor };
        if ligada && redonda {
            let _ = writeln!(s, "q {tinta}");
            circulo(&mut s, x, y, lado * 0.25);
            s.push_str(" f Q\n");
        } else if ligada {
            let p = |dx: f64, dy: f64| format!("{} {}", n(x + dx * lado), n(y + dy * lado));
            let _ = writeln!(s, "q {} {} w 1 J 1 j {} m {} l {} l S Q", em_traco(tinta), n(lado * 0.12), p(-0.27, -0.02), p(-0.08, -0.21), p(0.28, 0.23));
        }
        self.envelope(s, Dictionary::new())
    }
}

/// O trecho do desenho que escreve letras.
struct Texto<'e> {
    letra: &'e Escolhida,
    s: String,
    onde: (f64, f64),
}

impl<'e> Texto<'e> {
    fn novo(letra: &'e Escolhida, cor: &str, tamanho: f64) -> Self {
        let cor = if cor.is_empty() { "0 g" } else { cor };
        Self { letra, s: format!("BT\n{cor}\n/{} {} Tf\n", letra.nome, n(tamanho)), onde: (0.0, 0.0) }
    }

    fn linha(&mut self, x: f64, y: f64, letras: &[Letra]) {
        let (x, y) = (n(x), n(y));
        let _ = writeln!(self.s, "{} {} Td <{}> Tj", n(x - self.onde.0), n(y - self.onde.1), self.letra.escrita(letras));
        self.onde = (x, y);
    }

    fn fim(mut self) -> String {
        self.s.push_str("ET\n");
        self.s
    }
}

fn n(x: f64) -> f64 {
    let x = arredondar(x);
    // "-0" é um número certo, mas feio de ler.
    if x == 0.0 { 0.0 } else { x }
}

/// A mesma cor, para o traço em vez do fundo.
fn em_traco(cor: &str) -> String {
    let (numeros, sinal) = cor.rsplit_once(' ').unwrap_or(("0", "g"));
    format!("{numeros} {}", sinal.to_uppercase())
}

fn circulo(s: &mut String, x: f64, y: f64, raio: f64) {
    const K: f64 = 0.5523;
    let r = raio.max(0.0);
    let p = |dx: f64, dy: f64| format!("{} {}", n(x + dx * r), n(y + dy * r));
    let _ = write!(s, "{} m", p(1.0, 0.0));
    for [a, b, c] in [[(1.0, K), (K, 1.0), (0.0, 1.0)], [(-K, 1.0), (-1.0, K), (-1.0, 0.0)], [(-1.0, -K), (-K, -1.0), (0.0, -1.0)], [(K, -1.0), (1.0, -K), (1.0, 0.0)]] {
        let _ = write!(s, " {} {} {} c", p(a.0, a.1), p(b.0, b.1), p(c.0, c.1));
    }
    s.push_str(" h");
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::letra;

    /// Os mesmos que a tela lê (src/formulario/letra.test.ts).
    #[test]
    fn a_letra_tem_o_tamanho_que_a_tela_mostra() {
        let caminho = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../testes/contratos/letra-do-campo.json");
        let exemplos: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(caminho).unwrap()).unwrap();
        for e in exemplos.as_array().unwrap() {
            let numero = |chave: &str| e[chave].as_f64().unwrap();
            let (texto, m, pedido) = (letra::ler(e["texto"].as_str().unwrap()).unwrap(), numero("margem"), numero("pedido"));
            let (largo, alto) = (numero("largo"), numero("alto"));
            let tamanho = match e["como"].as_str().unwrap() {
                "uma linha" => numa_linha(&texto[0], largo - 2.0 * m, alto, pedido),
                "várias linhas" => em_varias_linhas(&texto, largo - 2.0 * m, alto - 2.0 * m, pedido).1,
                _ => nas_casas(largo / numero("casas"), alto, pedido),
            };
            assert!((tamanho - numero("letra")).abs() < 0.005, "{e}: {tamanho}");
        }
    }
}
