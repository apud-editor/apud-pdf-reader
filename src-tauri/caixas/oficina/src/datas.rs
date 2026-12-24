//! As datas: ISO 8601 na interface ("2026-12-23T18:00:00Z"), "D:20261223180000Z" no PDF. O PDF não guarda frações de
//! segundo.

/// `None` quando não é uma data.
pub fn para_pdf(iso: &str) -> Option<String> {
    let b = iso.as_bytes();
    let certo = b.len() >= 19 && b[4] == b'-' && b[7] == b'-' && matches!(b[10], b'T' | b't' | b' ') && b[13] == b':' && b[16] == b':';
    if !certo {
        return None;
    }
    let partes = [&iso.get(0..4)?, &iso.get(5..7)?, &iso.get(8..10)?, &iso.get(11..13)?, &iso.get(14..16)?, &iso.get(17..19)?];
    let numeros: String = partes.iter().map(|p| **p).collect();
    if !numeros.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let resto = iso.get(19..)?;
    let fuso = resto.trim_start_matches('.').trim_start_matches(|c: char| c.is_ascii_digit());
    let fuso = match fuso.as_bytes() {
        [] | [b'Z' | b'z'] => "Z".to_string(),
        [sinal @ (b'+' | b'-'), h1, h2, b':', m1, m2] if [h1, h2, m1, m2].iter().all(|c| c.is_ascii_digit()) => {
            if [h1, h2, m1, m2].iter().all(|c| **c == b'0') {
                "Z".into()
            } else {
                format!("{}{}{}'{}{}'", *sinal as char, *h1 as char, *h2 as char, *m1 as char, *m2 as char)
            }
        }
        _ => return None,
    };
    Some(format!("D:{numeros}{fuso}"))
}

/// Aceita as datas incompletas que o PDF permite. Vazio quando não dá para entender.
pub fn para_iso(pdf: &str) -> String {
    let s = pdf.trim();
    let s = s.strip_prefix("D:").unwrap_or(s);
    let fim = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len()).min(14);
    let (numeros, fuso) = s.split_at(fim);
    if numeros.len() < 4 || numeros.len() % 2 != 0 {
        return String::new();
    }
    let parte = |de: usize, falta: &str, min: u8, max: u8| -> Option<String> {
        let p = numeros.get(de..de + 2).unwrap_or(falta);
        p.parse::<u8>().ok().filter(|n| (min..=max).contains(n)).map(|_| p.to_string())
    };
    let achadas = (parte(4, "01", 1, 12), parte(6, "01", 1, 31), parte(8, "00", 0, 23), parte(10, "00", 0, 59), parte(12, "00", 0, 59));
    let (Some(mes), Some(dia), Some(hora), Some(minuto), Some(segundo)) = achadas else { return String::new() };
    let f: Vec<char> = fuso.chars().filter(|c| *c != '\'').collect();
    let fuso = match f[..] {
        [sinal @ ('+' | '-'), h1, h2, ref m @ ..] if h1.is_ascii_digit() && h2.is_ascii_digit() => {
            let (m1, m2) = match m {
                [m1, m2, ..] if m1.is_ascii_digit() && m2.is_ascii_digit() => (*m1, *m2),
                _ => ('0', '0'),
            };
            if [h1, h2, m1, m2] == ['0'; 4] { "Z".into() } else { format!("{sinal}{h1}{h2}:{m1}{m2}") }
        }
        _ => "Z".to_string(),
    };
    format!("{}-{mes}-{dia}T{hora}:{minuto}:{segundo}{fuso}", &numeros[..4])
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn vai_e_volta() {
        for (iso, pdf) in [
            ("2026-12-23T18:00:00Z", "D:20261223180000Z"),
            ("2026-12-23T15:00:09-03:00", "D:20261223150009-03'00'"),
            ("2026-01-02T03:04:05+05:30", "D:20260102030405+05'30'"),
        ] {
            assert_eq!(para_pdf(iso).as_deref(), Some(pdf));
            assert_eq!(para_iso(pdf), iso);
        }
        assert_eq!(para_pdf("2026-12-23T18:00:00.123Z").as_deref(), Some("D:20261223180000Z"));
    }

    #[test]
    fn as_datas_dos_outros_programas() {
        assert_eq!(para_iso("D:20261101120000Z"), "2026-11-01T12:00:00Z");
        assert_eq!(para_iso("D:20261101120000-03'00"), "2026-11-01T12:00:00-03:00");
        assert_eq!(para_iso("D:20261101120000Z00'00'"), "2026-11-01T12:00:00Z");
        assert_eq!(para_iso("20261101"), "2026-11-01T00:00:00Z");
        for ruim in ["", "ontem", "D:2026139", "D:20261340", "D:+", "é"] {
            assert_eq!(para_iso(ruim), "", "{ruim}");
        }
        for ruim in ["", "ontem", "2026-12-23", "2026-12-23T18:00:00é", "ééééééééééééééééé"] {
            assert_eq!(para_pdf(ruim), None, "{ruim}");
        }
    }
}
