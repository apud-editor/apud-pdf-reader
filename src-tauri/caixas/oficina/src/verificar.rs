//! Verificar as assinaturas digitais de um PDF, sem internet: quem assinou, quando, e se o PDF mudou depois.
//!
//! São três perguntas, e cada uma tem o seu arquivo:
//! - os bytes assinados são os que estão aqui, e a conta da assinatura fecha? (`asn1.rs` lê o envelope)
//! - o certificado de quem assinou vem do gov.br ou da ICP-Brasil, e valia naquela hora? (`confianca.rs`)
//! - o que veio depois da assinatura são só outras assinaturas? (`depois.rs`)
//!
//! Na dúvida, nunca se diz que está certo. O que não se consulta é se o certificado foi cancelado: isso pede internet.

pub(crate) mod asn1;
mod confianca;
mod depois;
mod nomes;
#[cfg(test)]
mod golpes;
#[cfg(test)]
mod testes;

use crate::datas;
use crate::documento::Documento;
use crate::recusa::assinaturas;
use asn1::Envelope;
pub use confianca::{do_governo, Autoridades, Quem};
use lopdf::{Dictionary, Object, ObjectId};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Assinatura {
    /// Como se mostra: "Joana Prates". Sem o número de documento que o certificado traz. Vazio se não se sabe.
    pub nome: String,
    /// A hora que a própria assinatura declara, em ISO.
    pub quando: Option<String>,
    /// Quem garante o nome. `None`: não deu para confirmar, e `porque` diz o motivo.
    pub quem: Option<Quem>,
    pub porque: Option<Porque>,
    /// O que se vê pode não ser o que foi assinado. `None`: a conta não se conferiu, e não dá para saber.
    pub mudou: Option<bool>,
}

/// A `marca` diz de que versão do arquivo é a resposta.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Verificado {
    pub marca: String,
    pub assinaturas: Vec<Assinatura>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Porque {
    /// Não vem do gov.br nem da ICP-Brasil.
    Desconhecido,
    /// Diz ser de uma autoridade da ICP-Brasil que o leitor não sabe conferir: antiga demais, de curvas novas ou fora
    /// da lista vigente do ITI. Não garante nada, nem que seja mesmo dela.
    Autoridade,
    /// O certificado não valia na hora da assinatura.
    ForaDoPrazo,
    /// É de um tipo que o leitor não sabe conferir.
    Tipo,
    /// A assinatura está estragada ou foi forjada.
    NaoConfere,
}

/// Uma assinatura maior que isto não é uma assinatura.
const MAIOR: usize = 1 << 20;

/// O desenho de uma assinatura pode ir por cima do que já estava na página. Uma de verdade não ocupa tanto dela.
const TAPA_DEMAIS: f64 = 1.0 / 3.0;

/// Na ordem em que foram feitas.
pub fn verificar(bytes: &[u8], senha: &str, doc: &Documento, de: &Autoridades) -> Vec<Assinatura> {
    let mut lidas: Vec<Lida> = assinaturas(doc).map(|(campo, v)| Lida::de(bytes, doc, campo, v, de)).collect();
    lidas.sort_by_key(|l| l.fim);
    let mudou: Vec<_> = lidas.iter().map(|l| l.mudou(bytes, senha, doc, &lidas)).collect();
    let mut vistas = HashSet::new();
    let mostradas = lidas.iter().zip(&mudou).enumerate().filter(|(_, (l, _))| !l.carimbo && vistas.insert(l.dono));
    mostradas
        .map(|(i, (l, m))| {
            // O que mudou depois da segunda assinatura mudou também depois da primeira.
            let adiante = l.fecha && mudou[i..].contains(&Some(true));
            Assinatura { mudou: if adiante { Some(true) } else { *m }, ..l.assinatura.clone() }
        })
        .collect()
}

struct Lida {
    campo: ObjectId,
    /// O objeto em que ela está escrita. Dois campos podem mostrar a mesma.
    dono: ObjectId,
    /// Até onde vai, no arquivo, o que ela cobre.
    fim: usize,
    /// Diz a hora, e não quem assinou.
    carimbo: bool,
    /// Os bytes que ela cobre são os que foram assinados. `None`: não se sabe fazer a conta.
    intacta: Option<bool>,
    /// Além disso, foi mesmo feita com o certificado que traz.
    fecha: bool,
    assinatura: Assinatura,
}

impl Lida {
    fn de(bytes: &[u8], doc: &Documento, campo: ObjectId, v: &Dictionary, de: &Autoridades) -> Self {
        let dono = doc.objeto(campo).and_then(|o| doc.dicionario(o)?.get(b"V").ok()?.as_reference().ok()).unwrap_or(campo);
        let tipo = match doc.campo(v, "SubFilter") {
            Some(Object::Name(n)) => &n[..],
            _ => b"",
        };
        let sem_nome = |fim, intacta, porque| Lida {
            campo,
            dono,
            fim,
            carimbo: tipo == b"ETSI.RFC3161",
            intacta,
            fecha: false,
            assinatura: Assinatura { nome: String::new(), quando: None, quem: None, porque: Some(porque), mudou: None },
        };
        let Some(Coberto { antes, envelope, depois, fim }) = Coberto::achar(bytes, doc, dono, v) else {
            return sem_nome(bytes.len(), Some(false), Porque::NaoConfere);
        };
        if !matches!(tipo, b"adbe.pkcs7.detached" | b"ETSI.CAdES.detached") {
            return sem_nome(fim, None, Porque::Tipo);
        }
        let Some(e) = Envelope::ler(&envelope) else { return sem_nome(fim, Some(false), Porque::NaoConfere) };
        let Some(resumo) = e.resumo.de(&[antes, depois]) else { return sem_nome(fim, None, Porque::Tipo) };
        let do_pdf = || match doc.campo(v, "M") {
            Some(Object::String(m, _)) => Some(datas::para_iso(&String::from_utf8_lossy(m))).filter(|d| !d.is_empty()),
            _ => None,
        };
        let (quando, conferida, intacta) = match &e.atributos {
            Some(a) => {
                let quando = a.quando.clone().or_else(do_pdf);
                (quando.clone(), confianca::conferir(&e, &a.em_der, quando.as_deref(), de), Some(a.resumo.as_ref() == Some(&resumo)))
            }
            // Sem os atributos, é a própria conta que diz se os bytes são os mesmos.
            None => {
                let quando = do_pdf();
                let conferida = confianca::conferir(&e, &[antes, depois].concat(), quando.as_deref(), de);
                let intacta = match conferida {
                    Err(Porque::Tipo) => None,
                    c => Some(c != Err(Porque::NaoConfere)),
                };
                (quando, conferida, intacta)
            }
        };
        // Sem a conta fechar, o certificado pode ser de qualquer um: o nome dele não quer dizer nada.
        let forjada = conferida == Err(Porque::NaoConfere);
        let nome = if forjada { String::new() } else { nomes::de(&e.de_quem) };
        let quando = quando.filter(|_| !forjada);
        Lida {
            campo,
            dono,
            fim,
            carimbo: false,
            intacta,
            fecha: intacta == Some(true) && !matches!(conferida, Err(Porque::NaoConfere | Porque::Tipo)),
            assinatura: Assinatura { nome, quando, quem: conferida.ok(), porque: conferida.err(), mudou: None },
        }
    }

    fn mudou(&self, bytes: &[u8], senha: &str, doc: &Documento, todas: &[Lida]) -> Option<bool> {
        if self.carimbo {
            return None;
        }
        if self.intacta == Some(false) {
            return Some(true);
        }
        // Só se diz que não mudou com a conta fechada.
        if !self.fecha {
            return None;
        }
        // Só outra assinatura, feita depois desta, explica por que o arquivo cresceu.
        let depois = todas.iter().filter(|o| o.fim > self.fim && depois::quanto_tapa(doc, o.campo) <= if o.carimbo { 0.0 } else { TAPA_DEMAIS });
        let (certas, outras): (Vec<_>, Vec<_>) = depois.partition(|o| o.carimbo || (o.intacta == Some(true) && o.assinatura.porque != Some(Porque::NaoConfere)));
        let mut boas: Vec<ObjectId> = certas.iter().map(|o| o.campo).collect();
        if depois::so_assinaturas(bytes, senha, self.fim, doc, &boas) {
            return Some(false);
        }
        // Se o que veio depois é uma assinatura de um tipo que não se confere, não dá para saber o que ela trouxe.
        let sem_conta = outras.iter().filter(|o| o.intacta.is_none()).count();
        boas.extend(outras.iter().filter(|o| o.intacta.is_none()).map(|o| o.campo));
        if sem_conta > 0 && depois::so_assinaturas(bytes, senha, self.fim, doc, &boas) { None } else { Some(true) }
    }
}

/// O que a assinatura cobre: tudo, menos o buraco em que ela mesma está escrita.
struct Coberto<'b> {
    antes: &'b [u8],
    envelope: Vec<u8>,
    depois: &'b [u8],
    fim: usize,
}

impl<'b> Coberto<'b> {
    /// `None` se há qualquer outra coisa no buraco, ou se ela não começa no começo do arquivo.
    fn achar(bytes: &'b [u8], doc: &Documento, dono: ObjectId, v: &Dictionary) -> Option<Self> {
        let Some(Object::Array(partes)) = doc.campo(v, "ByteRange") else { return None };
        let partes = partes.iter().map(|p| p.as_i64().ok().and_then(|n| usize::try_from(n).ok())).collect::<Option<Vec<_>>>()?;
        let [0, a, b, quanto] = partes[..] else { return None };
        let fim = b.checked_add(quanto)?;
        let buraco = bytes.get(a..b).filter(|x| x.len() <= MAIOR)?;
        let escrito = buraco.strip_prefix(b"<")?.strip_suffix(b">")?;
        let numeros: Vec<u8> = escrito.iter().filter(|c| !c.is_ascii_whitespace()).map(|c| (*c as char).to_digit(16).map(|d| d as u8)).collect::<Option<_>>()?;
        let envelope = numeros.chunks(2).map(|p| p[0] << 4 | p.get(1).unwrap_or(&0)).collect();
        // Quem copia para outro lugar a assinatura de alguém, com a data que quer, escreve depois do que ela cobre.
        (doc.onde(dono)? < a).then_some(Self { antes: &bytes[..a], envelope, depois: bytes.get(b..fim)?, fim })
    }
}
