//! O desenho de cada anotação (/AP), para os outros leitores a mostrarem igual. Vai pronto dentro do PDF: sem ele, cada
//! programa inventa o seu, e alguns não mostram nada.

use crate::{cores, Cor, Quadro};
use lopdf::{dictionary, Dictionary, Object, Stream};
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

/// O texto escrito na página. `None` se há letra que a Helvetica de todo leitor de PDF não tem (grego, emoji…): sem
/// desenho pronto, cada leitor usa a letra que tiver, em vez de mostrar um quadradinho nosso.
pub fn escrito(texto: &str, q: &Quadro, giro: i64) -> Option<(Stream, f64)> {
    let linhas: Vec<Vec<u8>> = texto.split('\n').map(|l| l.chars().map(no_windows_1252).collect()).collect::<Option<_>>()?;
    let (largo, alto) = if giro % 180 == 0 { (q.x2 - q.x1, q.y2 - q.y1) } else { (q.y2 - q.y1, q.x2 - q.x1) };
    let mut letra = LETRA;
    let mut partidas = partir(&linhas, largo - 2.0 * MARGEM, letra);
    // Diminui até caber: texto cortado é texto perdido para quem abre em outro programa.
    while letra > 4.0 && !cabe(&partidas, alto, letra) {
        letra -= 0.5;
        partidas = partir(&linhas, largo - 2.0 * MARGEM, letra);
    }
    let mut s = format!("BT {TINTA} rg /Helv {letra} Tf {} TL {MARGEM} {} Td\n", curto(letra * ENTRELINHA), curto(alto - MARGEM - letra));
    for (i, linha) in partidas.iter().enumerate() {
        if i > 0 {
            s.push_str("T* ");
        }
        let letras = linha.iter().fold(String::new(), |mut s, b| {
            let _ = write!(s, "{b:02X}");
            s
        });
        let _ = writeln!(s, "<{letras}> Tj");
    }
    s.push_str("ET");
    let mut desenho = formulario(&Quadro { x1: 0.0, y1: 0.0, x2: largo, y2: alto }, dictionary! { "Font" => fontes() }, s);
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
    Some((desenho, letra))
}

pub fn fontes() -> Dictionary {
    let helvetica = dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" };
    dictionary! { "Helv" => helvetica }
}

/// Só a altura: `partir` já deu a cada linha a largura da caixa.
fn cabe(linhas: &[Vec<u8>], alto: f64, letra: f64) -> bool {
    linhas.len() as f64 * letra * ENTRELINHA <= alto + letra * (ENTRELINHA - 1.0)
}

/// Onde cada linha acaba. A tela faz a mesma conta (src/anotacoes/pagina/linhas-do-texto.ts), para o texto sair igual nos
/// outros leitores; os dois lados leem os mesmos exemplos, em testes/contratos/texto-na-pagina.json.
fn partir(paragrafos: &[Vec<u8>], largo: f64, letra: f64) -> Vec<Vec<u8>> {
    let mut saida = Vec::new();
    for p in paragrafos {
        let mut poe = |de: usize, ate: usize| {
            let fim = p[de..ate].iter().rposition(|b| *b != b' ').map_or(de, |i| de + i + 1);
            saida.push(p[de..fim].to_vec());
        };
        let (mut comeco, mut quebra) = (0, 0);
        for i in 0..p.len() {
            if i > comeco && pode_acabar(p, i) {
                quebra = i;
            }
            // O espaço do fim da linha não conta: ele não se vê. A palavra maior que a linha se parte onde a linha acaba.
            while p[i] != b' ' && i > comeco && largura(&p[comeco..=i], letra) > largo {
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
fn pode_acabar(p: &[u8], i: usize) -> bool {
    if p[i] == b' ' {
        return false;
    }
    match p[i - 1] {
        b' ' => true,
        // "-5" é um número, e não duas partes de uma palavra.
        b'-' if p[i].is_ascii_digit() && (i == 1 || p[i - 2] == b' ') => false,
        // Os do meio são, no Windows-1252, as reticências, o travessão menor e o maior.
        b'-' | b'?' | 0x85 | 0x96 | 0x97 => letra_ou_numero(p[i]),
        _ => false,
    }
}

fn letra_ou_numero(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, 0x83 | 0x88 | 0x8a | 0x8c | 0x8e | 0x9a | 0x9c | 0x9e | 0x9f | 0xaa | 0xb2 | 0xb3 | 0xb5 | 0xb9 | 0xba | 0xbc..=0xbe) || (b >= 0xc0 && b != 0xd7 && b != 0xf7)
}

fn largura(letras: &[u8], letra: f64) -> f64 {
    letras.iter().map(|b| LARGURAS[b.saturating_sub(32) as usize] as f64).sum::<f64>() * letra / 1000.0
}

/// As letras que a Helvetica de todo leitor tem.
fn no_windows_1252(c: char) -> Option<u8> {
    const ESPECIAIS: &str = "€\u{81}‚ƒ„…†‡ˆ‰Š‹Œ\u{8d}Ž\u{8f}\u{90}‘’“”•–—˜™š›œ\u{9d}žŸ";
    match c {
        '\t' => Some(b' '),
        ' '..='~' | '\u{a0}'..='ÿ' => Some(c as u32 as u8),
        '\u{80}'..='\u{9f}' => None,
        _ => ESPECIAIS.chars().position(|e| e == c).map(|i| 0x80 + i as u8),
    }
}

/// A largura de cada letra da Helvetica, do espaço em diante, em milésimos do tamanho. São medidas públicas da Adobe.
#[rustfmt::skip]
const LARGURAS: [u16; 224] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
    556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350,
    556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, 350, 222, 222, 333, 333, 350, 556, 1000,
    333, 1000, 500, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722,
    667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584,
    611, 556, 556, 556, 556, 500, 556, 500,
];

#[cfg(test)]
mod testes {
    use super::*;

    const CAIXA: Quadro = Quadro { x1: 0.0, y1: 0.0, x2: 120.0, y2: 20.0 };

    #[test]
    fn o_texto_que_cabe_fica_no_tamanho_de_sempre_e_o_grande_diminui() {
        assert_eq!(escrito("comprar terra", &CAIXA, 0).unwrap().1, LETRA);
        assert!(escrito("comprar terra, um vaso maior e a manta que faltou", &CAIXA, 0).unwrap().1 < LETRA);
        assert!(escrito("uma\nduas\ntrês", &CAIXA, 0).unwrap().1 < LETRA);
    }

    #[test]
    fn as_letras_que_a_helvetica_nao_tem_ficam_para_o_leitor() {
        assert!(escrito("ação “aspas” — €", &CAIXA, 0).is_some());
        assert!(escrito("planta 🌱", &CAIXA, 0).is_none());
        assert!(escrito("αβγ", &CAIXA, 0).is_none());
    }

    /// Os mesmos que a tela lê (src/anotacoes/pagina/linhas-do-texto.test.ts).
    #[test]
    fn as_linhas_acabam_onde_a_tela_mostra() {
        let caminho = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../testes/contratos/texto-na-pagina.json");
        let exemplos: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(caminho).unwrap()).unwrap();
        for e in exemplos.as_array().unwrap() {
            let (texto, largo) = (e["texto"].as_str().unwrap(), e["largura"].as_f64().unwrap());
            let paragrafos: Vec<Vec<u8>> = texto.split('\n').map(|l| l.chars().map(|c| no_windows_1252(c).unwrap()).collect()).collect();
            let certas: Vec<Vec<u8>> = e["linhas"].as_array().unwrap().iter().map(|l| l.as_str().unwrap().chars().map(|c| no_windows_1252(c).unwrap()).collect()).collect();
            assert_eq!(partir(&paragrafos, largo - 2.0 * MARGEM, LETRA), certas, "{texto:?}");
        }
    }

    #[test]
    fn a_palavra_comprida_se_parte_e_a_letra_continua_do_mesmo_tamanho() {
        let caixa = Quadro { x1: 0.0, y1: 0.0, x2: 120.0, y2: 63.0 };
        assert_eq!(escrito("www.exemplo.com.br/hortas/manjericao", &caixa, 0).unwrap().1, LETRA);
    }
}
