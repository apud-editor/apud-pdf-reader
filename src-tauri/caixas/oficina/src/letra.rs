//! A letra do que a pessoa escreve na página: a Archivo, que vai dentro do PDF, porque nenhum leitor a tem. São uns
//! 35 KB, uma vez só em cada arquivo. Feita por scripts/letra-do-texto.py; a tela usa o mesmo arquivo e as mesmas medidas.

use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream, StringFormat};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::fmt::Write;
use std::sync::OnceLock;

const ARQUIVO: &[u8] = include_bytes!("../letra/archivo.ttf");
/// As seis letras do começo dizem que ela não está inteira: ficou só o que se desenha.
const NOME: &str = "APUDRD+Archivo-Regular";

#[derive(Deserialize)]
struct Medidas {
    alto: i64,
    pe: i64,
    maiuscula: i64,
    caixa: [i64; 4],
    /// O número de cada letra dentro do arquivo e a largura dela, em milésimos do tamanho.
    letras: HashMap<char, (u16, u16)>,
}

fn medidas() -> &'static Medidas {
    static MEDIDAS: OnceLock<Medidas> = OnceLock::new();
    MEDIDAS.get_or_init(|| serde_json::from_str(include_str!("../letra/medidas.json")).expect("as medidas vêm com o programa"))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Letra {
    pub qual: char,
    pub numero: u16,
    pub largura: u16,
}

/// Uma lista de letras para cada linha que a pessoa escreveu. `None` se há letra que a Archivo não tem (grego, emoji…).
pub fn ler(texto: &str) -> Option<Vec<Vec<Letra>>> {
    let uma = |c: char| {
        let qual = if c == '\t' { ' ' } else { c };
        medidas().letras.get(&qual).map(|&(numero, largura)| Letra { qual, numero, largura })
    };
    texto.split('\n').map(|l| l.chars().map(uma).collect()).collect()
}

/// O número de uma letra dentro do arquivo, e a largura dela.
pub fn numero(c: char) -> Option<(u16, u16)> {
    medidas().letras.get(&c).copied()
}

pub fn largura(letras: &[Letra], tamanho: f64) -> f64 {
    letras.iter().map(|l| l.largura as f64).sum::<f64>() * tamanho / 1000.0
}

/// Como o PDF escreve estas letras.
pub fn escrita(letras: &[Letra]) -> String {
    letras.iter().fold(String::new(), |mut s, l| {
        let _ = write!(s, "{:04X}", l.numero);
        s
    })
}

/// As cinco peças da letra num PDF, a principal primeiro.
pub fn pecas(numeros: [ObjectId; 5]) -> [(ObjectId, Object); 5] {
    let m = medidas();
    let [fonte, medida, descricao, arquivo, para_copiar] = numeros;
    // A mesma letra pode servir a mais de um código (os espaços): vale o primeiro.
    let mut por_numero: BTreeMap<u16, (char, u16)> = BTreeMap::new();
    for (&c, &(numero, largura)) in &m.letras {
        let e = por_numero.entry(numero).or_insert((c, largura));
        *e = (*e).min((c, largura));
    }
    // O número da primeira letra de cada fila, e as larguras da fila.
    let mut larguras: Vec<Object> = Vec::new();
    let mut esperado = None;
    for (&n, &(_, l)) in &por_numero {
        match larguras.last_mut() {
            Some(Object::Array(fila)) if esperado == Some(n) => fila.push((l as i64).into()),
            _ => larguras.extend([Object::Integer(n.into()), Object::Array(vec![(l as i64).into()])]),
        }
        esperado = n.checked_add(1);
    }
    [
        (fonte, Object::Dictionary(dictionary! {
            "Type" => "Font", "Subtype" => "Type0", "BaseFont" => NOME, "Encoding" => "Identity-H",
            "DescendantFonts" => vec![Object::Reference(medida)], "ToUnicode" => para_copiar,
        })),
        (medida, Object::Dictionary(dictionary! {
            "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => NOME, "CIDSystemInfo" => do_sistema(),
            "FontDescriptor" => descricao, "CIDToGIDMap" => "Identity", "DW" => 1000, "W" => larguras,
        })),
        (descricao, Object::Dictionary(dizer_como_e(NOME, arquivo))),
        (arquivo, no_arquivo()),
        (para_copiar, apertada(Dictionary::new(), mapa(&por_numero).into_bytes())),
    ]
}

pub fn do_sistema() -> Dictionary {
    dictionary! {
        "Registry" => Object::String(b"Adobe".to_vec(), StringFormat::Literal),
        "Ordering" => Object::String(b"Identity".to_vec(), StringFormat::Literal),
        "Supplement" => 0,
    }
}

pub fn dizer_como_e(nome: &str, arquivo: ObjectId) -> Dictionary {
    let m = medidas();
    dictionary! {
        "Type" => "FontDescriptor", "FontName" => nome, "Flags" => 4, "FontBBox" => m.caixa.map(Object::Integer).to_vec(),
        "ItalicAngle" => 0, "Ascent" => m.alto, "Descent" => m.pe, "CapHeight" => m.maiuscula, "StemV" => 80, "FontFile2" => arquivo,
    }
}

pub fn no_arquivo() -> Object {
    apertada(dictionary! { "Length1" => ARQUIVO.len() as i64 }, ARQUIVO.to_vec())
}

fn apertada(d: Dictionary, conteudo: Vec<u8>) -> Object {
    let mut s = Stream::new(d, conteudo);
    // Se não apertar, vai solta: o PDF vale do mesmo jeito.
    let _ = s.compress();
    Object::Stream(s)
}

/// Que letra é cada número, para quem copia o texto em outro leitor.
fn mapa(por_numero: &BTreeMap<u16, (char, u16)>) -> String {
    let mut s = String::from(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n\
         /CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n",
    );
    let itens: Vec<_> = por_numero.iter().collect();
    // O formato só aceita cem de cada vez.
    for parte in itens.chunks(100) {
        let _ = writeln!(s, "{} beginbfchar", parte.len());
        for (numero, (c, _)) in parte {
            let mut dois = [0; 2];
            let codigo = c.encode_utf16(&mut dois).iter().fold(String::new(), |s, u| format!("{s}{u:04X}"));
            let _ = writeln!(s, "<{numero:04X}> <{codigo}>");
        }
        s.push_str("endbfchar\n");
    }
    s.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    s
}

/// A letra que já está num PDF, se é esta mesma. Só o nome não basta: outro programa pode ter guardado outra coisa com ele.
pub fn no_pdf<'o>(objetos: impl Iterator<Item = (&'o ObjectId, &'o Object)>, objeto: impl Fn(ObjectId) -> Option<&'o Object>) -> Option<ObjectId> {
    let campo = |d: &'o Dictionary, chave: &str| d.get(chave.as_bytes()).ok()?.as_reference().ok();
    let dicionario = |id: ObjectId| objeto(id)?.as_dict().ok();
    objetos.filter_map(|(id, o)| Some((*id, o.as_dict().ok()?))).find_map(|(fonte, d)| {
        let com_o_nome = matches!(d.get(b"BaseFont"), Ok(Object::Name(n)) if n == NOME.as_bytes()) && d.has(b"DescendantFonts");
        if !com_o_nome {
            return None;
        }
        let medida = d.get(b"DescendantFonts").ok()?.as_array().ok()?.first()?.as_reference().ok()?;
        let descricao = campo(dicionario(medida)?, "FontDescriptor")?;
        let arquivo = campo(dicionario(descricao)?, "FontFile2")?;
        let numeros = [fonte, medida, descricao, arquivo, campo(d, "ToUnicode")?];
        pecas(numeros).iter().all(|(id, certa)| objeto(*id).is_some_and(|o| iguais(o, certa))).then_some(fonte)
    })
}

fn iguais(a: &Object, certa: &Object) -> bool {
    match (a, certa) {
        // Outro programa pode ter tirado do arquivo as letras que ninguém usava. O mapa, que só serve para copiar, basta
        // existir: dele o `Documento` não guarda o conteúdo.
        (Object::Stream(a), Object::Stream(certa)) => {
            !parece_o_arquivo(certa) || a.decompressed_content_with_limit(ARQUIVO.len()).is_ok_and(|c| c == ARQUIVO)
        }
        _ => a == certa,
    }
}

/// Pelo tamanho, este pode ser o arquivo da nossa letra, e vale a pena guardar o que ele tem.
pub fn parece_o_arquivo(s: &Stream) -> bool {
    matches!(s.dict.get(b"Length1"), Ok(Object::Integer(n)) if *n == ARQUIVO.len() as i64)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn tem_as_letras_do_portugues_e_nao_inventa_as_outras() {
        assert!(ler("Ação, coração e pão: “aspas” — € 5 → 3 m² ≥ 2\u{2009}m\tfim").is_some());
        assert!(ler("áàâãäéêíóôõöúüçñ ÁÀÂÃÉÊÍÓÔÕÚÜÇÑ ªº°§½ŠšŽžŁł").is_some());
        assert!(ler("planta 🌱").is_none());
        assert!(ler("αβγ").is_none());
    }

    #[test]
    fn a_mesma_letra_se_reconhece_e_outra_com_o_mesmo_nome_nao() {
        let numeros = [1, 2, 3, 4, 5].map(|n| (n, 0));
        let mut la: BTreeMap<ObjectId, Object> = pecas(numeros).into();
        assert_eq!(no_pdf(la.iter(), |id| la.get(&id)), Some((1, 0)));
        la.insert((4, 0), Object::Stream(Stream::new(Dictionary::new(), b"outra coisa".to_vec())));
        assert_eq!(no_pdf(la.iter(), |id| la.get(&id)), None);
        la.remove(&(4, 0));
        assert_eq!(no_pdf(la.iter(), |id| la.get(&id)), None);
    }
}
