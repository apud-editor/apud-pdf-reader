//! Escreve uma letra nova, no formato CFF, com os desenhos que se quiser. Só o preciso: sem dicas para telas antigas e
//! sem nada da letra de onde os desenhos vieram.

use super::contorno::{Contorno, Traco};
use std::collections::HashMap;
use std::sync::OnceLock;

/// Como o código do PDF chega ao desenho.
#[derive(Debug, Clone, PartialEq)]
pub enum Chave {
    Nome(Vec<u8>),
    /// Numa letra de dois bytes.
    Numero(u16),
}

#[derive(Debug, Clone)]
pub struct Sinal {
    pub chave: Chave,
    /// Quanto anda, em milésimos do tamanho da letra.
    pub largura: f64,
    pub contorno: Contorno,
}

/// `regua`: quantos pontos do desenho fazem o tamanho da letra. O sinal que falta entra sozinho, na frente, e `sinais`
/// vêm todos com nome ou todos com número, estes em ordem.
pub fn escrever(nome: &str, regua: f64, sinais: &[Sinal]) -> Option<Vec<u8>> {
    let com_numeros = matches!(sinais.first()?.chave, Chave::Numero(_));
    let desenhos: Vec<Vec<u8>> = std::iter::once(Some(desenho(0.0, &Contorno::default())))
        .chain(sinais.iter().map(|s| s.contorno.bom().then(|| desenho(s.largura * regua / 1000.0, &s.contorno))))
        .collect::<Option<_>>()?;
    let mut textos: Vec<&[u8]> = Vec::new();
    let mut lista = vec![0u8];
    if com_numeros {
        textos.extend([&b"Adobe"[..], b"Identity"]);
    }
    for s in sinais {
        let n = match &s.chave {
            Chave::Nome(n) => match do_formato(n) {
                Some(n) => n,
                None => {
                    textos.push(n);
                    u16::try_from(PROPRIOS + textos.len() - 1).ok()?
                }
            },
            Chave::Numero(n) => *n,
        };
        lista.extend(n.to_be_bytes());
    }
    let quantos = u16::try_from(desenhos.len()).ok()?;

    let mut b = vec![1, 0, 4, 4];
    lista_de(&mut b, &[nome.as_bytes()]);
    // Os lugares só se sabem no fim, mas ocupam sempre o mesmo espaço: escreve-se uma vez para medir e outra para valer.
    let topo = |lugares: [usize; 4]| {
        let [nomes, familias, de_quem, particular] = lugares;
        let mut d = Vec::new();
        if com_numeros {
            [PROPRIOS, PROPRIOS + 1, 0].iter().for_each(|n| inteiro(*n as i32, &mut d));
            d.extend([12, 30]);
        }
        if regua != 1000.0 {
            let ponto = 1.0 / regua;
            [ponto, 0.0, 0.0, ponto, 0.0, 0.0].iter().for_each(|n| com_virgula(*n, &mut d));
            d.extend([12, 7]);
        }
        caixa(sinais).iter().for_each(|n| inteiro(*n, &mut d));
        d.push(5);
        lugar(nomes, &mut d);
        d.push(15);
        if com_numeros {
            inteiro(65536, &mut d);
            d.extend([12, 34]);
            lugar(de_quem, &mut d);
            d.extend([12, 37]);
            lugar(familias, &mut d);
            d.extend([12, 36]);
        } else {
            // Nada de particular: tamanho zero, num lugar que existe.
            lugar(0, &mut d);
            lugar(particular, &mut d);
            d.push(18);
        }
        d
    };
    let com_o_topo = |lugares, onde_os_desenhos| {
        let mut d = topo(lugares);
        lugar(onde_os_desenhos, &mut d);
        d.push(17);
        d
    };
    let medida = com_o_topo([0; 4], 0).len();
    let mut meio = Vec::new();
    lista_de(&mut meio, &textos);
    lista_de(&mut meio, &[]);
    // A lista do topo tem dois de quantos, um de largura, oito de lugares.
    let base = b.len() + 11 + medida + meio.len();
    let mut fim = Vec::new();
    let nomes = base;
    fim.extend(lista);
    let de_quem = base + fim.len();
    if com_numeros {
        // Um trecho só: todos são da mesma família.
        fim.extend([3, 0, 1, 0, 0, 0]);
        fim.extend(quantos.to_be_bytes());
    }
    let familias = base + fim.len();
    if com_numeros {
        let mut f = Vec::new();
        lugar(0, &mut f);
        lugar(familias, &mut f);
        f.push(18);
        lista_de(&mut fim, &[&f]);
    }
    let onde_os_desenhos = base + fim.len();
    lista_de(&mut fim, &desenhos.iter().map(|d| &d[..]).collect::<Vec<_>>());
    lista_de(&mut b, &[&com_o_topo([nomes, familias, de_quem, onde_os_desenhos], onde_os_desenhos)]);
    b.extend(meio);
    debug_assert_eq!(b.len(), base);
    b.extend(fim);
    Some(b)
}

/// Os primeiros nomes são de uma lista fixa do formato; os do arquivo vêm depois.
pub const PROPRIOS: usize = 391;

/// O número de um nome dessa lista.
fn do_formato(n: &[u8]) -> Option<u16> {
    static LISTA: OnceLock<HashMap<&[u8], u16>> = OnceLock::new();
    let nomes = || include_str!("nomes-do-formato.txt").lines().filter(|l| !l.starts_with('#')).flat_map(|l| l.split(' ')).map(str::as_bytes);
    LISTA.get_or_init(|| nomes().zip(0..).collect()).get(n).copied()
}

fn lista_de(saida: &mut Vec<u8>, pedacos: &[&[u8]]) {
    saida.extend((pedacos.len() as u16).to_be_bytes());
    if pedacos.is_empty() {
        return;
    }
    saida.push(4);
    let mut lugar = 1u32;
    saida.extend(lugar.to_be_bytes());
    for p in pedacos {
        lugar += p.len() as u32;
        saida.extend(lugar.to_be_bytes());
    }
    pedacos.iter().for_each(|p| saida.extend_from_slice(p));
}

fn lugar(n: usize, saida: &mut Vec<u8>) {
    saida.push(29);
    saida.extend((n as i32).to_be_bytes());
}

fn inteiro(n: i32, saida: &mut Vec<u8>) {
    match n {
        -32768..=32767 => pequeno(n, saida),
        _ => lugar(n as usize, saida),
    }
}

fn pequeno(n: i32, saida: &mut Vec<u8>) {
    match n {
        -107..=107 => saida.push((n + 139) as u8),
        108..=1131 => saida.extend([((n - 108) >> 8) as u8 + 247, ((n - 108) & 0xff) as u8]),
        -1131..=-108 => saida.extend([((-n - 108) >> 8) as u8 + 251, ((-n - 108) & 0xff) as u8]),
        _ => {
            saida.push(28);
            saida.extend((n as i16).to_be_bytes());
        }
    }
}

/// Metade de um byte para cada algarismo.
fn com_virgula(n: f64, saida: &mut Vec<u8>) {
    if n == 0.0 {
        return pequeno(0, saida);
    }
    let mut metades: Vec<u8> = format!("{n:.12}").trim_end_matches('0').bytes().map(|c| match c {
        b'.' => 10,
        b'-' => 14,
        c => c - b'0',
    }).collect();
    metades.push(15);
    if metades.len() % 2 == 1 {
        metades.push(15);
    }
    saida.push(30);
    saida.extend(metades.chunks(2).map(|p| p[0] << 4 | p[1]));
}

fn caixa(sinais: &[Sinal]) -> [i32; 4] {
    let mut c = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    let mut ponto = |x: f64, y: f64| c = [c[0].min(x), c[1].min(y), c[2].max(x), c[3].max(y)];
    for t in sinais.iter().flat_map(|s| &s.contorno.0) {
        match *t {
            Traco::Mover(x, y) | Traco::Reta(x, y) => ponto(x, y),
            Traco::Curva([a, b, c, d, e, f]) => [(a, b), (c, d), (e, f)].iter().for_each(|(x, y)| ponto(*x, *y)),
        }
    }
    if c[0] > c[2] { [0; 4] } else { [c[0].floor(), c[1].floor(), c[2].ceil(), c[3].ceil()].map(|n| n as i32) }
}

/// Um sinal: quanto anda e as linhas dele. Cada ponto se escreve pela distância ao de antes, em números inteiros.
fn desenho(largura: f64, c: &Contorno) -> Vec<u8> {
    /// Quantos números cabem numa ordem.
    const CABEM: usize = 48;
    let mut b = Vec::new();
    numero(largura, &mut b);
    let mut aqui = (0i32, 0i32);
    let mut salto = |x: f64, y: f64| {
        let novo = (x.round() as i32, y.round() as i32);
        let d = [novo.0 - aqui.0, novo.1 - aqui.1];
        aqui = novo;
        d
    };
    // As retas e as curvas em fila dividem a mesma ordem.
    let (mut fila, mut ordem): (Vec<i32>, u8) = (Vec::new(), 0);
    let soltar = |fila: &mut Vec<i32>, ordem: u8, b: &mut Vec<u8>| {
        if !fila.is_empty() {
            fila.drain(..).for_each(|n| pequeno(n, b));
            b.push(ordem);
        }
    };
    for t in &c.0 {
        let (d, qual): (Vec<i32>, u8) = match *t {
            Traco::Mover(x, y) => (salto(x, y).to_vec(), 21),
            Traco::Reta(x, y) => (salto(x, y).to_vec(), 5),
            Traco::Curva([a, b, c, d, e, f]) => ([salto(a, b), salto(c, d), salto(e, f)].concat(), 8),
        };
        if qual != ordem || qual == 21 || fila.len() + d.len() > CABEM {
            soltar(&mut fila, ordem, &mut b);
            ordem = qual;
        }
        fila.extend(d);
    }
    soltar(&mut fila, ordem, &mut b);
    b.push(14);
    b
}

fn numero(n: f64, saida: &mut Vec<u8>) {
    let n = n.clamp(-32000.0, 32000.0);
    if (n - n.round()).abs() < 1e-3 {
        return pequeno(n.round() as i32, saida);
    }
    saida.push(255);
    saida.extend(((n * 65536.0).round() as i32).to_be_bytes());
}

#[cfg(test)]
mod testes {
    use super::super::programa::{Programa, Qual};
    use super::*;

    fn quadrado(lado: f64) -> Contorno {
        Contorno(vec![Traco::Mover(10.0, -20.0), Traco::Reta(lado, -20.0), Traco::Curva([lado, 5.0, 300.0, 400.0, lado, lado]), Traco::Reta(10.0, lado)])
    }

    #[test]
    fn o_que_se_escreve_se_le_de_volta() {
        for regua in [1000.0, 2048.0, 256.0] {
            let com_nome = [(b"A".to_vec(), 667.0, 1400.0), (b"g12".to_vec(), 278.25, 90.0)].map(|(n, largura, lado)| Sinal { chave: Chave::Nome(n), largura, contorno: quadrado(lado) });
            let b = escrever("AAAAAA+Horta", regua, &com_nome).unwrap();
            let p = Programa::ler(&b).unwrap();
            assert_eq!(p.quantos(), 3);
            for s in &com_nome {
                let Chave::Nome(n) = &s.chave else { unreachable!() };
                let g = p.pelo_nome(n).unwrap();
                assert!((p.largura(&g).unwrap() - s.largura).abs() < 0.01, "{regua}");
                assert_eq!(p.contorno(&g).unwrap(), s.contorno);
            }
            let com_numero = [(1, 500.0, 77.0), (700, 1000.0, 1300.0), (65535, 0.0, 5000.0)].map(|(n, largura, lado)| Sinal { chave: Chave::Numero(n), largura, contorno: quadrado(lado) });
            let b = escrever("AAAAAA+Horta", regua, &com_numero).unwrap();
            let p = Programa::ler(&b).unwrap();
            for s in &com_numero {
                let Chave::Numero(n) = s.chave else { unreachable!() };
                let g = p.pelo_numero(n.into()).unwrap();
                assert!((p.largura(&g).unwrap() - s.largura).abs() < 0.01);
                assert_eq!(p.contorno(&g).unwrap(), s.contorno);
            }
            assert_eq!(p.pelo_numero(0), Some(Qual::Lugar(0)));
            assert_eq!(p.pelo_numero(2), None);
        }
    }

    #[test]
    fn a_lista_do_formato_esta_inteira() {
        assert_eq!((do_formato(b".notdef"), do_formato(b"A"), do_formato(b"Semibold"), do_formato(b"g1")), (Some(0), Some(34), Some(PROPRIOS as u16 - 1), None));
    }

    #[test]
    fn o_espaco_nao_tem_tinta() {
        let b = escrever("L", 1000.0, &[Sinal { chave: Chave::Nome(b"space".to_vec()), largura: 250.0, contorno: Contorno::default() }]).unwrap();
        let p = Programa::ler(&b).unwrap();
        assert_eq!(p.contorno(&p.pelo_nome(b"space").unwrap()), Some(Contorno::default()));
    }
}
