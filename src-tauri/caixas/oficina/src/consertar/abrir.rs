//! Abrir o conteúdo de um fluxo mesmo estragado: aproveita o que se descomprime até o defeito, e diz se ele está inteiro.

use super::achar::{hexa, separa};
use flate2::{Decompress, FlushDecompress, Status};
use lopdf::{Dictionary, Object};

/// Um conteúdo pequeno que se abre em muitos gigabytes só aparece em arquivo forjado.
pub const ABERTO_DEMAIS: usize = 512 << 20;
/// O desenho de uma página. O que passar disto não se lê, e a tela diz que ela perdeu um pedaço.
pub const DESENHO_DEMAIS: usize = 64 << 20;

const NO_MEIO: usize = 256 << 20;

const BLOCO_FINAL: [u8; 5] = [1, 0, 0, 0xff, 0xff];

/// Do melhor para o pior.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Estado {
    Inteiro,
    /// Leu-se tudo o que há, sem defeito, e só falta a marca do fim. Há programas que não a escrevem.
    SemFim,
    /// Abriu até o fim, mas a conta que confere não bate: algum byte mudou.
    ContaErrada,
    /// Só se leu até um ponto.
    Cortado,
}

#[derive(Debug)]
pub struct Aberto {
    pub bytes: Vec<u8>,
    pub estado: Estado,
    /// Até onde se leu o que estava apertado. Só vale quando o primeiro filtro é o Flate.
    pub ate: usize,
    /// O formato de foto que sobrou por abrir, e o que se diz dele.
    pub foto: Option<(Vec<u8>, Dictionary)>,
}

impl Aberto {
    /// O estado, contando com o tamanho que o arquivo dizia. Sem a conta que confere e com outro tamanho, nada prova que o que
    /// se abriu é o que estava lá.
    pub fn com_o_tamanho(&self, exato: bool, lidos: usize, filtros: &[(&[u8], Option<&Dictionary>)]) -> Estado {
        let sem_conta = matches!(filtros.first(), Some((b"FlateDecode" | b"Fl", _))) && lidos.saturating_sub(self.ate) < 4;
        if self.estado == Estado::Inteiro && !exato && sem_conta && lidos > 0 { Estado::ContaErrada } else { self.estado }
    }
}

/// Os filtros de um fluxo, com o que se diz de cada um.
pub fn filtros<'o>(d: &'o Dictionary, seguir: impl Fn(&'o Object) -> Option<&'o Object>) -> Vec<(&'o [u8], Option<&'o Dictionary>)> {
    let campo = |longo: &[u8], curto: &[u8]| d.get(longo).or_else(|_| d.get(curto)).ok().and_then(&seguir);
    let ditos = campo(b"DecodeParms", b"DP");
    match campo(b"Filter", b"F") {
        Some(Object::Name(n)) => {
            let dito = match ditos {
                Some(Object::Array(v)) => v.first().and_then(&seguir),
                outro => outro,
            };
            vec![(&n[..], dito.and_then(|o| o.as_dict().ok()))]
        }
        Some(Object::Array(v)) => {
            let um = |(i, o): (usize, &'o Object)| {
                let dito = match ditos {
                    Some(Object::Array(d)) => d.get(i).and_then(&seguir),
                    outro => outro.filter(|_| v.len() == 1),
                };
                Some((seguir(o)?.as_name().ok()?, dito.and_then(|o| o.as_dict().ok())))
            };
            v.iter().enumerate().filter_map(um).collect()
        }
        _ => Vec::new(),
    }
}

/// `guarda`: quantos bytes guardar do resultado. Passando disso, continua a conferir, mas o resto se joga fora.
pub fn abrir(dados: &[u8], filtros: &[(&[u8], Option<&Dictionary>)], guarda: usize) -> Aberto {
    let mut a = Aberto { bytes: Vec::new(), estado: Estado::Inteiro, ate: dados.len(), foto: None };
    // Um fluxo vazio está inteiro, digam o que disserem dele.
    if dados.is_empty() {
        return a;
    }
    let mut primeiro = true;
    // O que sai de um filtro e entra no outro tem de vir inteiro.
    let ultimo = filtros.len().saturating_sub(1);
    for (i, (nome, dito)) in filtros.iter().enumerate() {
        let guarda = if i < ultimo { NO_MEIO.max(guarda) } else { guarda };
        let entra: &[u8] = if primeiro { dados } else { &a.bytes };
        let (bytes, estado) = match *nome {
            b"FlateDecode" | b"Fl" => {
                let f = desapertar(entra, guarda);
                if primeiro {
                    a.ate = f.lido;
                }
                (f.bytes, f.estado)
            }
            b"LZWDecode" | b"LZW" => lzw(entra, dito.and_then(|d| d.get(b"EarlyChange").ok()?.as_i64().ok()) != Some(0), guarda),
            b"ASCIIHexDecode" | b"AHx" => hexadecimal(entra),
            b"ASCII85Decode" | b"A85" => ascii85(entra),
            b"RunLengthDecode" | b"RL" => repeticoes(entra, guarda),
            b"Crypt" => continue,
            foto => {
                if primeiro {
                    a.bytes = dados.to_vec();
                }
                a.foto = Some((foto.to_vec(), dito.cloned().unwrap_or_default()));
                return a;
            }
        };
        let bytes = match dito.and_then(Previsao::de) {
            Some(p) if matches!(*nome, b"FlateDecode" | b"Fl" | b"LZWDecode" | b"LZW") => p.desfazer(bytes),
            _ => bytes,
        };
        a.bytes = bytes;
        a.estado = pior(a.estado, estado);
        primeiro = false;
    }
    if primeiro {
        a.bytes = dados[..dados.len().min(guarda)].to_vec();
    }
    a
}

/// O mesmo, sem o lixo em que se abrem os zeros de um disco com defeito: para antes deles.
pub fn abrir_ate_o_buraco(dados: &[u8], filtros: &[(&[u8], Option<&Dictionary>)], guarda: usize) -> Aberto {
    let a = abrir(dados, filtros, guarda);
    if matches!(a.estado, Estado::Inteiro | Estado::SemFim) || !matches!(filtros.first(), Some((b"FlateDecode" | b"Fl", _))) {
        return a;
    }
    match maior_buraco(&dados[..a.ate.min(dados.len())]).filter(|(_, n)| *n >= 16) {
        Some((p, _)) => Aberto { estado: Estado::Cortado, ..abrir(&dados[..p], filtros, guarda) },
        None => a,
    }
}

pub fn pior(a: Estado, b: Estado) -> Estado {
    a.max(b)
}

pub struct Desapertado {
    pub bytes: Vec<u8>,
    pub estado: Estado,
    /// Quantos bytes apertados se leram até o fim, ou até o defeito.
    pub lido: usize,
}

/// O Flate, com a conta conferida.
pub fn desapertar(b: &[u8], guarda: usize) -> Desapertado {
    let anda = [0, quebras_antes(b)].into_iter().find(|&i| comeco_de_flate(&b[i..]));
    let de = anda.map_or(0, |i| i + 2);
    let mut z = Decompress::new(false);
    let mut saida = Vec::with_capacity(guarda.min(b.len().saturating_mul(4)).min(16 << 20));
    let mut caixa = vec![0u8; 64 << 10];
    let mut soma = simd_adler32::Adler32::new();
    let mut lixo = false;
    let estado = loop {
        let (entrou, saiu) = (z.total_in() as usize, z.total_out() as usize);
        let r = z.decompress(&b[de + entrou..], &mut caixa, FlushDecompress::None);
        let veio = &caixa[..z.total_out() as usize - saiu];
        soma.write(veio);
        saida.extend_from_slice(&veio[..veio.len().min(guarda - saida.len())]);
        lixo |= z.total_out() as usize > ABERTO_DEMAIS.max(guarda);
        match r {
            Ok(Status::StreamEnd) => {
                // Há programas que não escrevem a conta; cortada, vale o começo dela.
                let conta = b.get(de + z.total_in() as usize..).unwrap_or(&[]);
                let bate = soma.finish().to_be_bytes().starts_with(&conta[..conta.len().min(4)]) && (conta.len() >= 4 || !tem_buraco(b));
                // Sem o começo próprio dele, o que saiu é acaso.
                break if anda.is_none() { Estado::Cortado } else if bate { Estado::Inteiro } else { Estado::ContaErrada };
            }
            Ok(_) if !lixo && (z.total_in() as usize, z.total_out() as usize) != (entrou, saiu) => {}
            Ok(_) if !lixo && anda.is_some() && de + z.total_in() as usize == b.len() => {
                // Só acaba ali se um bloco final vazio couber na emenda: no meio de outro bloco, ele se lê como mais conteúdo.
                let ate = z.total_out();
                let coube = matches!(z.decompress(&BLOCO_FINAL, &mut caixa, FlushDecompress::None), Ok(Status::StreamEnd)) && z.total_out() == ate;
                return Desapertado { bytes: saida, estado: if coube && !tem_buraco(b) { Estado::SemFim } else { Estado::Cortado }, lido: b.len() };
            }
            _ => break Estado::Cortado,
        }
    };
    Desapertado { bytes: saida, estado, lido: de + z.total_in() as usize }
}

/// Alguns fluxos trazem uma quebra de linha a mais antes do conteúdo, e nem todo leitor a pula.
fn quebras_antes(b: &[u8]) -> usize {
    b.iter().take(4).take_while(|c| matches!(c, b'\r' | b'\n')).count()
}

/// Quanto pular para o conteúdo apertado começar no lugar dele.
pub fn a_pular(b: &[u8]) -> usize {
    let n = quebras_antes(b);
    if n > 0 && !comeco_de_flate(b) && comeco_de_flate(&b[n..]) { n } else { 0 }
}

fn comeco_de_flate(b: &[u8]) -> bool {
    matches!(b, [a, c, ..] if a & 15 == 8 && a >> 4 <= 7 && (usize::from(*a) << 8 | usize::from(*c)) % 31 == 0 && c & 32 == 0)
}

/// Muitos zeros seguidos, que estes formatos nunca escrevem.
pub fn tem_buraco(b: &[u8]) -> bool {
    maior_buraco(b).is_some_and(|(_, n)| n >= 16)
}

/// Onde está a maior fila de zeros, e de que tamanho é.
pub fn maior_buraco(b: &[u8]) -> Option<(usize, usize)> {
    let (mut i, mut maior) = (0, None);
    while let Some(p) = memchr::memchr(0, &b[i..]).map(|p| p + i) {
        let n = b[p..].iter().take_while(|c| **c == 0).count();
        if maior.is_none_or(|(_, m)| n > m) {
            maior = Some((p, n));
        }
        i = p + n;
    }
    maior
}

fn hexadecimal(b: &[u8]) -> (Vec<u8>, Estado) {
    let fim = memchr::memchr(b'>', b);
    let dados = &b[..fim.unwrap_or(b.len())];
    let ruim = dados.iter().position(|c| hexa(*c).is_none() && !separa(*c));
    let algarismos: Vec<u8> = dados[..ruim.unwrap_or(dados.len())].iter().filter_map(|c| hexa(*c)).collect();
    let inteiro = ruim.is_none() && !tem_buraco(dados) && (fim.is_some() || algarismos.len().is_multiple_of(2));
    (algarismos.chunks(2).map(|p| p[0] << 4 | p.get(1).unwrap_or(&0)).collect(), se(inteiro))
}

fn se(inteiro: bool) -> Estado {
    if inteiro { Estado::Inteiro } else { Estado::Cortado }
}

fn ascii85(b: &[u8]) -> (Vec<u8>, Estado) {
    let fim = memchr::memchr(b'~', b);
    let b = b.strip_prefix(b"<~").unwrap_or(&b[..fim.unwrap_or(b.len())]);
    let mut saida = Vec::with_capacity(b.len() / 5 * 4);
    let (mut grupo, mut n) = (0u64, 0);
    let mut inteiro = !tem_buraco(b);
    for &c in b {
        match c {
            b'z' if n == 0 => saida.extend([0; 4]),
            b'!'..=b'u' => {
                grupo = grupo * 85 + u64::from(c - b'!');
                n += 1;
                if n == 5 {
                    saida.extend((grupo as u32).to_be_bytes());
                    (grupo, n) = (0, 0);
                }
            }
            _ if separa(c) => {}
            _ => {
                inteiro = false;
                break;
            }
        }
    }
    if n > 1 {
        let cheio = (n..5).fold(grupo, |g, _| g * 85 + 84);
        saida.extend(&(cheio as u32).to_be_bytes()[..n - 1]);
    }
    (saida, if inteiro && fim.is_none() { Estado::SemFim } else { se(inteiro) })
}

fn repeticoes(b: &[u8], guarda: usize) -> (Vec<u8>, Estado) {
    let (mut saida, mut i, mut saiu) = (Vec::new(), 0, 0);
    while let Some(&n) = b.get(i) {
        let n = usize::from(n);
        let falta = guarda.saturating_sub(saida.len());
        match n {
            128 => return (saida, se(!tem_buraco(&b[..i]))),
            0..=127 => match b.get(i + 1..i + 2 + n) {
                Some(v) => saida.extend_from_slice(&v[..v.len().min(falta)]),
                None => {
                    saida.extend(b[i + 1..].iter().take(falta));
                    return (saida, Estado::Cortado);
                }
            },
            _ => match b.get(i + 1) {
                Some(&c) => saida.extend(std::iter::repeat_n(c, (257 - n).min(falta))),
                None => return (saida, Estado::Cortado),
            },
        }
        saiu += if n < 128 { n + 1 } else { 257 - n };
        if saiu > ABERTO_DEMAIS.max(guarda) {
            return (saida, Estado::Cortado);
        }
        i += if n < 128 { n + 2 } else { 2 };
    }
    (saida, if tem_buraco(b) { Estado::Cortado } else { Estado::SemFim })
}

fn lzw(b: &[u8], cedo: bool, guarda: usize) -> (Vec<u8>, Estado) {
    let mut saida: Vec<u8> = Vec::new();
    // Cada código é um trecho do que já saiu.
    let mut tabela: Vec<(usize, usize)> = Vec::new();
    let (mut tamanho, mut bits, mut quantos) = (9, 0u32, 0);
    let mut anterior: Option<(usize, usize)> = None;
    for &c in b {
        bits = bits << 8 | u32::from(c);
        quantos += 8;
        if quantos < tamanho {
            continue;
        }
        quantos -= tamanho;
        let codigo = (bits >> quantos) as usize & ((1 << tamanho) - 1);
        match codigo {
            256 => {
                tabela.clear();
                (tamanho, anterior) = (9, None);
                // O que passa do pedido só servia para montar os códigos.
                saida.truncate(guarda);
                continue;
            }
            257 => {
                saida.truncate(guarda);
                return (saida, se(!tem_buraco(b)));
            }
            _ => {}
        }
        let de = saida.len();
        if codigo < 256 {
            saida.push(codigo as u8);
        } else {
            let (onde, n) = match (tabela.get(codigo - 258), anterior) {
                (Some(&t), _) => t,
                (None, Some((onde, n))) if codigo - 258 == tabela.len() => (onde, n + 1),
                _ => return (saida, Estado::Cortado),
            };
            for i in onde..onde + n {
                saida.push(saida[i]);
            }
        }
        if let Some((onde, n)) = anterior.filter(|_| tabela.len() < 4096 - 258) {
            tabela.push((onde, n + 1));
        }
        anterior = Some((de, saida.len() - de));
        let proximo = tabela.len() + 258 + 1 + usize::from(cedo);
        tamanho = if proximo > 2048 { 12 } else if proximo > 1024 { 11 } else if proximo > 512 { 10 } else { 9 };
        if saida.len() > ABERTO_DEMAIS.max(guarda) {
            saida.truncate(guarda);
            return (saida, Estado::Cortado);
        }
    }
    saida.truncate(guarda);
    (saida, if tem_buraco(b) { Estado::Cortado } else { Estado::SemFim })
}

/// Cada linha guardada como a diferença para a vizinha.
struct Previsao {
    png: bool,
    cores: usize,
    bits: usize,
    colunas: usize,
}

impl Previsao {
    fn de(d: &Dictionary) -> Option<Self> {
        let n = |chave: &[u8], comum: i64| d.get(chave).and_then(Object::as_i64).unwrap_or(comum);
        let qual = n(b"Predictor", 1);
        let certo = |v: i64, maximo: i64| (1..=maximo).contains(&v).then_some(v as usize);
        let p = Self { png: qual >= 10, cores: certo(n(b"Colors", 1), 32)?, bits: certo(n(b"BitsPerComponent", 8), 16)?, colunas: certo(n(b"Columns", 1), 1 << 24)? };
        (qual > 1).then_some(p)
    }

    fn desfazer(&self, mut b: Vec<u8>) -> Vec<u8> {
        let linha = (self.colunas * self.cores * self.bits).div_ceil(8);
        let ponto = (self.cores * self.bits).div_ceil(8);
        if !self.png {
            // O jeito antigo só aparece com 8 bits por cor.
            if self.bits == 8 {
                for l in b.chunks_mut(linha) {
                    (ponto..l.len()).for_each(|i| l[i] = l[i].wrapping_add(l[i - ponto]));
                }
            }
            return b;
        }
        let mut saida: Vec<u8> = Vec::with_capacity(b.len());
        let mut de_cima = vec![0u8; linha];
        for l in b.chunks_mut(linha + 1) {
            let (tipo, l) = l.split_first_mut().expect("um pedaço nunca vem vazio");
            for i in 0..l.len() {
                let (a, c) = if i >= ponto { (l[i - ponto], de_cima[i - ponto]) } else { (0, 0) };
                let cima = de_cima[i];
                let soma = match *tipo {
                    1 => a,
                    2 => cima,
                    3 => ((u16::from(a) + u16::from(cima)) / 2) as u8,
                    4 => mais_perto(a, cima, c),
                    _ => 0,
                };
                l[i] = l[i].wrapping_add(soma);
            }
            de_cima[..l.len()].copy_from_slice(l);
            saida.extend_from_slice(l);
        }
        saida
    }
}

fn mais_perto(a: u8, b: u8, c: u8) -> u8 {
    let p = i32::from(a) + i32::from(b) - i32::from(c);
    let longe = |v: u8| (p - i32::from(v)).abs();
    if longe(a) <= longe(b) && longe(a) <= longe(c) { a } else if longe(b) <= longe(c) { b } else { c }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::inteiro::apertar;

    fn com(b: &[u8], filtros: &str) -> (Vec<u8>, Estado) {
        let mut l = super::super::achar::Leitor::novo(filtros.as_bytes(), 0, 1000);
        let Some(Object::Dictionary(d)) = l.inteiro() else { panic!() };
        let f = super::filtros(&d, Some);
        let a = abrir(b, &f, ABERTO_DEMAIS);
        (a.bytes, a.estado)
    }

    #[test]
    fn abre_como_a_biblioteca_abre() {
        let texto: Vec<u8> = (0..90_000u32).map(|i| (i / 7 % 90) as u8 + (i % 3) as u8).collect();
        assert_eq!(com(&apertar(&texto), "<</Filter/FlateDecode>>"), (texto.clone(), Estado::Inteiro));
        assert_eq!(com(b"87cURD]i,\"Ebo80~>", "<</Filter[/ASCII85Decode]>>"), (b"Hello World!".to_vec(), Estado::Inteiro));
        assert_eq!(com(b"48 65 6C6c 7>", "<</Filter/AHx>>"), (b"Hellp".to_vec(), Estado::Inteiro));
        assert_eq!(com(&[2, 1, 2, 3, 254, 9, 128], "<</Filter/RunLengthDecode>>"), (vec![1, 2, 3, 9, 9, 9], Estado::Inteiro));
        assert_eq!(com(&[0x80, 0x0B, 0x60, 0x50, 0x22, 0x0C, 0x0C, 0x85, 0x01], "<</Filter/LZWDecode>>"), (vec![45, 45, 45, 45, 45, 65, 45, 45, 45, 66], Estado::Inteiro));
        let linhas: Vec<u8> = [2u8, 1, 2, 3, 2, 1, 1, 1].to_vec();
        assert_eq!(com(&apertar(&linhas), "<</Filter/FlateDecode/DecodeParms<</Predictor 12/Columns 3>>>>"), (vec![1, 2, 3, 2, 3, 4], Estado::Inteiro));
    }

    #[test]
    fn o_que_vem_antes_do_defeito_se_aproveita() {
        let texto: Vec<u8> = super::super::estragador::lixo(60_000).into_iter().map(|b| b'a' + b % 16).collect();
        let apertado = apertar(&texto);
        for corte in [10, apertado.len() / 2, apertado.len() - 9] {
            let (b, estado) = com(&apertado[..corte], "<</Filter/FlateDecode>>");
            assert_eq!(estado, Estado::Cortado);
            assert!(texto.starts_with(&b) && b.len() + 40_000 / 5 > texto.len() * corte / apertado.len() / 2, "{} de {corte}", b.len());
        }
        let mut mudado = apertado.clone();
        let fim = mudado.len() - 1;
        mudado[fim] ^= 1;
        assert_eq!(com(&mudado, "<</Filter/FlateDecode>>"), (texto, Estado::ContaErrada));
        // Sem os últimos bytes, que são só a conta, o conteúdo está todo ali.
        assert_eq!(com(&apertado[..fim - 1], "<</Filter/FlateDecode>>").1, Estado::Inteiro);
    }

    #[test]
    fn quem_nao_escreve_a_marca_do_fim_nao_passa_por_cortado() {
        let texto = b"0 0 9 9 re f ".repeat(40);
        let mut z = flate2::Compress::new(flate2::Compression::default(), true);
        let mut b = Vec::with_capacity(4096);
        z.compress_vec(&texto, &mut b, flate2::FlushCompress::Sync).unwrap();
        assert_eq!(com(&b, "<</Filter/FlateDecode>>"), (texto, Estado::SemFim));
        assert_eq!(com(&b[..b.len() - 6], "<</Filter/FlateDecode>>").1, Estado::Cortado);
    }

    #[test]
    fn uma_bomba_nao_enche_a_memoria() {
        let zeros = apertar(&vec![0; 40 << 20]);
        let bomba = apertar(&zeros.repeat(1));
        let f: Vec<(&[u8], Option<&Dictionary>)> = vec![(b"FlateDecode", None); 2];
        assert_eq!(abrir(&bomba, &f, 1 << 20).bytes.len(), 1 << 20);
        let f: Vec<(&[u8], Option<&Dictionary>)> = vec![(b"RunLengthDecode", None)];
        assert_eq!(abrir(&[129, 7].repeat(1 << 20), &f, 1 << 20).bytes.len(), 1 << 20);
    }
}
