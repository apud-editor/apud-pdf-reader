//! Conferir uma página de fax (os jeitos G3 e G4, dos escaneados em preto e branco). Ela não traz conta que prove o conteúdo.
//! Mas cada linha se escreve com códigos, e tem de acabar na beirada da figura: depois de um estrago isso logo deixa de dar certo.

use std::sync::OnceLock;

pub struct Fax {
    /// O K do formato: menos que zero, cada linha se escreve pela de cima; zero, cada uma sozinha; mais que zero, dos dois jeitos.
    pub k: i64,
    pub colunas: usize,
    pub linhas: usize,
    pub alinhado: bool,
}

const BRANCO: &str = "00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 \
    00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100 \
    11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011";
const PRETO: &str = "0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 \
    000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111 \
    0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101";
const COMPRIDOS: &str = "00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111";

type Tabela = Vec<(u8, u16)>;

/// Dos 13 bits que vêm, quantos são do código, e quantos pontos ele vale.
fn tabela(preto: bool) -> &'static Tabela {
    static TABELAS: OnceLock<[Tabela; 2]> = OnceLock::new();
    &TABELAS.get_or_init(|| {
        [BRANCO, PRETO].map(|codigos| {
            let mut t = vec![(0, 0); 1 << 13];
            for (i, codigo) in codigos.split_whitespace().chain(COMPRIDOS.split(' ')).enumerate() {
                let (tamanho, pontos) = (codigo.len(), if i < 64 { i } else { (i - 63) * 64 });
                let de = usize::from_str_radix(codigo, 2).expect("só zeros e uns") << (13 - tamanho);
                t[de..de + (1 << (13 - tamanho))].fill((tamanho as u8, pontos as u16));
            }
            t
        })
    })[usize::from(preto)]
}

struct Bits<'a> {
    b: &'a [u8],
    onde: usize,
}

impl Bits<'_> {
    /// Os próximos `n` (até 24), com zeros depois do fim.
    fn ver(&self, n: usize) -> u32 {
        let v = (0..5).fold(0u64, |v, i| v << 8 | u64::from(self.b.get(self.onde / 8 + i).copied().unwrap_or(0)));
        (v >> (40 - self.onde % 8 - n)) as u32 & ((1 << n) - 1)
    }

    fn acabou(&self) -> bool {
        self.onde > self.b.len() * 8
    }

    fn pontos(&mut self, preto: bool) -> Option<usize> {
        let mut soma = 0;
        loop {
            let (tamanho, pontos) = tabela(preto)[self.ver(13) as usize];
            self.onde += usize::from(tamanho);
            if tamanho == 0 || self.acabou() {
                return None;
            }
            soma += usize::from(pontos);
            if pontos < 64 {
                return Some(soma);
            }
        }
    }

    /// Um fim de linha, com os zeros que houver antes.
    fn fim_de_linha(&mut self) -> bool {
        if self.ver(11) != 0 {
            return false;
        }
        let mut i = self.onde + 11;
        while i < self.b.len() * 8 {
            if self.b[i / 8] >> (7 - i % 8) & 1 == 1 {
                self.onde = i + 1;
                return true;
            }
            i += 1;
        }
        false
    }
}

/// Todas as linhas se leem, e o arquivo acaba onde elas acabam.
pub fn inteiro(b: &[u8], fax: &Fax) -> bool {
    let mut bits = Bits { b, onde: 0 };
    let mut acima = Vec::new();
    for _ in 0..fax.linhas {
        if fax.alinhado {
            bits.onde = bits.onde.next_multiple_of(8);
        }
        if fax.k >= 0 {
            bits.fim_de_linha();
        }
        // Quando há dos dois jeitos, um bit diz qual é o desta.
        let sozinha = fax.k == 0 || fax.k > 0 && bits.ver(1) == 1;
        bits.onde += usize::from(fax.k > 0);
        let linha = if sozinha { linha_sozinha(&mut bits, fax.colunas) } else { linha_pela_de_cima(&mut bits, fax.colunas, &acima) };
        let Some(linha) = linha else { return false };
        acima = linha;
    }
    let sobra = (b.len() * 8).saturating_sub(bits.onde);
    sobra < 16 || b[bits.onde.div_ceil(8)..].iter().all(|c| *c == 0) || e_o_fim(&mut bits)
}

/// Dois fins de linha seguidos.
fn e_o_fim(bits: &mut Bits) -> bool {
    let primeiro = bits.fim_de_linha();
    // Entre um e outro, o bit que diz o jeito da linha.
    if bits.ver(13) == 1 << 12 | 1 {
        bits.onde += 1;
    }
    primeiro && bits.fim_de_linha()
}

/// Onde a cor muda, da esquerda para a direita. O primeiro é onde começa o preto.
fn linha_sozinha(bits: &mut Bits, colunas: usize) -> Option<Vec<usize>> {
    let (mut v, mut onde, mut preto) = (Vec::new(), 0, false);
    while onde < colunas {
        onde += bits.pontos(preto)?;
        muda(&mut v, onde);
        preto = !preto;
    }
    (onde == colunas).then_some(v)
}

/// Um pedaço de nenhum ponto não muda a cor.
fn muda(v: &mut Vec<usize>, onde: usize) {
    if v.last() == Some(&onde) {
        v.pop();
    } else {
        v.push(onde);
    }
}

fn linha_pela_de_cima(bits: &mut Bits, colunas: usize, acima: &[usize]) -> Option<Vec<usize>> {
    let (mut v, mut onde, mut preto, mut i) = (Vec::new(), None, false, 0);
    while onde.is_none_or(|o| o < colunas) {
        // A primeira mudança da linha de cima que vem depois daqui, para a outra cor.
        i = usize::from(preto) + (i & !1);
        while i >= 2 && onde.is_none_or(|o| acima.get(i - 2).is_none_or(|a| *a > o)) {
            i -= 2;
        }
        while acima.get(i).is_some_and(|a| onde.is_some_and(|o| *a <= o)) {
            i += 2;
        }
        let de_cima = |i: usize| acima.get(i).copied().unwrap_or(colunas);
        let (tamanho, passo) = match bits.ver(7) {
            64.. => (1, 0),
            48.. => (3, 1),
            32.. => (3, -1),
            16.. => {
                bits.onde += 3;
                let um = onde.unwrap_or(0) + bits.pontos(preto)?;
                let dois = um + bits.pontos(!preto)?;
                if dois > colunas {
                    return None;
                }
                muda(&mut v, um);
                muda(&mut v, dois);
                onde = Some(dois);
                continue;
            }
            8.. => {
                bits.onde += 4;
                onde = Some(de_cima(i + 1));
                if bits.acabou() {
                    return None;
                }
                continue;
            }
            6 | 7 => (6, 2),
            4 | 5 => (6, -2),
            3 => (7, 3),
            2 => (7, -3),
            _ => return None,
        };
        bits.onde += tamanho;
        let ate = de_cima(i).checked_add_signed(passo)?;
        if bits.acabou() || ate > colunas || onde.is_some_and(|o| ate < o) {
            return None;
        }
        muda(&mut v, ate);
        onde = Some(ate);
        preto = !preto;
    }
    Some(v)
}

#[cfg(test)]
pub mod testes {
    use super::*;

    /// Um anel com um risco do lado, de 40 por 24, escrito pela libtiff dos dois jeitos.
    pub const G4: &[u8] = &[
        0x26, 0xa0, 0xd6, 0x5c, 0xfe, 0x41, 0x26, 0xde, 0x08, 0x1f, 0x84, 0x1f, 0x84, 0x1f, 0xa3, 0x33, 0x6d, 0xe9, 0x37, 0xf4, 0xfe, 0x93, 0x7f, 0xed, 0xff, 0xf6, 0xbf, 0x6b, 0xed, 0xa4, 0xdf, 0x1f, 0xb5, 0xed, 0x78, 0x61, 0x37, 0x0c, 0x2e, 0x0c, 0x17, 0x1e, 0xfc, 0x00, 0x40, 0x04,
    ];
    const G3: &[u8] = &[
        0x00, 0x13, 0x50, 0x6b, 0x73, 0x00, 0x13, 0x50, 0x6b, 0x73, 0x00, 0x13, 0x50, 0x49, 0x82, 0x3b, 0x00, 0x13, 0x50, 0x9a, 0x04, 0x76, 0x00, 0x26, 0xa2, 0xa7, 0x15, 0xd8, 0x00, 0x9a, 0x90, 0x32, 0x76, 0x00, 0x26, 0xa7, 0x33, 0x41, 0x3c, 0x00, 0x26, 0xae, 0x63, 0x41, 0xbc, 0x00, 0x26, 0xaf,
        0xc4, 0x39, 0xbc, 0x00, 0x26, 0xb7, 0x85, 0x3b, 0x78, 0x00, 0x4d, 0x6f, 0x0a, 0x73, 0x7c, 0x00, 0x4d, 0x6f, 0x0a, 0x73, 0x7c, 0x00, 0x4d, 0x69, 0x88, 0x83, 0x7c, 0x00, 0x4d, 0x6a, 0x0c, 0x83, 0x7c, 0x00, 0x4d, 0x5d, 0x0c, 0x81, 0xba, 0x00, 0x13, 0x56, 0x4c, 0x6e, 0x80, 0x04, 0xd4, 0xd4,
        0x0a, 0xe8, 0x00, 0x4d, 0x48, 0x18, 0x8e, 0x80, 0x04, 0xd4, 0x54, 0xe1, 0xdc, 0x00, 0x4d, 0x42, 0x68, 0x0e, 0xe0, 0x02, 0x6a, 0x09, 0x30, 0x61, 0xc0, 0x04, 0xd4, 0x35, 0x9c, 0x00, 0x4d, 0x43, 0x5c, 0x70, 0x01, 0x35, 0x0d, 0x71, 0xc0,
    ];

    fn fax(k: i64) -> Fax {
        Fax { k, colunas: 40, linhas: 24, alinhado: false }
    }

    #[test]
    fn toda_linha_acaba_na_beirada() {
        for (k, b) in [(-1, G4), (0, G3)] {
            assert!(inteiro(b, &fax(k)));
            // Outra largura, outra altura, outro jeito.
            assert!(!inteiro(b, &Fax { colunas: 48, ..fax(k) }));
            assert!(!inteiro(b, &Fax { linhas: 30, ..fax(k) }) && !inteiro(b, &Fax { linhas: 12, ..fax(k) }));
            assert!(!inteiro(b, &fax(-1 - k)));
            assert!(!inteiro(&b[..b.len() * 2 / 3], &fax(k)));
            // Um pedaço que se perdeu, em qualquer lugar.
            for i in 0..b.len() - 12 {
                for por in [0, 0xff] {
                    let mut b = b.to_vec();
                    b[i..i + 5].fill(por);
                    assert!(!inteiro(&b, &fax(k)), "{k}, {i}, {por}");
                }
            }
        }
        // Tudo branco, e sem o fim escrito.
        assert!(inteiro(&[0xff; 3], &fax(-1)));
    }

    #[test]
    fn nenhum_lixo_o_derruba() {
        for b in [G4, G3] {
            for i in 0..b.len() {
                for k in -1..2 {
                    let mut b = b.to_vec();
                    b[i] ^= 0x5a;
                    inteiro(&b, &fax(k));
                    inteiro(&b[i..], &Fax { alinhado: true, ..fax(k) });
                }
            }
        }
    }
}
