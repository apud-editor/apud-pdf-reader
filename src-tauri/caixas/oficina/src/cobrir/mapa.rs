//! As tabelas das letras de um PDF: qual código é qual letra (para copiar e procurar) e qual código é qual desenho.

use super::desenho::{comandos_de_tabela, Valor};
use std::collections::BTreeMap;

/// Uma tabela forjada não pode encher a memória.
const DEMAIS: usize = 1 << 18;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Mapa {
    /// De quantos bytes são os códigos, quando todos são iguais nisso.
    pub largo: Option<usize>,
    /// Em cada código, o texto dele, em UTF-16.
    pub letras: BTreeMap<u32, Vec<u16>>,
    /// Em cada código, o número do desenho (CID).
    pub desenhos: BTreeMap<u32, u32>,
    pub em_pe: bool,
    /// Depende de outra tabela, que não está aqui.
    pub usa_outra: bool,
}

fn codigo(b: &[u8]) -> Option<u32> {
    (1..=4).contains(&b.len()).then(|| b.iter().fold(0, |n, b| n << 8 | u32::from(*b)))
}

fn unidades(b: &[u8]) -> Vec<u16> {
    match b {
        [um] => vec![u16::from(*um)],
        _ => b.chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect(),
    }
}

impl Mapa {
    /// Lê o que se entende. Uma tabela pela metade não impede o resto: só deixa letras sem nome.
    pub fn ler(b: &[u8]) -> Self {
        let mut mapa = Self::default();
        let mut larguras = Vec::new();
        for comando in comandos_de_tabela(b).map_while(Result::ok) {
            let textos = |v: &'_ [Valor]| -> Vec<Vec<u8>> { v.iter().filter_map(|v| if let Valor::Texto(t) = v { Some(t.clone()) } else { None }).collect() };
            match comando.nome {
                b"endcodespacerange" => larguras.extend(textos(&comando.valores).iter().map(Vec::len)),
                b"endbfchar" => {
                    for par in textos(&comando.valores).chunks_exact(2) {
                        if let Some(c) = codigo(&par[0]) {
                            mapa.letra(c, unidades(&par[1]));
                        }
                    }
                }
                b"endbfrange" => {
                    for tres in comando.valores.chunks_exact(3) {
                        let [Valor::Texto(de), Valor::Texto(ate), para] = tres else { continue };
                        let (Some(de), Some(ate)) = (codigo(de), codigo(ate)) else { continue };
                        for (i, c) in (de..=ate).enumerate().take(DEMAIS) {
                            match para {
                                Valor::Texto(t) => {
                                    let mut u = unidades(t);
                                    if let Some(ultima) = u.last_mut() {
                                        *ultima = ultima.wrapping_add(i as u16);
                                    }
                                    mapa.letra(c, u);
                                }
                                Valor::Lista(v) => match v.get(i) {
                                    Some(Valor::Texto(t)) => mapa.letra(c, unidades(t)),
                                    _ => break,
                                },
                                _ => break,
                            }
                        }
                    }
                }
                b"endcidchar" => {
                    for par in comando.valores.chunks_exact(2) {
                        if let [Valor::Texto(c), Valor::Numero(n)] = par {
                            if let Some(c) = codigo(c) {
                                mapa.desenho(c, *n as u32);
                            }
                        }
                    }
                }
                b"endcidrange" => {
                    for tres in comando.valores.chunks_exact(3) {
                        let [Valor::Texto(de), Valor::Texto(ate), Valor::Numero(n)] = tres else { continue };
                        let (Some(de), Some(ate)) = (codigo(de), codigo(ate)) else { continue };
                        for (i, c) in (de..=ate).enumerate().take(DEMAIS) {
                            mapa.desenho(c, *n as u32 + i as u32);
                        }
                    }
                }
                b"usecmap" => mapa.usa_outra = true,
                b"def" => {
                    if let [.., Valor::Nome(n), Valor::Numero(v)] = &comando.valores[..] {
                        mapa.em_pe |= n == b"WMode" && *v == 1.0;
                    }
                }
                _ => {}
            }
        }
        mapa.largo = larguras.first().copied().filter(|l| larguras.iter().all(|o| o == l));
        mapa
    }

    fn letra(&mut self, c: u32, texto: Vec<u16>) {
        if self.letras.len() < DEMAIS {
            self.letras.insert(c, texto);
        }
    }

    fn desenho(&mut self, c: u32, n: u32) {
        if self.desenhos.len() < DEMAIS {
            self.desenhos.insert(c, n);
        }
    }

    /// A tabela de letras escrita de novo, só com o que ela diz.
    pub fn escrever_letras(&self, largo: usize) -> Vec<u8> {
        let hex = |n: u32| format!("<{n:0l$x}>", l = largo * 2);
        let mut s = String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n");
        let maior = u32::MAX >> (32 - 8 * largo.clamp(1, 4) as u32);
        s.push_str(&format!("1 begincodespacerange\n{} {}\nendcodespacerange\n", hex(0), hex(maior)));
        let pares: Vec<_> = self.letras.iter().filter(|(c, _)| **c <= maior).collect();
        for grupo in pares.chunks(100) {
            s.push_str(&format!("{} beginbfchar\n", grupo.len()));
            for (c, texto) in grupo {
                let texto: String = texto.iter().map(|u| format!("{u:04x}")).collect();
                s.push_str(&format!("{} <{texto}>\n", hex(**c)));
            }
            s.push_str("endbfchar\n");
        }
        s.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
        s.into_bytes()
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_e_escreve_a_tabela_de_letras() {
        let m = Mapa::ler(
            b"/CIDInit /ProcSet findresource begin begincmap /WMode 0 def % segredo\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n\
              2 beginbfchar <0003> <0020> <0010> <00660069> endbfchar 2 beginbfrange <0011> <0013> <0041> <0020> <0021> [<0061> <0062>] endbfrange endcmap",
        );
        assert_eq!(m.largo, Some(2));
        let letra = |c: u32| String::from_utf16_lossy(&m.letras[&c]);
        assert_eq!([3, 0x10, 0x11, 0x13, 0x20, 0x21].map(letra), [" ", "fi", "A", "C", "a", "b"]);
        let escrita = m.escrever_letras(2);
        assert!(!escrita.windows(7).any(|j| j == b"segredo"));
        assert_eq!(Mapa::ler(&escrita), m);
    }

    #[test]
    fn le_a_tabela_de_desenhos() {
        let m = Mapa::ler(b"/WMode 1 def 1 begincodespacerange <00> <ff> endcodespacerange 1 begincidrange <01> <03> 7 endcidrange 1 begincidchar <09> 2 endcidchar");
        assert_eq!((m.largo, m.em_pe), (Some(1), true));
        assert_eq!(m.desenhos, BTreeMap::from([(1, 7), (2, 8), (3, 9), (9, 2)]));
    }
}
