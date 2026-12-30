//! Em quem se confia: só nas duas cadeias do governo, que vão dentro do programa. Nem o Windows nem o PDF acrescentam
//! outra. A conta e o caminho até a raiz são da biblioteca rustls-webpki, a mesma que protege a atualização.

use super::asn1::{seguidas, Certificado, Envelope, Resumo};
use super::Porque;
use rustls_pki_types::{CertificateDer, SignatureVerificationAlgorithm, TrustAnchor, UnixTime};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::Duration;
use webpki::ring::*;
use webpki::{anchor_from_trusted_cert, EndEntityCert, Error, ExtendedKeyUsageValidator, KeyPurposeIdIter};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Quem {
    #[serde(rename = "gov.br")]
    GovBr,
    #[serde(rename = "icp-brasil")]
    IcpBrasil,
}

/// Uma cadeia: as raízes, em que se confia, e as do meio, que só ajudam a chegar a elas.
pub struct Cadeia {
    raizes: Vec<CertificateDer<'static>>,
    meio: Vec<CertificateDer<'static>>,
}

impl Cadeia {
    /// Certificados em DER, um atrás do outro.
    pub fn nova(raizes: &'static [u8], meio: &'static [u8]) -> Self {
        let separar = |b| seguidas(b).unwrap_or_default().iter().map(|n| CertificateDer::from(n.inteiro)).collect();
        Self { raizes: separar(raizes), meio: separar(meio) }
    }
}

pub struct Autoridades {
    cadeias: [(Quem, Cadeia); 2],
    /// Os nomes das que se conhecem e não se conferem.
    outras: Vec<&'static [u8]>,
}

impl Autoridades {
    pub fn novas(govbr: Cadeia, icp: Cadeia, outras: &'static [u8]) -> Self {
        Self { cadeias: [(Quem::GovBr, govbr), (Quem::IcpBrasil, icp)], outras: seguidas(outras).unwrap_or_default().iter().map(|n| n.inteiro).collect() }
    }
}

const TODAS: &[&dyn SignatureVerificationAlgorithm] = &[
    ECDSA_P256_SHA256, ECDSA_P256_SHA384, ECDSA_P384_SHA256, ECDSA_P384_SHA384,
    RSA_PKCS1_2048_8192_SHA256, RSA_PKCS1_2048_8192_SHA384, RSA_PKCS1_2048_8192_SHA512,
];

/// Quem assinou, se a conta fecha e o certificado vem de uma das duas cadeias.
pub fn conferir(e: &Envelope, assinado: &[u8], quando: Option<&str>, de: &Autoridades) -> Result<Quem, Porque> {
    let der = CertificateDer::from(&e.de_quem[..]);
    let pessoa = EndEntityCert::try_from(&der).map_err(|_| Porque::Tipo)?;
    a_conta(&pessoa, e, assinado)?;
    let agora = || std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let quando = quando.and_then(segundos).unwrap_or_else(agora);
    let outros: Vec<_> = e.outros.iter().map(|c| CertificateDer::from(&c[..])).collect();
    let mut porque = Porque::Desconhecido;
    for (quem, cadeia) in &de.cadeias {
        let raizes: Vec<TrustAnchor> = cadeia.raizes.iter().filter_map(|c| anchor_from_trusted_cert(c).ok()).collect();
        let meio: Vec<_> = cadeia.meio.iter().chain(&outros).cloned().collect();
        let em = |t| pessoa.verify_for_usage(TODAS, &raizes, &meio, UnixTime::since_unix_epoch(Duration::from_secs(t)), ParaQualquerUso, None, None).map(|_| ());
        match em(quando) {
            Ok(()) => return Ok(*quem),
            // Vencido pode ser também desconhecido: confere-se numa hora em que ele valia.
            Err(Error::CertExpired { not_after: t, .. } | Error::CertNotValidYet { not_before: t, .. }) => {
                if em(t.as_secs()).is_ok() {
                    porque = Porque::ForaDoPrazo;
                }
            }
            Err(Error::UnsupportedSignatureAlgorithmContext(_) | Error::UnsupportedSignatureAlgorithmForPublicKeyContext(_)) => porque = Porque::Tipo,
            Err(_) => {}
        }
    }
    let emissor = Certificado::ler(&e.de_quem).map(|c| c.quem_emitiu);
    if porque == Porque::Desconhecido && emissor.is_some_and(|n| de.outras.contains(&n)) {
        porque = Porque::Autoridade;
    }
    Err(porque)
}

/// O certificado diz para que serve (entrar em sites, assinar e-mail…), e o gov.br e a ICP-Brasil não dizem igual.
struct ParaQualquerUso;
impl ExtendedKeyUsageValidator for ParaQualquerUso {
    fn validate(&self, _: KeyPurposeIdIter<'_, '_>) -> Result<(), Error> {
        Ok(())
    }
}

fn a_conta(pessoa: &EndEntityCert, e: &Envelope, assinado: &[u8]) -> Result<(), Porque> {
    const RSA: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 1];
    const CURVA: &[u8] = &[0x2a, 0x86, 0x48, 0xce, 0x3d];
    // Uma chave de curva pode ser de qualquer das duas: a biblioteca recusa a que não é.
    let formas: &[&dyn SignatureVerificationAlgorithm] = match (e.conta.strip_prefix(RSA), e.conta.strip_prefix(CURVA), e.resumo) {
        (Some([1 | 11]), _, Resumo::Sha256) => &[RSA_PKCS1_2048_8192_SHA256],
        (Some([1 | 12]), _, Resumo::Sha384) => &[RSA_PKCS1_2048_8192_SHA384],
        (Some([1 | 13]), _, Resumo::Sha512) => &[RSA_PKCS1_2048_8192_SHA512],
        (Some([10]), _, Resumo::Sha256) => &[RSA_PSS_2048_8192_SHA256_LEGACY_KEY],
        (Some([10]), _, Resumo::Sha384) => &[RSA_PSS_2048_8192_SHA384_LEGACY_KEY],
        (Some([10]), _, Resumo::Sha512) => &[RSA_PSS_2048_8192_SHA512_LEGACY_KEY],
        (_, Some([4, 3, 2] | [2, 1]), Resumo::Sha256) => &[ECDSA_P256_SHA256, ECDSA_P384_SHA256],
        (_, Some([4, 3, 3] | [2, 1]), Resumo::Sha384) => &[ECDSA_P256_SHA384, ECDSA_P384_SHA384],
        _ => &[],
    };
    let mut porque = Porque::Tipo;
    for forma in formas {
        match pessoa.verify_signature(*forma, assinado, &e.assinatura) {
            Ok(()) => return Ok(()),
            Err(Error::InvalidSignatureForPublicKey) => porque = Porque::NaoConfere,
            Err(_) => {}
        }
    }
    Err(porque)
}

/// De "2026-12-28T11:42:10-03:00" para os segundos desde 1970.
fn segundos(iso: &str) -> Option<u64> {
    let n = |a: usize, z: usize| iso.get(a..z)?.parse::<i64>().ok();
    let (ano, mes, dia) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    // Março primeiro: o dia a mais do ano bissexto fica no fim.
    let (a, m) = if mes > 2 { (ano, mes - 3) } else { (ano - 1, mes + 9) };
    let dias = 365 * a + a / 4 - a / 100 + a / 400 + (153 * m + 2) / 5 + dia - 1 - 719_468;
    let fuso = match iso.get(19..)? {
        "Z" => 0,
        f => (if f.starts_with('-') { -1 } else { 1 }) * (n(20, 22)? * 3600 + n(23, 25)? * 60),
    };
    u64::try_from(dias * 86_400 + n(11, 13)? * 3600 + n(14, 16)? * 60 + n(17, 19)? - fuso).ok()
}

/// As do governo, que vão dentro do programa.
pub fn do_governo() -> &'static Autoridades {
    static DELAS: OnceLock<Autoridades> = OnceLock::new();
    DELAS.get_or_init(|| {
        Autoridades::novas(
            Cadeia::nova(include_bytes!("../../certificados/govbr-raizes.der"), include_bytes!("../../certificados/govbr-meio.der")),
            Cadeia::nova(include_bytes!("../../certificados/icp-raizes.der"), include_bytes!("../../certificados/icp-meio.der")),
            include_bytes!("../../certificados/icp-outras.der"),
        )
    })
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::verificar::asn1::{a_primeira, hora};

    /// Quem junta os certificados é um script: aqui a mesma biblioteca que confere as pessoas confere cada autoridade.
    #[test]
    fn as_do_governo_se_leem_e_chegam_a_uma_raiz() {
        for (quem, c) in &do_governo().cadeias {
            assert!(!c.raizes.is_empty() && !c.meio.is_empty(), "{quem:?}");
            assert!(c.raizes.iter().all(|r| anchor_from_trusted_cert(r).is_ok()), "{quem:?}");
            for m in &c.meio {
                let partes = a_primeira(m).unwrap().filhos().unwrap();
                let filho = Certificado::ler(m).unwrap();
                let mae = |p: &&CertificateDer| Certificado::ler(p).unwrap().titular.inteiro == filho.quem_emitiu;
                // O primeiro byte da conta diz quantos bits sobram no fim: nenhum.
                let assinou = |p: &CertificateDer| EndEntityCert::try_from(p).is_ok_and(|p| TODAS.iter().any(|a| p.verify_signature(*a, partes[0].inteiro, &partes[2].dentro[1..]).is_ok()));
                assert!(EndEntityCert::try_from(m).is_ok() && c.raizes.iter().chain(&c.meio).filter(mae).any(assinou), "{quem:?}: {}", crate::verificar::nomes::de(m));
            }
        }
        assert!(!do_governo().outras.is_empty());
    }

    /// Quando este falhar, é hora de trocar os certificados: documentos/estado/6b.md diz como.
    #[test]
    fn a_raiz_em_uso_da_icp_ainda_vale_por_tres_meses() {
        let agora = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        let v5 = do_governo().cadeias[1].1.raizes.iter().find(|r| crate::verificar::nomes::de(r).ends_with(" v5")).expect("falta a raiz v5 da ICP-Brasil");
        // versão, número, conta, quem emitiu, validade: de quando, até quando
        let validade = a_primeira(v5).unwrap().filhos().unwrap()[0].filhos().unwrap()[4].filhos().unwrap();
        let vence = hora(&validade[1]).unwrap();
        assert_eq!(vence, "2029-03-02T23:59:38Z");
        assert!(agora + 90 * 86_400 < segundos(&vence).unwrap(), "a raiz v5 da ICP-Brasil vence em {vence}");
    }

    #[test]
    fn a_hora_vira_segundos() {
        for (iso, s) in [("1970-01-01T00:00:00Z", 0), ("2026-12-28T14:42:10Z", 1_798_468_930), ("2026-12-28T11:42:10-03:00", 1_798_468_930), ("2024-02-29T00:00:00Z", 1_709_164_800)] {
            assert_eq!(segundos(iso), Some(s), "{iso}");
        }
        assert_eq!(segundos("1960-01-01T00:00:00Z"), None);
    }
}
