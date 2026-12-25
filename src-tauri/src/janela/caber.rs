//! A conta de uma janela que cabe na tela. Só usa a biblioteca do próprio Rust, para os testes rodarem sozinhos:
//! `node scripts/testar-rust.mjs src-tauri/src/janela/caber.rs`.

/// Em pixels de verdade, com as bordas da janela.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Retangulo {
    pub esquerda: i32,
    pub topo: i32,
    pub direita: i32,
    pub pe: i32,
}

/// A janela inteira dentro da área livre. O lado que já cabe fica do tamanho que está, e só anda o que for preciso.
pub fn caber(janela: Retangulo, area: Retangulo) -> Retangulo {
    let (esquerda, direita) = no_lado(janela.esquerda, janela.direita, area.esquerda, area.direita);
    let (topo, pe) = no_lado(janela.topo, janela.pe, area.topo, area.pe);
    Retangulo { esquerda, topo, direita, pe }
}

pub fn maior(janela: Retangulo, area: Retangulo) -> bool {
    janela.direita - janela.esquerda > area.direita - area.esquerda || janela.pe - janela.topo > area.pe - area.topo
}

/// O que não cabe fica com nove décimos do espaço: a pessoa vê que a janela saiu do maximizado, e sobra por onde puxá-la.
fn reduzido(livre: i32) -> i32 {
    livre / 10 * 9
}

/// O menor tamanho que a pessoa pode dar à janela. Nunca passa do reduzido, senão desfaria a conta de `caber`.
pub fn minimo(pedido: i32, livre: i32) -> i32 {
    pedido.min(reduzido(livre))
}

fn no_lado(comeco: i32, fim: i32, livre_de: i32, livre_ate: i32) -> (i32, i32) {
    let livre = livre_ate - livre_de;
    let fica = if fim - comeco > livre { reduzido(livre) } else { fim - comeco };
    let comeco = if fica == fim - comeco { comeco.clamp(livre_de, livre_ate - fica) } else { livre_de + (livre - fica) / 2 };
    (comeco, comeco + fica)
}

#[cfg(test)]
mod testes {
    use super::*;

    const fn r(esquerda: i32, topo: i32, direita: i32, pe: i32) -> Retangulo {
        Retangulo { esquerda, topo, direita, pe }
    }

    /// O computador em que o defeito apareceu: 1920×1200 a 150%, com a barra de tarefas embaixo.
    #[test]
    fn a_janela_maior_que_a_tela_passa_a_caber() {
        let area = r(0, 0, 1920, 1128);
        let coube = caber(r(39, 39, 39 + 1942, 39 + 1226), area);
        assert_eq!(coube, r(96, 60, 96 + 1728, 60 + 1008));
        assert!(!maior(coube, area));
    }

    #[test]
    fn numa_tela_grande_nada_muda() {
        let janela = r(208, 100, 208 + 1296, 100 + 848);
        assert_eq!(caber(janela, r(0, 0, 1920, 1032)), janela);
        assert!(!maior(janela, r(0, 0, 1920, 1032)));
    }

    #[test]
    fn so_encolhe_o_lado_que_nao_cabe() {
        assert_eq!(caber(r(20, 20, 1316, 868), r(0, 0, 1366, 720)), r(20, 36, 1316, 684));
    }

    #[test]
    fn a_que_cabe_mas_ficou_para_fora_volta_para_dentro() {
        assert_eq!(caber(r(300, 400, 1100, 1000), r(0, 0, 1280, 672)), r(300, 72, 1100, 672));
        assert_eq!(caber(r(-900, -50, -100, 550), r(0, 0, 1280, 672)), r(0, 0, 800, 600));
    }

    /// Um segundo monitor à esquerda, e a barra de tarefas em cima.
    #[test]
    fn vale_onde_a_area_livre_nao_comeca_no_zero() {
        assert_eq!(caber(r(-1300, 0, 700, 1000), r(-1280, 48, 0, 1024)), r(-1216, 99, -64, 99 + 873));
    }

    #[test]
    fn sempre_cabe_e_o_minimo_nunca_passa_do_tamanho() {
        for (l, a) in [(800, 552), (910, 440), (1024, 720), (1280, 672), (1366, 720), (1920, 1032), (3840, 2064)] {
            for escala in [100, 125, 150, 175, 200, 250, 300] {
                let area = r(0, 0, l, a);
                let coube = caber(r(26, 26, 26 + 1296 * escala / 100, 26 + 848 * escala / 100), area);
                assert!(coube.esquerda >= 0 && coube.topo >= 0 && coube.direita <= l && coube.pe <= a, "{l}×{a} a {escala}%");
                assert!(minimo(816 * escala / 100, l) <= coube.direita - coube.esquerda, "{l}×{a} a {escala}%");
                assert!(minimo(608 * escala / 100, a) <= coube.pe - coube.topo, "{l}×{a} a {escala}%");
            }
        }
    }
}
