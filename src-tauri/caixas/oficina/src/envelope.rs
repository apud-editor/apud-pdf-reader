//! Uma carta e um PDF juntos, entre a interface e o programa: o tamanho da carta (4 bytes), a carta em JSON e, daí em
//! diante, o PDF, que assim não passa por JSON. O outro lado é src/ponte/copia.ts.

use serde::{de::DeserializeOwned, Serialize};

pub fn abrir<T: DeserializeOwned>(corpo: &[u8]) -> Option<(T, &[u8])> {
    let (tamanho, resto) = corpo.split_first_chunk::<4>()?;
    let (carta, pdf) = resto.split_at_checked(u32::from_le_bytes(*tamanho) as usize)?;
    Some((serde_json::from_slice(carta).ok()?, pdf))
}

pub fn fechar(carta: &impl Serialize, pdf: &[u8]) -> Vec<u8> {
    let carta = serde_json::to_vec(carta).unwrap_or_default();
    [&(carta.len() as u32).to_le_bytes()[..], &carta, pdf].concat()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::Levar;

    #[test]
    fn vai_e_volta() {
        let corpo = fechar(&"Lição", b"%PDF");
        assert_eq!(corpo, "\x09\0\0\0\"Lição\"%PDF".as_bytes());
        assert_eq!(abrir::<String>(&corpo).unwrap(), ("Lição".into(), &b"%PDF"[..]));
        assert_eq!(abrir::<String>(&fechar(&"só a carta", b"")).unwrap().1, b"");
        assert!(abrir::<String>(&corpo[..6]).is_none() && abrir::<String>(b"").is_none() && abrir::<String>(b"%PDF-1.7").is_none());
    }

    #[test]
    fn a_interface_diz_o_que_levar_de_tres_jeitos() {
        let le = |t: &str| serde_json::from_str::<Levar>(t).unwrap();
        assert_eq!(le("\"todas\""), Levar::Todas);
        assert_eq!(le("\"nenhuma\""), Levar::Nenhuma);
        assert_eq!(le("[\"a\",\"b\"]"), Levar::Estas(vec!["a".into(), "b".into()]));
        assert!(serde_json::from_str::<Levar>("\"algumas\"").is_err());
        assert_eq!(serde_json::to_string(&Levar::Estas(vec!["a".into()])).unwrap(), "[\"a\"]");
    }
}
