//! O texto reconhecido numa página que é imagem: entra invisível, por trás dela, cada palavra no lugar em que se lê. A
//! imagem e o resto da página não mudam. Quem reconhece é a interface (src/reconhecer).

use crate::conferir::mesmo_desenho;
use crate::falha::{Falha, Motivo};
use crate::inteiro::{apertar, Inteiro};
use crate::pdfium::motor;
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream, StringFormat};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;

/// Uma linha, em pontos do PDF, na página sem giro.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LinhaLida {
    /// Onde a linha começa: o ponto em que a primeira letra se apoia.
    pub x: f64,
    pub y: f64,
    /// Para onde o texto corre, em graus, no sentido contrário ao do relógio.
    pub angulo: f64,
    /// O tamanho da letra.
    pub tamanho: f64,
    /// Cada palavra, a que distância do começo da linha ela está e quanto mede.
    pub palavras: Vec<(String, f64, f64)>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PaginaLida {
    /// A partir de 1.
    pub pagina: u32,
    pub linhas: Vec<LinhaLida>,
}

/// Um PDF novo com o texto. A senha e as proibições dele continuam.
pub fn por_texto(bytes: &[u8], senha: &str, paginas: &[PaginaLida]) -> Result<Vec<u8>, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let mut inteiro = Inteiro::abrir(bytes, senha, &pdf)?;
    let mut livre = inteiro.objetos().keys().map(|id| id.0).max().unwrap_or(0);
    let mut novo = || {
        livre += 1;
        (livre, 0)
    };
    let fonte = novo();
    let mut novos: Vec<(ObjectId, Object)> = letra(fonte, [novo(), novo(), novo(), novo(), novo()]).into();
    // O mesmo objeto pode ser duas páginas.
    let mut feitas = BTreeSet::new();
    for lida in paginas {
        let indice = (lida.pagina as usize).wrapping_sub(1);
        let id = *inteiro.paginas().get(indice).ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "essa página não existe"))?;
        let Some(pagina) = inteiro.pagina(indice) else { continue };
        let (recursos, nome) = com_a_letra(&inteiro, pagina, fonte);
        let desenho = escrever(&lida.linhas, &nome);
        if desenho.is_empty() || !feitas.insert(id) {
            continue;
        }
        let texto = novo();
        let mut pagina = pagina.clone();
        pagina.set("Contents", Object::Array(std::iter::once(texto.into()).chain(conteudos(&inteiro, &pagina)).collect()));
        pagina.set("Resources", recursos);
        novos.extend([(texto, apertado(Dictionary::new(), desenho.as_bytes())), (id, Object::Dictionary(pagina))]);
    }
    inteiro.objetos_mut().extend(novos);
    let pronto = inteiro.escrever(&BTreeMap::new(), inteiro.cifra())?;
    drop(inteiro);
    mesmo_desenho(&pdf, &motor.abrir(&pronto, Some(senha))?)?;
    Ok(pronto)
}

/// Os recursos da página, que podem ser de várias, mais a letra. E o nome dela ali.
fn com_a_letra(inteiro: &Inteiro, pagina: &Dictionary, fonte: ObjectId) -> (Dictionary, String) {
    let mut recursos = inteiro.herdado(pagina, "Resources").and_then(|o| o.as_dict().ok()).cloned().unwrap_or_default();
    let mut letras = inteiro.dicionario(&recursos, "Font").cloned().unwrap_or_default();
    let nome = (0..).map(|n| format!("Lido{n}")).find(|n| !letras.has(n.as_bytes())).expect("há sempre um nome livre");
    letras.set(nome.as_str(), fonte);
    recursos.set("Font", letras);
    (recursos, nome)
}

/// O que a página já desenhava, na ordem.
fn conteudos(inteiro: &Inteiro, pagina: &Dictionary) -> Vec<Object> {
    match (pagina.get(b"Contents"), inteiro.campo(pagina, "Contents")) {
        (_, Some(Object::Array(v))) => v.clone(),
        (Ok(o @ Object::Reference(_)), Some(_)) => vec![o.clone()],
        _ => Vec::new(),
    }
}

/// Todas as letras têm a mesma largura, meio tamanho, e cada palavra se estica até a medida que tem na imagem.
pub const LARGURA: f64 = 0.5;

/// A que altura do risco fica o meio de uma palavra, em pedaços do tamanho da letra.
const MEIO: f64 = 0.25;

/// Vazio quando não há o que escrever.
///
/// Numa página torta, cada palavra vai deitada, na altura em que está, como numa escada: numa linha inclinada, o Poppler
/// parte as palavras ao meio.
pub fn escrever(linhas: &[LinhaLida], letra: &str) -> String {
    let mut s = String::new();
    for l in linhas {
        let certa = [l.x, l.y, l.angulo, l.tamanho].iter().all(|n| n.is_finite()) && l.tamanho > 0.0;
        let palavras: Vec<_> = l.palavras.iter().map(|(t, de, mede)| (codigos(t), *de, *mede)).filter(|(t, de, mede)| !t.is_empty() && de.is_finite() && *mede > 0.0).collect();
        if !certa || palavras.is_empty() {
            continue;
        }
        let (sen, cos) = l.angulo.to_radians().sin_cos();
        let reto = (l.angulo / 90.0).round() * 90.0;
        // O quarto de volta mais perto, sem o resto que a conta do seno deixa.
        let (rs, rc) = (reto.to_radians().sin().round(), reto.to_radians().cos().round());
        let em = |x: f64, y: f64| format!("{} {} {} {} {} {} Tm ", rc + 0.0, rs + 0.0, 0.0 - rs, rc + 0.0, curto(x), curto(y));
        let estica = |mede: f64, letras: usize| curto(100.0 * mede / (LARGURA * l.tamanho * letras as f64));
        let _ = writeln!(s, "/{letra} {} Tf", curto(l.tamanho));
        if reto != l.angulo {
            // Na página torta, o fim de uma linha fica na altura do começo da outra, e o PDFium (o motor do Chrome e do
            // Edge) mistura as duas. Um espaço solto, longe das duas, as separa.
            let _ = writeln!(s, "{}1 Tz<0020>Tj", em(l.x + 1.5 * l.tamanho * sen, l.y - 1.5 * l.tamanho * cos));
        }
        for (i, (texto, de, mede)) in palavras.iter().enumerate() {
            let (meio, sobe) = (de + mede / 2.0, MEIO * l.tamanho);
            let (x, y) = (l.x + meio * cos - sobe * sen, l.y + meio * sen + sobe * cos);
            let _ = write!(s, "{}{} Tz<{texto}>Tj", em(x - mede / 2.0 * rc + sobe * rs, y - mede / 2.0 * rs - sobe * rc), estica(*mede, texto.len() / 4));
            // O espaço vai até a palavra seguinte: quem copia não a cola nesta, e quem seleciona não vê um buraco. No texto
            // em pé, o PDFium não vê onde a linha acaba, e o espaço vai no fim também.
            let vao = match palavras.get(i + 1) {
                Some((_, proxima, _)) => Some((proxima - de - mede).max(0.01)),
                None => (reto != 0.0).then_some(LARGURA * l.tamanho),
            };
            if let Some(vao) = vao {
                let _ = write!(s, " {} Tz<0020>Tj", estica(vao, 1));
            }
            s.push('\n');
        }
    }
    if s.is_empty() { s } else { format!("q BT 3 Tr\n{s}ET Q\n") }
}

/// Cada letra pelo número dela no Unicode. As raras, que não cabem em dois bytes, ficam de fora.
fn codigos(texto: &str) -> String {
    texto.trim().chars().filter(|c| !c.is_control() && *c as u32 <= 0xffff).fold(String::new(), |mut s, c| {
        let _ = write!(s, "{:04X}", c as u32);
        s
    })
}

fn curto(n: f64) -> String {
    let n = format!("{n:.2}");
    let n = n.trim_end_matches('0').trim_end_matches('.');
    if n == "-0" { "0".into() } else { n.into() }
}

fn apertado(mut d: Dictionary, conteudo: &[u8]) -> Object {
    d.set("Filter", "FlateDecode");
    Object::Stream(Stream::new(d, apertar(conteudo)))
}

const NOME: &str = "LetraInvisivel";

/// Uma letra só, vazia, para qualquer texto: menos de 2 KB em cada PDF, escreva-se o que se escrever.
pub fn letra(fonte: ObjectId, [medida, descricao, arquivo, desenhos, para_copiar]: [ObjectId; 5]) -> [(ObjectId, Object); 6] {
    const ARQUIVO: &[u8] = include_bytes!("../letra/invisivel.ttf");
    let texto = |t: &str| Object::String(t.into(), StringFormat::Literal);
    let sistema = dictionary! { "Registry" => texto("Adobe"), "Ordering" => texto("Identity"), "Supplement" => 0 };
    // Todo número de letra leva ao mesmo desenho, o primeiro depois do "não tem".
    let o_mesmo = [0u8, 1].repeat(1 << 16);
    // E cada um é a letra que ele tem no Unicode. Em faixas de 256, e até cem de cada vez: de uma faixa maior, o PDFium (o
    // motor do Chrome e do Edge) só lê o começo, e o "€" e as aspas curvas não se copiavam nem se achavam.
    let faixas = (0..=255u8).collect::<Vec<_>>().chunks(100).fold(String::new(), |mut s, v| {
        let _ = writeln!(s, "{} beginbfrange", v.len());
        for a in v {
            let _ = writeln!(s, "<{a:02X}00> <{a:02X}FF> <{a:02X}00>");
        }
        s + "endbfrange\n"
    });
    let mapa = format!(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n\
         /CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n\
         {faixas}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"
    );
    [
        (fonte, Object::Dictionary(dictionary! {
            "Type" => "Font", "Subtype" => "Type0", "BaseFont" => NOME, "Encoding" => "Identity-H",
            "DescendantFonts" => vec![Object::Reference(medida)], "ToUnicode" => para_copiar,
        })),
        (medida, Object::Dictionary(dictionary! {
            "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => NOME, "CIDSystemInfo" => sistema,
            "FontDescriptor" => descricao, "CIDToGIDMap" => desenhos, "DW" => (LARGURA * 1000.0) as i64,
        })),
        (descricao, Object::Dictionary(dictionary! {
            "Type" => "FontDescriptor", "FontName" => NOME, "Flags" => 5, "FontBBox" => vec![0.into(), Object::Integer(-220), 500.into(), 900.into()],
            "ItalicAngle" => 0, "Ascent" => 900, "Descent" => -220, "CapHeight" => 700, "StemV" => 80, "FontFile2" => arquivo,
        })),
        (arquivo, apertado(dictionary! { "Length1" => ARQUIVO.len() as i64 }, ARQUIVO)),
        (desenhos, apertado(Dictionary::new(), &o_mesmo)),
        (para_copiar, apertado(Dictionary::new(), mapa.as_bytes())),
    ]
}

#[cfg(test)]
mod testes;
