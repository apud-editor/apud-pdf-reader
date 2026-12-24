//! O desenho sem os comandos que ficaram sem serviço quando o texto deles saiu: um lugar, uma cor e um "começa o texto"
//! para cada letra apagada contariam quantas eram.

use super::desenho::{comandos, Comando, Valor};
use std::collections::BTreeSet;

#[derive(PartialEq)]
enum Papel {
    Guarda,
    Texto,
    /// Vale até outro do mesmo tipo.
    Estado(&'static str),
    /// O nome de um conjunto de estados: chamado de novo, o de antes não serve mais.
    Conjunto(Vec<u8>),
    /// Um lugar dentro do texto: acaba com ele.
    NoTexto(&'static str),
    /// Junta-se aos outros da mesma lista: o lugar das coisas, um recorte.
    Soma,
}

const DENTRO: &str = "cor de dentro";
const DENTRO_DA_CONTA: &str = "cor de dentro, na conta";
const RISCO: &str = "cor do risco";
const RISCO_DA_CONTA: &str = "cor do risco, na conta";

/// `None` quando não se tem certeza: o desenho fica como estava.
pub fn enxugar(b: &[u8]) -> Option<Vec<u8>> {
    let mut saida = Vec::with_capacity(b.len());
    // O que ainda não serviu para nada.
    let mut espera: Vec<(Papel, Vec<u8>)> = Vec::new();
    let mut caminho: Vec<u8> = Vec::new();
    let mut recorta = false;
    let mut no_texto = false;
    for c in comandos(b) {
        let c = c.ok()?;
        let mut escrito = Vec::new();
        c.escrever(&mut escrito);
        let papel = match c.nome {
            b"q" if !no_texto => Papel::Guarda,
            b"Q" if !no_texto => {
                match espera.iter().rposition(|(p, _)| *p == Papel::Guarda) {
                    Some(i) => espera.truncate(i),
                    None => {
                        espera.clear();
                        saida.extend(escrito);
                    }
                }
                continue;
            }
            b"BT" if !no_texto => {
                no_texto = true;
                Papel::Texto
            }
            b"ET" if no_texto => {
                no_texto = false;
                let aberto = espera.iter().rposition(|(p, _)| *p == Papel::Texto);
                espera.retain(|(p, _)| !matches!(p, Papel::Texto | Papel::NoTexto(_)));
                if aberto.is_none() {
                    // O que vale depois do texto também se pode dizer fora dele.
                    saida.extend(escrito);
                }
                continue;
            }
            b"q" | b"Q" | b"BT" | b"ET" => return None,
            b"m" | b"l" | b"c" | b"v" | b"y" | b"re" | b"h" => {
                caminho.extend(escrito);
                continue;
            }
            b"W" | b"W*" => {
                recorta = true;
                caminho.extend(escrito);
                continue;
            }
            b"n" => {
                let mut todo = std::mem::take(&mut caminho);
                if !std::mem::take(&mut recorta) {
                    continue;
                }
                todo.extend(escrito);
                espera.push((Papel::Soma, todo));
                continue;
            }
            b"cm" => Papel::Soma,
            b"gs" => Papel::Conjunto(c.valores.first()?.nome()?.to_vec()),
            b"g" | b"rg" | b"k" | b"cs" => Papel::Estado(DENTRO),
            b"sc" | b"scn" => Papel::Estado(DENTRO_DA_CONTA),
            b"G" | b"RG" | b"K" | b"CS" => Papel::Estado(RISCO),
            b"SC" | b"SCN" => Papel::Estado(RISCO_DA_CONTA),
            b"w" => Papel::Estado("w"),
            b"J" => Papel::Estado("J"),
            b"j" => Papel::Estado("j"),
            b"M" => Papel::Estado("M"),
            b"d" => Papel::Estado("d"),
            b"ri" => Papel::Estado("ri"),
            b"i" => Papel::Estado("i"),
            b"Tf" => Papel::Estado("Tf"),
            b"Tc" => Papel::Estado("Tc"),
            b"Tw" => Papel::Estado("Tw"),
            b"Tz" => Papel::Estado("Tz"),
            b"TL" => Papel::Estado("TL"),
            b"Tr" => Papel::Estado("Tr"),
            b"Ts" => Papel::Estado("Ts"),
            b"Tm" if no_texto => {
                espera.retain(|(p, _)| !matches!(p, Papel::NoTexto(_)));
                Papel::NoTexto("inteiro")
            }
            b"Td" | b"T*" if no_texto => Papel::NoTexto("andar"),
            // O que desenha precisa de tudo o que veio antes. "TD" muda também o espaço entre as linhas.
            _ => {
                espera.drain(..).for_each(|(_, e)| saida.extend(e));
                saida.append(&mut caminho);
                recorta = false;
                saida.extend(escrito);
                continue;
            }
        };
        let nivel = espera.iter().rposition(|(p, _)| *p == Papel::Guarda).map_or(0, |i| i + 1);
        let mut i = 0;
        espera.retain(|(p, _)| {
            i += 1;
            let morre = match (&papel, p) {
                (Papel::Estado(a), Papel::Estado(b)) => a == b || *a == DENTRO && *b == DENTRO_DA_CONTA || *a == RISCO && *b == RISCO_DA_CONTA,
                (Papel::Conjunto(a), Papel::Conjunto(b)) => a == b,
                _ => false,
            };
            i <= nivel || !morre
        });
        espera.push((papel, escrito));
    }
    (!no_texto && caminho.is_empty()).then_some(saida)
}

/// Os nomes que os comandos deste desenho dizem: letras, figuras, cores.
pub fn chamados(b: &[u8]) -> Option<BTreeSet<Vec<u8>>> {
    let mut nomes = BTreeSet::new();
    for c in comandos(b) {
        let c: Comando = c.ok()?;
        nomes.extend(c.valores.iter().filter_map(Valor::nome).map(<[u8]>::to_vec));
    }
    Some(nomes)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn enxuto(t: &str) -> String {
        String::from_utf8(enxugar(t.as_bytes()).unwrap()).unwrap().split_whitespace().collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn o_texto_que_saiu_nao_deixa_rastro() {
        assert_eq!(enxuto("0 g BT /F1 9 Tf ET BT 1 0 0 1 5 5 Tm ET BT (a) Tj ET BT ET"), "0 g /F1 9 Tf BT (a) Tj ET");
        assert_eq!(enxuto("q 1 0 0 1 2 2 cm BT /F2 9 Tf ET Q q q 1 g Q Q (a) Tj"), "(a) Tj");
        assert_eq!(enxuto("BT (a) Tj 2 Tr 3 4 Td ET BT (b) Tj ET"), "BT (a) Tj ET 2 Tr BT (b) Tj ET");
        assert_eq!(enxuto("0 0 5 5 re n 0 0 9 9 re W n 1 g 0 0 5 5 re f 0 g"), "0 0 9 9 re W n 1 g 0 0 5 5 re f");
    }

    #[test]
    fn o_ultimo_estado_e_o_que_vale() {
        assert_eq!(enxuto("1 0 0 rg 0 1 0 rg /C cs 1 scn .5 scn 2 w 3 w f"), "/C cs .5 scn 3 w f");
        assert_eq!(enxuto("/C cs 1 scn 0 g f"), "0 g f");
        // O de fora do "q" volta a valer depois do "Q".
        assert_eq!(enxuto("1 g q 0 g f Q f"), "1 g q 0 g f Q f");
        assert_eq!(enxuto("/A gs /B gs /A gs f"), "/B gs /A gs f");
        assert_eq!(enxuto("1 0 0 1 2 0 cm 1 0 0 1 2 0 cm f"), "1 0 0 1 2 0 cm 1 0 0 1 2 0 cm f");
    }

    #[test]
    fn o_que_nao_se_entende_fica_como_esta() {
        assert_eq!(enxugar(b"BT q (a) Tj Q ET"), None);
        assert_eq!(enxugar(b"BT (a) Tj"), None);
        assert_eq!(enxugar(b"0 0 m 5 5 l"), None);
    }
}
