//! Os PDFs em que não se grava, para a tela saber antes de a pessoa começar a anotar.

use crate::anotar::Mudanca;
use crate::documento::Documento;
use crate::falha::Motivo;
use crate::pdfium::Pdf;
use lopdf::{Dictionary, Object, ObjectId};

/// Por que não se anota nele.
pub fn recusa(doc: &Documento, pdf: &Pdf) -> Option<Motivo> {
    if !pdf.deixa_anotar() {
        return Some(Motivo::Protegido);
    }
    a_assinatura_proibe(doc, ANOTAR_PODE).then_some(Motivo::Assinado)
}

/// Por que não se preenche o formulário dele.
pub fn recusa_ao_preencher(doc: &Documento, pdf: &Pdf) -> Option<Motivo> {
    if !pdf.deixa_preencher() {
        return Some(Motivo::Protegido);
    }
    a_assinatura_proibe(doc, PREENCHER_PODE).then_some(Motivo::Assinado)
}

/// Por que estas mudanças não se gravam nele.
pub fn recusa_a(doc: &Documento, pdf: &Pdf, mudancas: &[Mudanca]) -> Option<Motivo> {
    let ao_anotar = || recusa(doc, pdf).filter(|_| mudancas.iter().any(|m| !m.preenche()));
    let ao_preencher = || recusa_ao_preencher(doc, pdf).filter(|_| mudancas.iter().any(|m| m.preenche()));
    ao_anotar().or_else(ao_preencher)
}

/// Os campos já assinados, cada um com a assinatura dele.
pub fn assinaturas<'d>(doc: &'d Documento) -> impl Iterator<Item = (ObjectId, &'d Dictionary)> {
    doc.objetos().filter_map(|(id, o)| {
        let valor = doc.campo(doc.dicionario(o)?, "V").and_then(|v| doc.dicionario(v))?;
        valor.has(b"ByteRange").then_some((*id, valor))
    })
}

/// Acrescentar no fim não toca nos bytes que a assinatura cobre, e a conta dela continua certa. Mas o validador do
/// governo (ITI) e outros deixam de confirmar um arquivo que cresceu depois de assinado, a menos que quem certificou
/// tenha escrito nele que isto pode (`precisa`). Só esse se aceita.
fn a_assinatura_proibe(doc: &Documento, precisa: i64) -> bool {
    // Os direitos de uso que a Adobe dava a um arquivo, uma assinatura antiga que qualquer mudança desfaz.
    let direitos = doc.catalogo().and_then(|c| doc.campo(c, "Perms")).and_then(|p| doc.dicionario(p));
    if direitos.is_some_and(|p| p.has(b"UR3") || p.has(b"UR")) {
        return true;
    }
    let mut assinado = false;
    let mut regras = Vec::new();
    for (id, assinatura) in assinaturas(doc) {
        assinado = true;
        regras.extend(da_certificacao(doc, assinatura));
        // O campo pode mandar trancar o documento quando se assina.
        let campo = doc.objeto(id).and_then(|o| doc.dicionario(o));
        regras.extend(campo.and_then(|c| doc.campo(c, "Lock")).and_then(|l| numero(doc, doc.dicionario(l)?, "P")));
    }
    assinado && (regras.is_empty() || regras.iter().any(|r| *r < precisa))
}

/// O que quem certifica deixa fazer depois: 1 é nada, 2 é preencher e assinar, 3 é também anotar.
const PREENCHER_PODE: i64 = 2;
const ANOTAR_PODE: i64 = 3;

fn da_certificacao(doc: &Documento, assinatura: &Dictionary) -> Option<i64> {
    let Some(Object::Array(referencias)) = doc.campo(assinatura, "Reference") else { return None };
    let certifica = |r: &&Dictionary| matches!(doc.campo(r, "TransformMethod"), Some(Object::Name(n)) if n == b"DocMDP");
    let r = referencias.iter().filter_map(|r| doc.dicionario(r)).find(certifica)?;
    let escrito = doc.campo(r, "TransformParams").and_then(|p| numero(doc, doc.dicionario(p)?, "P"));
    Some(escrito.unwrap_or(2))
}

fn numero(doc: &Documento, d: &Dictionary, chave: &str) -> Option<i64> {
    doc.campo(d, chave).and_then(|o| o.as_i64().ok())
}
