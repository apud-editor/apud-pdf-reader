//! O desenho de cada anotação (/AP), para os outros leitores a mostrarem igual. Vai pronto dentro do PDF: sem ele, cada
//! programa inventa o seu, e alguns não mostram nada.

use crate::letra::{escrita, largura, Letra};
use crate::{cores, Cor, Quadro};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};
use std::fmt::Write;

/// Cinza-escuro, o do texto da página (`--pg-texto`).
const TINTA: &str = "0.149 0.149 0.149";
pub const LETRA: f64 = 14.0;
const ENTRELINHA: f64 = 1.4;
const MARGEM: f64 = 2.0;

pub fn quatro(q: &Quadro) -> Object {
    Object::Array([q.x1, q.y1, q.x2, q.y2].iter().map(|n| Object::Real(*n)).collect())
}

fn formulario(caixa: &Quadro, recursos: Dictionary, desenho: String) -> Stream {
    let d = dictionary! {
        "Type" => "XObject", "Subtype" => "Form", "FormType" => 1, "BBox" => quatro(caixa), "Resources" => recursos,
    };
    Stream::new(d, desenho.into_bytes())
}

/// Multiplicar deixa o texto de baixo aparecer, como uma caneta marca-texto.
fn multiplicando() -> Dictionary {
    let estado = dictionary! { "Type" => "ExtGState", "BM" => "Multiply", "CA" => 1, "ca" => 1, "AIS" => false };
    dictionary! { "ExtGState" => dictionary! { "Grifo" => estado } }
}

pub fn pintado(quadros: &[Quadro], caixa: &Quadro, cor: Cor) -> Stream {
    let [r, g, b] = cores::rgb(cor);
    let mut s = format!("/Grifo gs {r} {g} {b} rg\n");
    for q in quadros {
        let _ = writeln!(s, "{} {} {} {} re f", q.x1, q.y1, curto(q.x2 - q.x1), curto(q.y2 - q.y1));
    }
    formulario(caixa, multiplicando(), s)
}

/// `cantos`: os de cada linha do trecho, na ordem de `folha::cantos`, para o traço ficar embaixo das letras também
/// quando o texto está deitado.
pub fn sublinhado(cantos: &[[(f64, f64); 4]], caixa: &Quadro) -> Stream {
    let mut s = format!("{TINTA} RG\n");
    for [cima, _, esquerda, direita] in cantos {
        let (sobe_x, sobe_y) = (cima.0 - esquerda.0, cima.1 - esquerda.1);
        let grossura = curto((sobe_x.hypot(sobe_y) * 0.06).max(0.6));
        let ponto = |p: &(f64, f64)| format!("{} {}", curto(p.0 + sobe_x * 0.1), curto(p.1 + sobe_y * 0.1));
        let _ = writeln!(s, "{grossura} w {} m {} l S", ponto(esquerda), ponto(direita));
    }
    formulario(caixa, Dictionary::new(), s)
}

fn curto(n: f64) -> f64 {
    crate::ler::arredondar(n)
}

/// O texto escrito na página, com a `fonte` que está no PDF, e o tamanho em que ele coube.
pub fn escrito(linhas: &[Vec<Letra>], q: &Quadro, giro: i64, fonte: ObjectId) -> (Stream, f64) {
    let (largo, alto) = if giro % 180 == 0 { (q.x2 - q.x1, q.y2 - q.y1) } else { (q.y2 - q.y1, q.x2 - q.x1) };
    let mut letra = LETRA;
    let mut partidas = partir(linhas, largo - 2.0 * MARGEM, letra);
    // Diminui até caber: texto cortado é texto perdido para quem abre em outro programa.
    while letra > 4.0 && !cabe(&partidas, alto, letra) {
        letra -= 0.5;
        partidas = partir(linhas, largo - 2.0 * MARGEM, letra);
    }
    let mut s = format!("BT {TINTA} rg /Archivo {letra} Tf {} TL {MARGEM} {} Td\n", curto(letra * ENTRELINHA), curto(alto - MARGEM - letra));
    for (i, linha) in partidas.iter().enumerate() {
        if i > 0 {
            s.push_str("T* ");
        }
        let _ = writeln!(s, "<{}> Tj", escrita(linha));
    }
    s.push_str("ET");
    let mut desenho = formulario(&Quadro { x1: 0.0, y1: 0.0, x2: largo, y2: alto }, dictionary! { "Font" => dictionary! { "Archivo" => fonte } }, s);
    // A página girada mostra o texto em pé.
    let em_pe: Option<[i64; 6]> = match giro {
        90 => Some([0, 1, -1, 0, 0, 0]),
        180 => Some([-1, 0, 0, -1, 0, 0]),
        270 => Some([0, -1, 1, 0, 0, 0]),
        _ => None,
    };
    if let Some(m) = em_pe {
        desenho.dict.set("Matrix", Object::Array(m.map(Object::Integer).to_vec()));
    }
    (desenho, letra)
}

/// Só a altura: `partir` já deu a cada linha a largura da caixa.
fn cabe(linhas: &[Vec<Letra>], alto: f64, letra: f64) -> bool {
    linhas.len() as f64 * letra * ENTRELINHA <= alto + letra * (ENTRELINHA - 1.0)
}

/// Onde cada linha acaba. A tela faz a mesma conta (src/anotacoes/pagina/linhas-do-texto.ts), para o texto sair igual nos
/// outros leitores; os dois lados leem os mesmos exemplos, em testes/contratos/texto-na-pagina.json.
pub fn partir(paragrafos: &[Vec<Letra>], largo: f64, letra: f64) -> Vec<Vec<Letra>> {
    let mut saida = Vec::new();
    for p in paragrafos {
        let mut poe = |de: usize, ate: usize| {
            let fim = p[de..ate].iter().rposition(|l| l.qual != ' ').map_or(de, |i| de + i + 1);
            saida.push(p[de..fim].to_vec());
        };
        let (mut comeco, mut quebra) = (0, 0);
        for i in 0..p.len() {
            if i > comeco && pode_acabar(p, i) {
                quebra = i;
            }
            // O espaço do fim da linha não conta: ele não se vê. A palavra maior que a linha se parte onde a linha acaba.
            while p[i].qual != ' ' && i > comeco && largura(&p[comeco..=i], letra) > largo {
                let ate = if quebra > comeco { quebra } else { i };
                poe(comeco, ate);
                comeco = ate;
            }
        }
        poe(comeco, p.len());
    }
    saida
}

/// Se a linha pode acabar antes da letra `i`: depois de um espaço ou, como numa caixa de texto do navegador, de um traço
/// no meio da palavra.
fn pode_acabar(p: &[Letra], i: usize) -> bool {
    let (antes, esta) = (p[i - 1].qual, p[i].qual);
    if esta == ' ' {
        return false;
    }
    match antes {
        ' ' => true,
        // "-5" é um número, e não duas partes de uma palavra.
        '-' if esta.is_numeric() && (i == 1 || p[i - 2].qual == ' ') => false,
        '-' | '–' | '—' | '?' | '…' => esta.is_alphanumeric(),
        _ => false,
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::letra;
    use serde_json::json;

    fn tamanho_de(texto: &str, x2: f64, y2: f64) -> f64 {
        escrito(&letra::ler(texto).unwrap(), &Quadro { x1: 0.0, y1: 0.0, x2, y2 }, 0, (1, 0)).1
    }

    #[test]
    fn o_texto_que_cabe_fica_no_tamanho_de_sempre_e_o_grande_diminui() {
        assert_eq!(tamanho_de("comprar terra", 120.0, 20.0), LETRA);
        assert!(tamanho_de("comprar terra, um vaso maior e a manta que faltou", 120.0, 20.0) < LETRA);
        assert!(tamanho_de("uma\nduas\ntrês", 120.0, 20.0) < LETRA);
    }

    /// Os mesmos que a tela lê (src/anotacoes/pagina/linhas-do-texto.test.ts).
    #[test]
    fn as_linhas_acabam_onde_a_tela_mostra() {
        let caminho = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../testes/contratos/texto-na-pagina.json");
        let exemplos: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(caminho).unwrap()).unwrap();
        for e in exemplos.as_array().unwrap() {
            let (texto, largo) = (e["texto"].as_str().unwrap(), e["largura"].as_f64().unwrap());
            let linhas = partir(&letra::ler(texto).unwrap(), largo - 2.0 * MARGEM, LETRA);
            let escritas: Vec<String> = linhas.iter().map(|l| l.iter().map(|x| x.qual).collect()).collect();
            assert_eq!(json!(escritas), e["linhas"], "{texto:?}");
        }
    }

    #[test]
    fn a_palavra_comprida_se_parte_e_a_letra_continua_do_mesmo_tamanho() {
        assert_eq!(tamanho_de("www.exemplo.com.br/hortas/manjericao", 120.0, 63.0), LETRA);
    }
}
