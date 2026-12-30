//! O nome de quem assinou, como a pessoa o escreveria. No certificado ele vem em maiúsculas e, na ICP-Brasil, com o CPF
//! ou o CNPJ atrás: esse número nunca se mostra.

use super::asn1::{Certificado, No};

pub fn de(certificado: &[u8]) -> String {
    Certificado::ler(certificado).and_then(|c| comum(&c.titular)).map(|n| arrumar(&n)).unwrap_or_default()
}

fn comum(titular: &No) -> Option<String> {
    let partes = titular.filhos()?;
    let mut nomes = partes.iter().filter_map(|p| {
        let par = p.filhos()?.first()?.filhos()?;
        (par.first()?.oid()? == [0x55, 4, 3]).then(|| par.get(1).map(texto))?
    });
    nomes.next_back()
}

fn texto(n: &No) -> String {
    match n.tipo {
        0x1e => String::from_utf16_lossy(&n.dentro.chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect::<Vec<_>>()),
        // T61String, que na prática é Latin-1.
        0x14 => n.dentro.iter().map(|b| *b as char).collect(),
        _ => String::from_utf8_lossy(n.dentro).into_owned(),
    }
}

/// Escondem ou viram as letras em volta ("Ana" pode aparecer como outro nome).
fn invisivel(c: char) -> bool {
    c.is_control() || matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e0fff}')
}

fn arrumar(cru: &str) -> String {
    let limpo: String = cru.chars().filter(|c| !invisivel(*c)).take(200).collect();
    let numeros = |p: &str| p.bytes().filter(u8::is_ascii_digit).count();
    // Um CPF, um CNPJ ou outro número de documento, com ou sem pontos, e um e-mail.
    let da_pessoa = |p: &str| p.contains('@') || (numeros(p) >= 8 && !p.chars().any(char::is_alphabetic));
    let empresa = limpo.split([':', ' ']).any(|p| da_pessoa(p) && numeros(p) == 14);
    // O nome acaba no último ":" que tem um número depois.
    let nome = match limpo.rsplit_once(':') {
        Some((nome, n)) if n.split_whitespace().all(da_pessoa) => nome,
        _ => &limpo[..],
    };
    let nome = nome.split_whitespace().filter(|p| !da_pessoa(p)).collect::<Vec<_>>().join(" ");
    // O nome de uma empresa tem siglas ("LTDA", "S.A."): fica como veio. E quem já escreveu com minúsculas sabe o que quis.
    if empresa || nome.chars().any(char::is_lowercase) {
        return nome;
    }
    let palavra = |(i, p): (usize, &str)| {
        let baixa = p.to_lowercase();
        if i > 0 && matches!(&baixa[..], "da" | "das" | "de" | "di" | "do" | "dos" | "e") {
            return baixa;
        }
        let mut comeca = true;
        baixa.chars().flat_map(|c| {
            let sai: Vec<char> = if comeca { c.to_uppercase().collect() } else { vec![c] };
            comeca = matches!(c, '-' | '\'' | '’' | '.');
            sai
        }).collect()
    };
    nome.split(' ').enumerate().map(palavra).collect::<Vec<String>>().join(" ")
}

#[cfg(test)]
mod testes {
    use super::arrumar;

    #[test]
    fn os_nomes() {
        for (cru, certo) in [
            ("JOANA PRATES", "Joana Prates"),
            ("HELENA DUARTE PIRES:00000000000", "Helena Duarte Pires"),
            ("JOSÉ DOS SANTOS E SILVA", "José dos Santos e Silva"),
            ("ANA D'ÁVILA SÁ-NOGUEIRA", "Ana D'Ávila Sá-Nogueira"),
            ("PADARIA DO LARGO LTDA:00000000000000", "PADARIA DO LARGO LTDA"),
            ("Joana de Prates", "Joana de Prates"),
            ("NOTA: 3", "Nota: 3"),
            ("HELENA PIRES:000.000.000-00", "Helena Pires"),
            ("HELENA PIRES 00000000000", "Helena Pires"),
            ("HELENA PIRES:ninguem@exemplo.example", "Helena Pires"),
            ("HELENA PIRES:", "Helena Pires"),
            ("BAR 24 HORAS LTDA:00.000.000/0000-00", "BAR 24 HORAS LTDA"),
            ("ANA\u{202e}SEVLA\u{200b} \u{7}LIMA", "Anasevla Lima"),
            ("00000000000", ""),
        ] {
            assert_eq!(arrumar(cru), certo);
        }
    }
}
