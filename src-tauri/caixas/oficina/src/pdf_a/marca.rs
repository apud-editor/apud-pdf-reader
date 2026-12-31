//! A marca de PDF/A, que mora na ficha do arquivo (XMP). Quem muda um PDF/A não pode deixar a marca nele, se ele deixou de
//! ser um: a pessoa o mandaria ao tribunal, e o tribunal o devolveria.

use super::conferir::ficha::{campos, PDFA, RDF};
use super::conferir::xml::{escrever, ler, No};
use super::conferir::{conferir, Falta};
use super::{Convertendo, Convertido};
use crate::cobrir::limpo::aberto;
use crate::documento::Documento;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use std::collections::BTreeMap;

/// O que a ficha diz: a parte da norma e o nível.
fn dita(ficha: &[u8]) -> Option<(String, String)> {
    let texto = std::str::from_utf8(ficha).ok()?;
    let (raiz, _) = ler(texto)?;
    let campos = campos(&raiz)?;
    let de = |nome: &str| campos.iter().find(|c| c.familia == PDFA && c.nome == nome).and_then(|c| c.primeiro()).unwrap_or_default().to_string();
    campos.iter().any(|c| c.familia == PDFA).then(|| (de("part"), de("conformance")))
}

/// Na dúvida, diz: uma ficha que aqui não se entende, outro programa pode entender.
fn diz(ficha: &[u8]) -> bool {
    dita(ficha).is_some() || ficha.windows(PDFA.len()).any(|p| p == PDFA.as_bytes())
}

/// A mesma ficha com outro nível, ou sem dizer que é um PDF/A.
fn com(ficha: &[u8], nivel: Option<&str>) -> Vec<u8> {
    fn mexer(n: &mut No, nivel: Option<&str>) {
        if n.e(RDF, "Description") {
            match nivel {
                Some(nivel) => {
                    n.atributos.iter_mut().filter(|a| a.familia == PDFA && a.nome == "conformance").for_each(|a| a.valor = nivel.into());
                    n.filhos.iter_mut().filter(|f| f.e(PDFA, "conformance")).for_each(|f| f.texto = nivel.into());
                }
                None => {
                    n.atributos.retain(|a| a.familia != PDFA);
                    n.filhos.retain(|f| f.familia != PDFA);
                }
            }
        } else {
            n.filhos.iter_mut().for_each(|f| mexer(f, nivel));
        }
    }
    let lida = std::str::from_utf8(ficha).ok().and_then(ler).map(|(mut raiz, _)| {
        mexer(&mut raiz, nivel);
        escrever(&raiz)
    });
    let certa = lida.filter(|t| dita(t.as_bytes()).map(|d| d.1) == nivel.map(str::to_string));
    let corpo = certa.unwrap_or_else(|| format!("<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"{RDF}\"></rdf:RDF></x:xmpmeta>"));
    format!("<?xpacket begin=\"\u{feff}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n{corpo}\n<?xpacket end=\"w\"?>").into_bytes()
}

/// A ficha que o arquivo tem de ter, com o que falta nele. `None`: a que está lá diz a verdade. `so_b`: entrou algo que o
/// nível mais alto (o "A", das marcas para quem ouve o texto) também cobraria, e isso aqui não se confere.
fn verdadeira(ficha: &[u8], faltas: &[Falta], so_b: bool) -> Option<Vec<u8>> {
    let (parte, nivel) = dita(ficha).unwrap_or_default();
    // O PDF/A-3 tem as mesmas regras, menos a dos anexos.
    match faltas.iter().all(|f| f.regra == "6.6.4-2" && parte == "3") {
        true if nivel == "B" || !so_b => None,
        true => Some(com(ficha, Some("B"))),
        false => Some(com(ficha, None)),
    }
}

fn do_stream(ficha: Vec<u8>, de: &Dictionary) -> Object {
    let mut d = de.clone();
    ["Filter", "DecodeParms"].iter().for_each(|k| drop(d.remove(k.as_bytes())));
    Object::Stream(Stream::new(d, ficha))
}

fn a_ficha(pdf: &Inteiro) -> Option<(ObjectId, &Stream, Vec<u8>)> {
    let catalogo = pdf.catalogo()?;
    let id = catalogo.get(b"Metadata").and_then(Object::as_reference).ok()?;
    let s = pdf.campo(catalogo, "Metadata")?.as_stream().ok()?;
    let ficha = aberto(pdf, s)?;
    diz(&ficha).then_some((id, s, ficha))
}

/// O que o arquivo diz ser: "2B", "1A"… Vazio, quando a marca está lá e não se entende.
pub fn dita_no(bytes: &[u8]) -> Option<String> {
    let pdf = Inteiro::como_esta(Document::load_mem(bytes).ok()?);
    a_ficha(&pdf).map(|(_, _, ficha)| dita(&ficha).map(|(parte, nivel)| parte + &nivel).unwrap_or_default())
}

/// Tira a marca, sem perguntar: com senha, nenhum arquivo é PDF/A.
pub fn tirar(pdf: &mut Inteiro) {
    if let Some((id, s, ficha)) = a_ficha(pdf) {
        let nova = do_stream(com(&ficha, None), &s.dict);
        pdf.objetos_mut().insert(id, nova);
    }
}

/// O mesmo, num arquivo já escrito.
pub fn sem(bytes: Vec<u8>) -> Vec<u8> {
    let Some(mut pdf) = Document::load_mem(&bytes).ok().map(Inteiro::como_esta) else { return bytes };
    if a_ficha(&pdf).is_none() {
        return bytes;
    }
    tirar(&mut pdf);
    pdf.escrever(&BTreeMap::new(), None).unwrap_or(bytes)
}

/// Um arquivo novo, com a marca certa: a que ele tinha, se ainda é um PDF/A, ou nenhuma. `so_b`: ver [`verdadeira`].
pub fn certa(bytes: Vec<u8>, so_b: bool) -> Vec<u8> {
    // Quase nenhum PDF tem a marca, e o que está cifrado já a perdeu.
    let Some(pdf) = Document::load_mem(&bytes).ok().filter(|p| p.encryption_state.is_none()) else { return bytes };
    let mut pdf = Inteiro::como_esta(pdf);
    let Some((id, s, ficha)) = a_ficha(&pdf) else { return bytes };
    let Some(nova) = verdadeira(&ficha, &conferir(&bytes), so_b).map(|f| do_stream(f, &s.dict)) else { return bytes };
    pdf.objetos_mut().insert(id, nova);
    pdf.escrever(&BTreeMap::new(), None).unwrap_or(bytes)
}

/// O mesmo, para o que se montou com um PDF/A. O que entrou nele quase sempre tem conserto (a letra de um número, que não
/// ia dentro do arquivo): converte-se de novo e, se nada se perde, continua a ser um. `false`: deixou de ser.
pub fn ainda_e(bytes: Vec<u8>) -> (Vec<u8>, bool) {
    if dita_no(&bytes).is_none() {
        return (bytes, true);
    }
    let bytes = certa(bytes, true);
    if dita_no(&bytes).is_some() {
        return (bytes, true);
    }
    match converter(&bytes) {
        Some(copia) => (copia, true),
        None => (bytes, false),
    }
}

/// Só se nada se perde e nada muda de cara.
fn converter(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut c = Convertendo::nova(bytes.to_vec(), "");
    while c.andar().ok()? < 1.0 {}
    let (dito, copia) = c.acabar().ok()?;
    copia.filter(|_| dito == Convertido::default())
}

/// O PDF em que se anota diz que é um PDF/A.
pub fn no_documento(doc: &Documento) -> bool {
    do_documento(doc).is_some()
}

fn do_documento<'d>(doc: &'d Documento) -> Option<(ObjectId, &'d Stream, Vec<u8>)> {
    let catalogo = doc.catalogo()?;
    let id = catalogo.get(b"Metadata").and_then(Object::as_reference).ok()?;
    let s = doc.objeto(id)?.as_stream().ok()?;
    let ficha = if s.dict.has(b"Filter") { s.decompressed_content().ok()? } else { s.content.clone() };
    diz(&ficha).then_some((id, s, ficha))
}

/// A ficha que o PDF passa a ter depois de anotado. `None`: fica a que está, porque nada piorou. O arquivo que já dizia sem
/// ser continua como a pessoa o tinha.
pub fn depois_de_anotar(doc: &Documento, antes: &[u8], depois: &[u8]) -> Option<(ObjectId, Object)> {
    let (id, s, ficha) = do_documento(doc)?;
    let faltas = conferir(depois);
    let nova = verdadeira(&ficha, &faltas, true)?;
    // Do PDF/A-1 não se sabe: ele não aceita transparência, e o grifo tem.
    let do_primeiro = dita(&ficha).is_some_and(|d| d.0 == "1");
    let ja_faltava = conferir(antes);
    (do_primeiro || faltas.is_empty() || faltas.iter().any(|f| !ja_faltava.contains(f))).then(|| (id, do_stream(nova, &s.dict)))
}
