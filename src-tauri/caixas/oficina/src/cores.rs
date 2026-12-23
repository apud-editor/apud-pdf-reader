//! As seis cores no PDF. São as da página branca em src/tema/tema.css (`--grifo-…`).

use crate::Cor;

pub const CORES: [(Cor, [u8; 3]); 6] = [
    (Cor::Amarelo, [0xfb, 0xe5, 0xa3]),
    (Cor::Laranja, [0xff, 0xd6, 0xb3]),
    (Cor::Rosa, [0xf7, 0xcf, 0xe2]),
    (Cor::Lilas, [0xe2, 0xd6, 0xf6]),
    (Cor::Azul, [0xc8, 0xe0, 0xf8]),
    (Cor::Verde, [0xcf, 0xe8, 0xca]),
];

pub fn rgb(cor: Cor) -> [f32; 3] {
    CORES.iter().find(|(c, _)| *c == cor).map(|(_, v)| v.map(|n| (n as f32 / 255.0 * 1000.0).round() / 1000.0)).unwrap_or_default()
}

/// A mais parecida das seis, pelo tom: o amarelo-vivo de outro programa e o nosso amarelo-claro são o mesmo amarelo.
/// `None` para cinza, branco e preto.
pub fn mais_parecida(rgb: [f32; 3]) -> Option<Cor> {
    Some(match tom(rgb)? {
        t if t < 15.0 => Cor::Rosa,
        t if t < 40.0 => Cor::Laranja,
        t if t < 75.0 => Cor::Amarelo,
        t if t < 165.0 => Cor::Verde,
        t if t < 250.0 => Cor::Azul,
        t if t < 290.0 => Cor::Lilas,
        _ => Cor::Rosa,
    })
}

/// Em graus, na roda das cores.
fn tom([r, g, b]: [f32; 3]) -> Option<f32> {
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let faixa = max - min;
    if faixa < 0.04 {
        return None;
    }
    let t = if max == r {
        (g - b) / faixa
    } else if max == g {
        2.0 + (b - r) / faixa
    } else {
        4.0 + (r - g) / faixa
    };
    Some((t * 60.0).rem_euclid(360.0))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn cada_cor_volta_como_ela_mesma() {
        for (cor, _) in CORES {
            assert_eq!(mais_parecida(rgb(cor)), Some(cor));
        }
    }

    #[test]
    fn as_cores_vivas_dos_outros_programas() {
        for (de_fora, cor) in [
            ([1.0, 1.0, 0.0], Some(Cor::Amarelo)),
            ([1.0, 0.5, 0.0], Some(Cor::Laranja)),
            ([1.0, 0.0, 1.0], Some(Cor::Rosa)),
            ([1.0, 0.0, 0.0], Some(Cor::Rosa)),
            ([0.5, 0.0, 1.0], Some(Cor::Lilas)),
            ([0.0, 0.0, 1.0], Some(Cor::Azul)),
            ([0.0, 1.0, 1.0], Some(Cor::Azul)),
            ([0.0, 1.0, 0.0], Some(Cor::Verde)),
            ([0.5, 0.5, 0.5], None),
        ] {
            assert_eq!(mais_parecida(de_fora), cor, "{de_fora:?}");
        }
    }

    /// Se o tema mudar um tom, o que já está gravado e o que se grava continuam a ser a mesma cor.
    #[test]
    fn as_do_tema_sao_reconhecidas() {
        let tema = include_str!("../../../../src/tema/tema.css");
        for (cor, _) in CORES {
            let nome = format!("--grifo-{}:", serde_json::to_value(cor).unwrap().as_str().unwrap());
            for valor in tema.split(&nome).skip(1) {
                let letras = &valor.trim_start()[1..7];
                let n = |de| u8::from_str_radix(&letras[de..de + 2], 16).unwrap() as f32 / 255.0;
                assert_eq!(mais_parecida([n(0), n(2), n(4)]), Some(cor), "{nome} #{letras}");
            }
            assert!(tema.contains(&nome));
        }
    }
}
