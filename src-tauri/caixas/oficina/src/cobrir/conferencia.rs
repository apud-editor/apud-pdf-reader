//! A última conferência, com a cópia pronta e aberta de novo: o que se cobriu não está em lugar nenhum, a tarja está no
//! lugar, e o resto da página é o que era.

use super::dado::{dobrado, sem_porcento, Dado};
use super::desenho::{comandos_de_tabela, Valor};
use super::figuras::{e_figura, CINZA_DA_TARJA};
use super::foto::lado;
use super::geometria::{tamanho, Caixa, Matriz, Ponto, Tarja};
use super::letra::sinal_de_sempre;
use super::limpo::{aberto, nome, texto};
use crate::conferir::{diferenca_fora_de, LADO};
use crate::diminuir::em_paralelo;
use crate::falha::Falha;
use crate::inteiro::Inteiro;
use crate::pdfium::Pdf;
use lopdf::{Object, ObjectId};
use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

/// Quanto a cor de um pedaço da página pode mudar, de 0 a 255, sem ser outra coisa: uma foto escrita de novo.
const PARECIDO: f64 = 4.0;
/// O maior lado de cada desenho em que se compara a página. O PDFium põe cada letra num ponto inteiro do desenho, e a que
/// andou um fio pode pular para o do lado. Noutro tamanho quem pula é outra; o que mudou de verdade aparece em todos.
const LADOS: [f64; 5] = [LADO, LADO * 1.05, LADO * 1.1, LADO * 1.15, LADO * 1.2];
/// Quanto uma letra pode estar longe de onde se mandou, em pontos.
const LONGE: f64 = 0.6;

pub struct Esperada {
    /// `None` numa letra que o PDF não diz qual é: cada leitor a lê de um jeito, e só o lugar dela se confere.
    pub letras: Vec<(Option<char>, Ponto)>,
    pub tarjas: Vec<Tarja>,
    pub imagem: bool,
}

/// O que há de errado com a página, se houver. `lugar`: do que se vê na tela à página.
pub fn pagina(antes: &Pdf, depois: &Pdf, indice: usize, lugar: Matriz, esperada: &Esperada, fora: &[Caixa]) -> Result<Option<&'static str>, Falha> {
    if antes.pagina(indice).is_none() {
        return Ok(None);
    }
    let Some(lidas) = depois.pagina(indice).map(|p| p.letras_lidas().unwrap_or_default()) else { return Ok(Some("a página não abre na cópia")) };
    let lidas: Vec<(char, Ponto)> = lidas.iter().filter(|l| !l.suposta && !l.sinal.is_whitespace()).map(|l| (l.sinal, l.origem)).collect();
    // O PDFium não lê todos os espaços, e escolhe quais pela distância entre as palavras.
    let quer: Vec<(Option<char>, Ponto)> = esperada.letras.iter().filter(|l| !l.0.is_some_and(char::is_whitespace)).copied().collect();
    if let Some(estranho) = letras(&quer, &lidas) {
        return Ok(Some(estranho));
    }
    let Some(volta) = lugar.inversa() else { return Ok(Some("a página não tem tamanho")) };
    // Da página ao ponto do desenho, contado do alto.
    let na_imagem = |(l, a): (i32, i32)| volta.depois(Matriz([f64::from(l), 0.0, 0.0, -f64::from(a), 0.0, f64::from(a)]));
    let tarja_ruim = Cell::new(false);
    let vez = Cell::new(0);
    let mudou = |lado: f64| {
        vez.set(0);
        let d = diferenca_fora_de(antes, depois, indice, lado, |desenho, medidas| {
            let m = na_imagem(medidas);
            // O segundo desenho é o da cópia.
            vez.set(vez.get() + 1);
            if vez.get() == 2 && !esperada.tarjas.iter().all(|t| esta_escura(desenho, medidas, m, t)) {
                tarja_ruim.set(true);
            }
            // Na foto a tarja passa um pouco do lugar dela.
            for c in esperada.tarjas.iter().map(|t| t.caixa().folgada(if esperada.imagem { 1.0 } else { 0.0 })).chain(fora.iter().copied()) {
                tapar(desenho, medidas, m, c);
            }
        })?;
        Ok::<_, Falha>(d.is_some_and(|d| d.pedaco > PARECIDO))
    };
    // Uma página que virou imagem se compara no tamanho dela: encolhida, as linhas finas sairiam mais claras.
    let do_tamanho_dela = [lado(antes, indice)];
    for lado in if esperada.imagem { &do_tamanho_dela[..] } else { &LADOS[..] } {
        let mudou = mudou(*lado)?;
        if tarja_ruim.get() {
            return Ok(Some("a tarja não está no lugar"));
        }
        if !mudou {
            return Ok(None);
        }
    }
    Ok(Some("o resto da página mudou"))
}

/// As letras que se leem na cópia são as que se esperava, e cada uma está no seu lugar.
fn letras(quer: &[(Option<char>, Ponto)], lidas: &[(char, Ponto)]) -> Option<&'static str> {
    let perto = |a: &(Option<char>, Ponto), b: &(char, Ponto)| a.0.is_none_or(|c| c == b.0) && tamanho([a.1[0] - b.1[0], a.1[1] - b.1[1]]) < LONGE;
    if quer.len() == lidas.len() && quer.iter().zip(lidas).all(|(a, b)| perto(a, b)) {
        return None;
    }
    // A ordem pode mudar: o PDFium lê pela posição, e algumas andaram.
    let mut faltam: HashMap<Option<char>, Vec<Ponto>> = HashMap::new();
    for (c, p) in quer {
        faltam.entry(*c).or_default().push(*p);
    }
    for (c, p) in lidas {
        let achada = [Some(*c), None].iter().find_map(|c| {
            let v = faltam.get_mut(c)?;
            let i = v.iter().position(|q| tamanho([p[0] - q[0], p[1] - q[1]]) < LONGE)?;
            Some(v.swap_remove(i))
        });
        // A mesma letra escrita duas vezes no mesmo lugar conta como uma.
        if achada.is_none() && !quer.iter().any(|q| perto(q, &(*c, *p))) {
            return Some("apareceu uma letra que não devia estar lá");
        }
    }
    // A que não se sabe qual é pode ser lida como um espaço; se ela sumisse, o desenho da página o diria.
    faltam.remove(&None);
    let sobraram = faltam.values().flatten().filter(|p| !lidas.iter().any(|(_, q)| tamanho([p[0] - q[0], p[1] - q[1]]) < LONGE)).count();
    (sobraram > 0).then_some("sumiu uma letra que não estava coberta")
}

fn cada_ponto((l, a): (i32, i32), c: Caixa, mut fazer: impl FnMut(usize, usize)) {
    let ate = |n: f64, fim: i32| (n.max(0.0) as usize).min(fim as usize);
    for y in ate(c.y1.floor(), a)..ate(c.y2.ceil(), a) {
        for x in ate(c.x1.floor(), l)..ate(c.x2.ceil(), l) {
            fazer(x, y);
        }
    }
}

fn tapar(desenho: &mut [u8], medidas: (i32, i32), m: Matriz, c: Caixa) {
    let c = Caixa::de(c.cantos().map(|p| m.ponto(p))).expect("tem quatro cantos").folgada(1.0);
    cada_ponto(medidas, c, |x, y| desenho[(y * medidas.0 as usize + x) * 4..][..4].fill(255));
}

fn esta_escura(desenho: &[u8], medidas: (i32, i32), m: Matriz, t: &Tarja) -> bool {
    let t = Tarja { m: t.m.depois(m) };
    let miolo = t.folgada(-1.0);
    let mut escura = true;
    if miolo.m.boa() && tamanho(t.m.vetor([1.0, 0.0])) > 3.0 && tamanho(t.m.vetor([0.0, 1.0])) > 3.0 {
        cada_ponto(medidas, miolo.caixa(), |x, y| {
            let p = &desenho[(y * medidas.0 as usize + x) * 4..][..3];
            escura &= !miolo.tem([x as f64 + 0.5, y as f64 + 0.5]) || p.iter().all(|c| c.abs_diff(CINZA_DA_TARJA) <= 12);
        });
    }
    escura
}

/// O que o próprio PDF chama assim, e que não conta nada de ninguém.
const DE_SEMPRE: &str = "A AESV2 AESV3 AIS ASCII85Decode ASCIIHexDecode AbsoluteColorimetric Alpha All Alternate AntiAlias Ascent AvgWidth BBox BG BG2 BM BS \
    Background BaseEncoding BaseFont BitsPerComponent BitsPerCoordinate BitsPerFlag BitsPerSample Black BlackIs1 BlackPoint Border Bounds C C0 C1 CA \
    CCITTFaxDecode CF CFM CIDFontType0 CIDFontType0C CIDFontType2 CIDSystemInfo CIDToGIDMap CIDInit CMYK CMap CMapName CMapType CNS1 CS CalCMYK CalGray CalRGB \
    CapHeight Catalog CharProcs Color ColorBurn ColorDodge ColorSpace ColorTransform Colorants Colors Columns Compatible Contents Coords Count CropBox CryptFilter \
    Cyan D DCTDecode DP DV DW DW2 DamagedRowsBeforeError Darken Decode DecodeParms Default DefaultCMYK DefaultGray DefaultRGB DescendantFonts Descent Dest \
    DeviceCMYK DeviceGray DeviceN DeviceRGB Difference Differences Domain EarlyChange Encode EncodedByteAlign Encoding EndOfBlock EndOfLine Exclusion ExtGState \
    Extend F FL Filter First FirstChar Fit FitB FitBH FitBV FitH FitR FitV Flags FlateDecode Font FontBBox FontDescriptor FontFile FontFile2 FontFile3 \
    FontMatrix FontName FontStretch FontWeight Form Function FunctionType Functions G Gamma GoTo Group H HT HardLight Height Hue I ICCBased Identity Identity-H \
    Identity-V Image ImageMask Index Indexed Info Intent Interpolate ItalicAngle JBIG2Decode JBIG2Globals JPXDecode K Kids LC LJ LW LZWDecode Lab Last LastChar \
    Leading Length Length1 Length2 Length3 Lighten Limits Link Luminosity ML MMType1 MacExpertEncoding MacRomanEncoding Magenta Mask Matrix Matte MaxWidth \
    MediaBox MissingWidth Multiply N Names Next None Normal Nums O OE OP OPM Off On OpenType Order Ordering Outlines Overlay P Page PageLabels Pages PaintType \
    Parent Pattern PatternType Perceptual Predictor Prev ProcSet Process QuadPoints R RGB RI RL Range Rect Registry RelativeColorimetric Resources Root Rotate \
    Rows RunLengthDecode S SA SM SMask SMaskInData Saturation Screen Separation Shading ShadingType Size SoftLight Spot St StandardEncoding StdCF StemH StemV StmF StrF \
    Subtype Supplement Symbol ZapfDingbats TK TR TR2 TilingType Title ToUnicode TrueType Type Type0 Type1 Type1C Type3 U UCR UCR2 UE UCS URI UserUnit V V2 \
    VerticesPerRow W W2 WMode WhitePoint Width Widths WinAnsiEncoding X XHeight XObject XStep XYZ YStep Yellow Adobe Adobe-Identity-UCS";

/// Letras que não vêm dentro do PDF: o nome é o que diz ao leitor qual usar.
const LETRAS_DE_SEMPRE: [&str; 11] = ["Arial", "ArialMT", "ArialNarrow", "Helvetica", "Times", "TimesNewRoman", "TimesNewRomanPS", "TimesNewRomanPSMT", "Courier", "CourierNew", "CourierNewPSMT"];

/// O nome é do PDF, de uma letra de sempre ou um que este programa deu.
fn nome_de_sempre(n: &[u8]) -> bool {
    static TODOS: OnceLock<HashSet<&str>> = OnceLock::new();
    let Ok(n) = std::str::from_utf8(n) else { return false };
    let letra = n.split([',', '-']).next().unwrap_or(n);
    let dado_aqui = |n: &str| {
        let numero = n.trim_start_matches(|c: char| c.is_ascii_alphabetic());
        n.len() - numero.len() <= 1 && !numero.is_empty() && numero.len() <= 6 && numero.bytes().all(|b| b.is_ascii_digit())
    };
    TODOS.get_or_init(|| DE_SEMPRE.split_whitespace().collect()).contains(n) || LETRAS_DE_SEMPRE.contains(&letra) || sinal_de_sempre(n) || dado_aqui(n)
}

/// O dado escrito num texto do arquivo: em qualquer codificação, com ou sem pontuação, com as letras juntas ou não.
pub struct Procura<'d> {
    dados: Vec<&'d Dado>,
}

impl<'d> Procura<'d> {
    pub fn nova(dados: impl IntoIterator<Item = &'d Dado>) -> Self {
        Self { dados: dados.into_iter().collect() }
    }

    /// Num texto ou num nome, onde nada aparece por acaso.
    pub fn no_texto(&self, b: &[u8]) -> bool {
        !self.dados.is_empty() && leituras(b).iter().any(|t| {
            let junto = dobrado(t);
            self.dados.iter().any(|d| if d.comum() { d.esta_em(t) } else { junto.contains(&d.dobrado) })
        })
    }

    /// No meio de bytes de outra coisa (o arquivo de uma letra), em que um dado curto apareceria sozinho.
    pub fn nos_bytes(&self, b: &[u8]) -> bool {
        let raros: Vec<&Dado> = self.dados.iter().filter(|d| !d.comum()).copied().collect();
        !raros.is_empty() && leituras(b).iter().map(|t| dobrado(t)).any(|t| raros.iter().any(|d| t.contains(&d.dobrado)))
    }

    /// Escrito por extenso, byte por byte. É o que se pode procurar nos pontos de uma foto.
    pub fn por_extenso(&self, b: &[u8]) -> bool {
        self.dados.iter().filter(|d| d.texto.len() >= 6).any(|d| {
            let largo = |f: fn(u16) -> [u8; 2]| d.texto.encode_utf16().flat_map(f).collect::<Vec<u8>>();
            let latino: Vec<u8> = d.texto.chars().map(|c| u8::try_from(u32::from(c)).unwrap_or(b'?')).collect();
            [d.texto.as_bytes().to_vec(), latino, largo(u16::to_be_bytes), largo(u16::to_le_bytes)].iter().any(|f| achar(b, f))
        })
    }

    fn no_nome(&self, n: &[u8]) -> bool {
        !nome_de_sempre(n) && self.no_texto(n)
    }

    /// Num desenho ou numa tabela de letras: os textos e os nomes, e não os números, que juntos dariam qualquer coisa.
    fn no_desenho(&self, b: &[u8]) -> bool {
        let (mut textos, mut nomes) = (Vec::new(), Vec::new());
        for c in comandos_de_tabela(b) {
            let Ok(c) = c else { return self.nos_bytes(b) };
            c.valores.iter().for_each(|v| do_valor(v, &mut textos, &mut nomes));
        }
        self.no_texto(&textos) || nomes.iter().any(|n| self.no_nome(n))
    }

    /// Algum pedaço deste objeto tem um dado.
    pub fn no_objeto(&self, pdf: &Inteiro, o: &Object) -> bool {
        let (mut textos, mut nomes) = (Vec::new(), Vec::new());
        soltos(o, &mut textos, &mut nomes);
        if textos.iter().any(|b| self.no_texto(b)) || nomes.iter().any(|b| self.no_nome(b)) {
            return true;
        }
        let Object::Stream(s) = o else { return false };
        if e_figura(pdf, &s.dict) {
            return self.por_extenso(&s.content);
        }
        let Some(b) = aberto(pdf, s) else { return true };
        // Letras, perfis de cor e funções são bytes; o resto se escreve com comandos.
        if ["Length1", "N", "FunctionType"].iter().any(|c| s.dict.has(c.as_bytes())) || matches!(nome(pdf, &s.dict, "Subtype"), b"Type1C" | b"CIDFontType0C" | b"OpenType") {
            self.nos_bytes(&b)
        } else {
            self.no_desenho(&b) || self.por_extenso(&b)
        }
    }
}

fn do_valor(v: &Valor, textos: &mut Vec<u8>, nomes: &mut Vec<Vec<u8>>) {
    match v {
        Valor::Texto(t) => textos.extend_from_slice(t),
        Valor::Nome(n) => nomes.push(n.clone()),
        Valor::Lista(v) => v.iter().for_each(|v| do_valor(v, textos, nomes)),
        Valor::Dicionario(d) => d.iter().for_each(|(n, v)| {
            nomes.push(n.clone());
            do_valor(v, textos, nomes);
        }),
        _ => {}
    }
}

fn soltos<'a>(o: &'a Object, textos: &mut Vec<&'a [u8]>, nomes: &mut Vec<&'a [u8]>) {
    let d = match o {
        Object::String(b, _) => return textos.push(b),
        Object::Name(b) => return nomes.push(b),
        Object::Array(v) => return v.iter().for_each(|o| soltos(o, textos, nomes)),
        Object::Dictionary(d) => d,
        Object::Stream(s) => &s.dict,
        _ => return,
    };
    for (chave, o) in d.iter() {
        nomes.push(chave);
        soltos(o, textos, nomes);
    }
}

fn leituras(b: &[u8]) -> Vec<String> {
    let mut v = vec![String::from_utf8_lossy(b).into_owned(), b.iter().map(|b| *b as char).collect(), texto(b)];
    for de in 0..2.min(b.len()) {
        for ler in [u16::from_be_bytes, u16::from_le_bytes] {
            v.push(String::from_utf16_lossy(&b[de..].chunks_exact(2).map(|p| ler([p[0], p[1]])).collect::<Vec<_>>()));
        }
    }
    if b.contains(&b'%') {
        v.push(String::from_utf8_lossy(&sem_porcento(b)).into_owned());
    }
    v
}

/// Procura cada dado em tudo o que o arquivo tem, aberto, e devolve os objetos em que o achou.
///
/// `a_vista`: o texto que continua à mostra. Um dado que se cobriu num lugar e se deixou em outro está nele, e então
/// também no desenho daquela página.
pub fn procurar(copia: &Inteiro, dados: &[Dado], a_vista: &[&str]) -> Vec<ObjectId> {
    let a_vista: Vec<String> = a_vista.iter().map(|t| dobrado(t)).collect();
    let sumidos = Procura::nova(dados.iter().filter(|d| !a_vista.iter().any(|t| t.contains(&d.dobrado))));
    if sumidos.dados.is_empty() {
        return Vec::new();
    }
    let todos: Vec<(&ObjectId, &Object)> = copia.objetos().iter().collect();
    em_paralelo(&todos, |(id, o)| sumidos.no_objeto(copia, o).then_some(**id)).into_iter().flatten().collect()
}

/// Fora de qualquer objeto também se pode esconder alguma coisa.
pub fn solto_no_arquivo(bytes: &[u8], dados: &[Dado], a_vista: &[&str]) -> bool {
    let a_vista: Vec<String> = a_vista.iter().map(|t| dobrado(t)).collect();
    Procura::nova(dados.iter().filter(|d| !a_vista.iter().any(|t| t.contains(&d.dobrado)))).por_extenso(bytes)
}

fn achar(b: &[u8], o_que: &[u8]) -> bool {
    let mut resto = b;
    while let Some(p) = resto.iter().position(|c| *c == o_que[0]) {
        if resto[p..].starts_with(o_que) {
            return true;
        }
        resto = &resto[p + 1..];
    }
    false
}

/// Os nomes que contariam um dado ganham outro, o mesmo em todo o arquivo.
pub fn trocar_nomes(pdf: &mut Inteiro, dados: &[Dado]) {
    fn trocar(o: &mut Object, novo: &mut impl FnMut(&[u8]) -> Option<Vec<u8>>) {
        let d = match o {
            Object::Name(n) => {
                if let Some(outro) = novo(n) {
                    *n = outro;
                }
                return;
            }
            Object::Array(v) => return v.iter_mut().for_each(|o| trocar(o, novo)),
            Object::Dictionary(d) => d,
            Object::Stream(s) => &mut s.dict,
            _ => return,
        };
        let chaves: Vec<Vec<u8>> = d.iter().map(|(c, _)| c.clone()).collect();
        for c in chaves {
            if let Some(outro) = novo(&c) {
                let v = d.remove(&c).unwrap_or(Object::Null);
                d.set(outro, v);
            }
        }
        d.iter_mut().for_each(|(_, o)| trocar(o, novo));
    }
    let procura = Procura::nova(dados);
    let mut vistos: HashMap<Vec<u8>, Option<Vec<u8>>> = HashMap::new();
    let mut quantos = 0;
    let mut novo = |n: &[u8]| {
        vistos.entry(n.to_vec()).or_insert_with(|| {
            procura.no_nome(n).then(|| {
                quantos += 1;
                format!("N{quantos}").into_bytes()
            })
        }).clone()
    };
    pdf.objetos_mut().values_mut().for_each(|o| trocar(o, &mut novo));
}
