//! O desenho de uma página escrito de novo quando tem algo que o PDF/A não aceita: uma ordem que não existe, um número que
//! não cabe, uma figura com a compressão antiga. O que se vê não muda.

use super::conferir::desenhos::{e_comando, e_intencao, parece_acabar};
use super::conferir::ordens::{jeito, Jeito};
use crate::cobrir::desenho::{comandos, escrever_nome, escrever_numero, escrever_valor, por_extenso, Comando, NaoSeLe, Valor};
use crate::cobrir::limpo::abrir_com;
use crate::inteiro::apertar;
use lopdf::{Dictionary, Object};

/// O que se achou num desenho.
#[derive(Debug, Default, PartialEq)]
pub struct Arrumado {
    /// `None`: está bom como está.
    pub novo: Option<Vec<u8>>,
    /// Pinta com as tintas da impressora, sem dizer de qual.
    pub tinta: bool,
}

pub fn arrumar(b: &[u8]) -> Result<Arrumado, NaoSeLe> {
    let mut saida = Vec::with_capacity(b.len());
    let (mut mudou, mut tinta) = (false, false);
    for c in comandos(b) {
        let mut c = c?;
        let torta = match jeito(&c) {
            Jeito::Bom => false,
            Jeito::Assim(v) => {
                c.valores = v;
                true
            }
            Jeito::Nada => {
                mudou = true;
                continue;
            }
        };
        let nome0 = c.valores.first().and_then(Valor::nome);
        tinta |= matches!(c.nome, b"k" | b"K") || matches!(c.nome, b"cs" | b"CS") && nome0 == Some(b"DeviceCMYK");
        match c.nome {
            b"BI" => {
                let Some(Valor::Dicionario(d)) = c.valores.first() else { return Err(NaoSeLe) };
                tinta |= d.iter().any(|(k, v)| k == b"ColorSpace" && fala_de_tinta(v));
                match figura(&c, d)? {
                    Some(nova) => {
                        saida.extend(nova);
                        mudou = true;
                    }
                    None => c.escrever(&mut saida),
                }
            }
            // O jeito de acertar as cores que não existe não vale, e uma ordem que não existe não desenha.
            b"ri" if !nome0.is_some_and(e_intencao) => mudou = true,
            n if !e_comando(n) => mudou = true,
            _ if torta || c.comentado || mal_escrito(&c) => {
                mudou = true;
                for v in &c.valores {
                    escrever_valor(v, &mut saida);
                    saida.push(b' ');
                }
                saida.extend_from_slice(c.nome);
                saida.push(b'\n');
            }
            _ => c.escrever(&mut saida),
        }
    }
    Ok(Arrumado { novo: mudou.then_some(saida), tinta })
}

fn mal_escrito(c: &Comando) -> bool {
    super::conferir::defeitos(c.escrito).next().is_some()
}

fn fala_de_tinta(v: &Valor) -> bool {
    match v {
        Valor::Nome(n) => matches!(&n[..], b"DeviceCMYK" | b"CMYK"),
        Valor::Lista(v) => v.iter().any(fala_de_tinta),
        _ => false,
    }
}

/// A figura escrita no meio do desenho. `None`: está boa.
fn figura(c: &Comando, d: &[(Vec<u8>, Valor)]) -> Result<Option<Vec<u8>>, NaoSeLe> {
    fn inteiro(n: &[u8]) -> &[u8] {
        match n {
            b"AHx" => b"ASCIIHexDecode",
            b"A85" => b"ASCII85Decode",
            b"LZW" => b"LZWDecode",
            b"Fl" => b"FlateDecode",
            b"RL" => b"RunLengthDecode",
            b"CCF" => b"CCITTFaxDecode",
            b"DCT" => b"DCTDecode",
            n => n,
        }
    }
    let campo = |k: &[u8]| d.iter().find(|(c, _)| c == k).map(|(_, v)| v);
    let filtros: Vec<&[u8]> = match campo(b"Filter") {
        Some(Valor::Nome(n)) => vec![inteiro(n)],
        Some(Valor::Lista(v)) => v.iter().filter_map(Valor::nome).map(inteiro).collect(),
        _ => Vec::new(),
    };
    let antiga = filtros.contains(&&b"LZWDecode"[..]) || c.figura.is_some_and(parece_acabar);
    let ruim = |k: &[u8], v: &Valor| (k == b"Interpolate" && *v != Valor::Logico(false)) || (k == b"Intent" && !v.nome().is_some_and(e_intencao));
    if !antiga && !d.iter().any(|(k, v)| ruim(k, v)) && !c.comentado && !mal_escrito(c) {
        return Ok(None);
    }
    let bytes = c.figura.ok_or(NaoSeLe)?;
    let mut saida = b"BI\n".to_vec();
    for (k, v) in d.iter().filter(|(k, v)| !ruim(k, v) && !(antiga && matches!(&k[..], b"Filter" | b"DecodeParms")) && k != b"Length") {
        escrever_nome(k, &mut saida);
        saida.push(b' ');
        escrever_valor(v, &mut saida);
        saida.push(b'\n');
    }
    if antiga {
        let mut dito = Dictionary::new();
        dito.set("Filter", Object::Array(filtros.iter().map(|f| Object::Name(f.to_vec())).collect()));
        if let Some(p) = campo(b"DecodeParms") {
            dito.set("DecodeParms", em_objeto(p));
        }
        // Em letras, para nenhum leitor achar o fim da figura no meio dela.
        let hex: String = apertar(&abrir_com(dito, bytes.to_vec()).ok_or(NaoSeLe)?).iter().map(|b| format!("{b:02x}")).collect();
        saida.extend_from_slice(b"/Filter [/AHx /Fl]\nID ");
        saida.extend_from_slice(hex.as_bytes());
        saida.extend_from_slice(b">\nEI\n");
    } else {
        saida.extend_from_slice(b"ID ");
        saida.extend_from_slice(bytes);
        saida.extend_from_slice(b"\nEI\n");
    }
    Ok(Some(saida))
}

fn em_objeto(v: &Valor) -> Object {
    match v {
        Valor::Numero(n) if n.fract() == 0.0 => Object::Integer(*n as i64),
        Valor::Numero(n) => Object::Real(*n),
        Valor::Nome(n) => Object::Name(por_extenso(n).to_vec()),
        Valor::Texto(t) => Object::string_literal(t.clone()),
        Valor::Lista(v) => Object::Array(v.iter().map(em_objeto).collect()),
        Valor::Dicionario(d) => Object::Dictionary(d.iter().map(|(k, v)| (k.clone(), em_objeto(v))).collect()),
        Valor::Logico(l) => Object::Boolean(*l),
        Valor::Nada => Object::Null,
    }
}

/// O desenho de um sinal, com outra largura escrita no começo dele.
pub fn com_largura(b: &[u8], largura: f64) -> Option<Vec<u8>> {
    let mut saida = Vec::new();
    let mut dita = false;
    for c in comandos(b) {
        let c = c.ok()?;
        if matches!(c.nome, b"d0" | b"d1") {
            if dita {
                continue;
            }
            // Tem de vir antes de tudo.
            let antes = std::mem::take(&mut saida);
            for (i, v) in c.valores.iter().enumerate() {
                match i {
                    0 => escrever_numero(largura, &mut saida),
                    _ => escrever_valor(v, &mut saida),
                }
                saida.push(b' ');
            }
            saida.extend_from_slice(c.nome);
            saida.push(b'\n');
            saida.extend(antes);
            dita = true;
        } else {
            c.escrever(&mut saida);
        }
    }
    if !dita {
        let mut antes = Vec::new();
        escrever_numero(largura, &mut antes);
        antes.extend_from_slice(b" 0 d0\n");
        saida.splice(0..0, antes);
    }
    Some(saida)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn arrumado(b: &str) -> Option<String> {
        arrumar(b.as_bytes()).unwrap().novo.map(|n| String::from_utf8_lossy(&n).into_owned())
    }

    #[test]
    fn so_mexe_no_que_precisa() {
        assert_eq!(arrumado("q 1 0 0 1 0 0 cm /Im0 Do Q BT (a) Tj ET /Perceptual ri"), None);
        assert_eq!(arrumado("q /Horta ri 1 w xis Q").unwrap(), "q\n1 w\nQ\n");
        assert_eq!(arrumado("BT <616> Tj ET").unwrap(), "BT\n<6160> Tj\nET\n");
        // Um valor a mais, e um comentário colado: cada leitor entende uma coisa.
        assert_eq!(arrumado("/F1 14 12 Tf 1245.1\r5 0 d0 q%horta\nQ").unwrap(), "5 0 d0\nq\nQ\n");
        assert!(arrumar(b"0 0 0 1 k").unwrap().tinta && arrumar(b"/DeviceCMYK cs").unwrap().tinta && !arrumar(b"0 g").unwrap().tinta);
        assert!(arrumar(b"q (sem fim").is_err());
    }

    #[test]
    fn a_figura_do_meio_perde_a_compressao_antiga() {
        // Os bytes 0 e 255 em LZW: limpar, 0, 255, fim.
        let velha = b"q BI /W 2 /H 1 /BPC 8 /CS /G /F /LZW /I true ID \x80\x00\x1f\xf0\x10 EI Q";
        let nova = arrumar(velha).unwrap().novo.unwrap();
        let c: Vec<_> = comandos(&nova).map(Result::unwrap).collect();
        assert_eq!(c.iter().map(|c| c.nome).collect::<Vec<_>>(), [&b"q"[..], b"BI", b"Q"]);
        assert_eq!(arrumar(&nova).unwrap().novo, None);
        let hex = c[1].figura.unwrap();
        let mut d = Dictionary::new();
        d.set("Filter", Object::Array(vec![Object::Name(b"ASCIIHexDecode".to_vec()), Object::Name(b"FlateDecode".to_vec())]));
        assert_eq!(abrir_com(d, hex.to_vec()).unwrap(), [0, 255]);
    }

    #[test]
    fn a_largura_muda_so_no_comeco() {
        assert_eq!(com_largura(b"500 0 0 0 10 10 d1 0 0 10 10 re f", 612.0).unwrap(), b"612 0 0 0 10 10 d1\n0 0 10 10 re\nf\n");
        assert_eq!(com_largura(b"0 0 5 5 re f", 5.0).unwrap(), b"5 0 d0\n0 0 5 5 re\nf\n");
    }
}
