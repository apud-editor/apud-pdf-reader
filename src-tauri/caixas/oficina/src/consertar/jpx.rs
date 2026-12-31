//! Conferir um JPEG 2000 sem o abrir. Ele não traz conta que prove o conteúdo, mas diz de que tamanho é cada pedaço, e
//! dentro deles um FF quase nunca vem antes de um byte acima de 8F, a não ser nas marcas.

const PERTO: usize = 2048;

pub fn inteiro(b: &[u8]) -> bool {
    codigo(b).and_then(pedacos).is_some()
}

fn quatro(b: &[u8], i: usize) -> Option<usize> {
    Some(u32::from_be_bytes(b.get(i..i.checked_add(4)?)?.try_into().ok()?) as usize)
}

/// A imagem sozinha, ou dentro de uma caixa que vem depois das outras.
fn codigo(b: &[u8]) -> Option<&[u8]> {
    if b.starts_with(&[0xff, 0x4f]) {
        return Some(b);
    }
    let mut i = 0;
    loop {
        let (tamanho, tipo) = (quatro(b, i)?, b.get(i + 4..i + 8)?);
        let (cabeca, tamanho) = match tamanho {
            0 => (8, b.len() - i),
            1 => (16, quatro(b, i + 12)?),
            n => (8, n),
        };
        if tipo == b"jp2c" {
            return b.get(i + cabeca..);
        }
        i = i.checked_add(tamanho.max(8))?;
    }
}

fn pedacos(b: &[u8]) -> Option<()> {
    let marca = |i: usize| Some(u16::from_be_bytes(b.get(i..i.checked_add(2)?)?.try_into().ok()?));
    // As marcas do começo, cada uma com o seu tamanho, até a que se procura.
    let ate = |mut i: usize, qual: u16| loop {
        match marca(i)? {
            m if m == qual => return Some(i),
            m if m >= 0xff00 => i += 2 + usize::from(marca(i + 2)?).max(2),
            _ => return None,
        }
    };
    let mut i = ate(2, 0xff90)?;
    loop {
        let fim = match quatro(b, i + 6)? {
            // O último pode ir até o fim, sem dizer o tamanho.
            0 => b.windows(2).rposition(|j| j == [0xff, 0xd9])?,
            n => i.checked_add(n)?,
        };
        let de = ate(i, 0xff93)? + 2;
        // Um só aparece por acaso, de muito em muito. Dois perto um do outro, só em bytes que não são dali.
        let dados = b.get(de..fim)?;
        let mut ultimo = None;
        for i in memchr::memchr_iter(0xff, dados).filter(|i| dados.get(i + 1).is_some_and(|c| *c > 0x92)) {
            if ultimo.replace(i).is_some_and(|u| i - u < PERTO) {
                return None;
            }
        }
        match marca(fim)? {
            0xff90 => i = fim,
            0xffd9 => return Some(()),
            _ => return None,
        }
    }
}

#[cfg(test)]
mod testes {
    use super::inteiro;

    /// Uma imagem com dois pedaços, só com as marcas.
    fn imagem(primeiro: &[u8]) -> Vec<u8> {
        let mut b = vec![0xff, 0x4f, 0xff, 0x51, 0, 4, 1, 2];
        for (i, dados) in [primeiro, &[7; 40]].into_iter().enumerate() {
            b.extend([0xff, 0x90, 0, 10, 0, i as u8]);
            b.extend((14 + dados.len() as u32).to_be_bytes());
            b.extend([0, 1, 0xff, 0x93]);
            b.extend(dados);
        }
        b.extend([0xff, 0xd9]);
        b
    }

    #[test]
    fn os_pedacos_tem_o_tamanho_que_dizem() {
        let sao = imagem(&[5; 300]);
        assert!(inteiro(&sao));
        let caixa = [&[0, 0, 0, 12][..], b"jP  \r\n\x87\n", &[0, 0, 0, 0], b"jp2c", &sao].concat();
        assert!(inteiro(&caixa));
        for ruim in [&sao[..sao.len() - 2], &sao[..200], &[&sao[..90], &sao[70..]].concat(), &[&sao[..70], &sao[90..]].concat(), b"nada"] {
            assert!(!inteiro(ruim));
        }
        // Um FF antes de um byte alto acontece; dois juntos, não.
        assert!(inteiro(&imagem(&[1, 0xff, 0xf0, 3])));
        assert!(!inteiro(&imagem(&[1, 0xff, 0xf0, 3, 0xff, 0xa0, 9])));
        assert!(inteiro(&imagem(&[1, 0xff, 0x91, 3, 0xff, 0x92, 9])));
    }

    #[test]
    fn nenhum_lixo_a_derruba() {
        let sao = imagem(&[5; 60]);
        for i in 0..sao.len() {
            for v in [0, 1, 0x7f, 0xff] {
                let mut b = sao.clone();
                b[i] = v;
                inteiro(&b);
                inteiro(&b[i..]);
            }
        }
    }
}
