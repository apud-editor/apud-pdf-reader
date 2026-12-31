//! Conferir um JBIG2 (outro jeito de guardar escaneados em preto e branco) sem o abrir. Ele não traz conta que prove o
//! conteúdo, mas é feito de pedaços que dizem de que tamanho são, e dentro deles um FF nunca vem antes de um byte acima de 8F.

/// O começo de cada pedaço ainda não é do desenho, e o fim dele é uma marca.
const COMECO: usize = 12;
const ZEROS: usize = 8;

pub fn inteiro(b: &[u8]) -> bool {
    let mut i = 0;
    while i < b.len() {
        match pedaco(b, &mut i) {
            Some(true) => {}
            _ => return false,
        }
    }
    true
}

/// O próximo pedaço, a partir de `i`.
fn pedaco(b: &[u8], i: &mut usize) -> Option<bool> {
    let numero = quatro(ler(b, i, 4)?);
    let jeito = usize::from(ler(b, i, 1)?[0]);
    let mut citados = usize::from(ler(b, i, 1)?[0] >> 5);
    if citados == 7 {
        *i -= 1;
        citados = quatro(ler(b, i, 4)?) & 0x1fff_ffff;
        ler(b, i, (citados + 8) / 8)?;
    }
    ler(b, i, citados.checked_mul(if numero <= 256 { 1 } else if numero <= 65536 { 2 } else { 4 })?)?;
    ler(b, i, if jeito & 64 != 0 { 4 } else { 1 })?;
    let tamanho = quatro(ler(b, i, 4)?);
    let tipo = jeito & 63;
    // Só um tipo pode não dizer o tamanho, e aí não se sabe onde o seguinte começa.
    let sem_tamanho = tamanho == u32::MAX as usize && tipo == 38;
    let dados = ler(b, i, if sem_tamanho { b.len() - *i } else { tamanho })?;
    // Depois do lugar e do tamanho, um bit diz se o desenho se guarda com a conta de que aqui se fala.
    let desenho = match tipo {
        0 if dados.get(1)? & 1 == 0 => dados.get(2..)?,
        4 | 6 | 7 if dados.get(18)? & 1 == 0 => dados.get(19..)?,
        36 | 38 | 39 if dados.get(17)? & 1 == 0 => dados.get(18..)?,
        40 | 42 | 43 => dados.get(18..)?,
        0 | 4 | 6 | 7 | 16 | 20 | 22 | 23 | 36 | 38 | 39 | 48..=53 | 62 => return Some(true),
        _ => return None,
    };
    let desenho = desenho.get(COMECO..desenho.len().saturating_sub(2)).unwrap_or(&[]);
    let marca = || memchr::memchr_iter(0xff, desenho).any(|i| desenho.get(i + 1).is_some_and(|c| *c > 0x8f));
    let vazio = || desenho.split(|c| *c != 0).any(|zeros| zeros.len() >= ZEROS);
    Some(sem_tamanho || !marca() && !vazio())
}

fn ler<'a>(b: &'a [u8], i: &mut usize, n: usize) -> Option<&'a [u8]> {
    let ate = i.checked_add(n)?;
    let v = b.get(*i..ate)?;
    *i = ate;
    Some(v)
}

fn quatro(b: &[u8]) -> usize {
    b.iter().fold(0, |s, c| s << 8 | usize::from(*c))
}

#[cfg(test)]
mod testes {
    use super::inteiro;

    /// Uma página com um desenho só, que ocupa `desenho`.
    fn imagem(desenho: &[u8]) -> Vec<u8> {
        let mut b = vec![0, 0, 0, 0, 48, 0, 1, 0, 0, 0, 19];
        b.extend([0; 19]);
        b.extend([0, 0, 0, 1, 38, 0, 1]);
        b.extend((26 + desenho.len() as u32).to_be_bytes());
        b.extend([0; 17]);
        b.extend([0, 3, 0xff, 0xfd, 0xff, 2, 0xfe, 0xfe, 0xfe]);
        b.extend(desenho);
        b.extend([0, 0, 0, 2, 49, 0, 1, 0, 0, 0, 0]);
        b
    }

    #[test]
    fn os_pedacos_tem_o_tamanho_que_dizem_e_so_o_que_podem_ter() {
        let mut desenho: Vec<u8> = (0..200u32).map(|i| (i * 37 % 251) as u8).collect();
        desenho.extend([0xff, 0xac]);
        let sao = imagem(&desenho);
        assert!(inteiro(&sao));
        for ruim in [&sao[..sao.len() - 2], &sao[..100], &[&sao[..90], &sao[70..]].concat(), &[&sao[..70], &sao[90..]].concat(), b"nada"] {
            assert!(!inteiro(ruim));
        }
        for por in [0, 0xff] {
            let mut furado = sao.clone();
            furado[120..129].fill(por);
            assert!(!inteiro(&furado), "{por}");
        }
    }

    #[test]
    fn nenhum_lixo_o_derruba() {
        let sao = imagem(&[5; 60]);
        for i in 0..sao.len() {
            for v in [0, 1, 0x7f, 0xe0, 0xff] {
                let mut b = sao.clone();
                b[i] = v;
                inteiro(&b);
                inteiro(&b[i..]);
            }
        }
    }
}
