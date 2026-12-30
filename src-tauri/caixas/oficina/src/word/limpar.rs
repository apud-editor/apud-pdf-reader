//! Tira da cópia do Word o que ela buscaria fora, antes de o Word a abrir: modelo, figura ou objeto num endereço da
//! internet ou da rede, e campos que leem outro arquivo. Um Word que chega por e-mail usa isso para avisar quem o mandou.
//! Fica o que a pessoa vê, e os links em que ela clica.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Write};
use std::ops::Range;
use zip::read::ZipArchive;
use zip::write::{SimpleFileOptions, ZipWriter};

/// Um arquivo pequeno pode abrir em muito: passou disto, não se abre.
const LIMITE: u64 = 1 << 30;
const ARQUIVOS: usize = 20_000;
/// Um lugar que não existe, neste computador.
const NADA: &str = "file:///C:/apud-pdf-reader/nada";

/// Os campos que só olham para o próprio documento. Qualquer outro vira o que ele mostra. "FILENAME" fica de fora: diria
/// o nome da cópia.
const CAMPOS: [&str; 72] = [
    "=", "ADDIN", "ADDRESSBLOCK", "ADVANCE", "AUTHOR", "AUTONUM", "AUTONUMLGL", "AUTONUMOUT", "BARCODE", "BIBLIOGRAPHY", "BIDIOUTLINE", "CITATION", "COMMENTS", "COMPARE", "CREATEDATE", "DATE",
    "DISPLAYBARCODE", "DOCPROPERTY", "DOCVARIABLE", "EDITTIME", "EMBED", "EQ", "FILESIZE", "FORMCHECKBOX", "FORMDROPDOWN", "FORMTEXT", "GOTOBUTTON", "GREETINGLINE", "HYPERLINK", "IF", "INDEX",
    "INFO", "KEYWORDS", "LASTSAVEDBY", "LISTNUM", "MACROBUTTON", "MERGEFIELD", "MERGEREC", "MERGESEQ", "NEXT", "NEXTIF", "NOTEREF", "NUMCHARS", "NUMPAGES", "NUMWORDS", "PAGE", "PAGEREF", "PRINTDATE",
    "PRIVATE", "QUOTE", "REF", "REVNUM", "SAVEDATE", "SECTION", "SECTIONPAGES", "SEQ", "SET", "SHAPE", "SKIPIF", "STYLEREF", "SUBJECT", "SYMBOL", "TA", "TC", "TIME", "TITLE", "TOA", "TOC", "USERADDRESS",
    "USERINITIALS", "USERNAME", "XE",
];

/// Somem inteiros, com o que têm dentro.
const SOMEM: [&str; 15] = [
    "attachedSchema", "attachedTemplate", "control", "documentProtection", "frameset", "linkStyles", "mailMerge", "openByDefault", "saveThroughXslt", "schemaLibrary", "subDoc", "updateFields", "webVideoPr",
    "writeProtection", "xsnLocation",
];

/// O que o Word ligaria sozinho ao abrir o arquivo: suplementos, e a conferência de uma assinatura digital, que fala com
/// quem emitiu o certificado.
const LIGACOES_QUE_SOMEM: [&str; 6] = ["/webextensiontaskpanes", "/digital-signature/origin", "/ui/extensibility", "/ui/userCustomization", "/customUI", "/attachedToolbars"];

#[derive(Debug, PartialEq)]
pub struct Limpo {
    pub bytes: Vec<u8>,
    /// Faltou uma figura ou um pedaço que só existia fora do arquivo.
    pub cortou: bool,
}

/// `None`: não se entende o arquivo inteiro, ou ele traz uma página da internet dentro. O Word não o abre.
pub fn docx(bytes: &[u8]) -> Option<Limpo> {
    let mut zip = ZipArchive::new(Cursor::new(bytes)).ok()?;
    if zip.len() > ARQUIVOS {
        return None;
    }
    let mut partes = Vec::with_capacity(zip.len());
    let mut total = 0;
    for i in 0..zip.len() {
        let arquivo = zip.by_index(i).ok()?;
        let nome = arquivo.name().ok()?.into_owned();
        if arquivo.encrypted() || nome.to_ascii_lowercase().ends_with(".piece") {
            return None;
        }
        if arquivo.is_dir() {
            continue;
        }
        let mut conteudo = Vec::new();
        arquivo.take(LIMITE - total + 1).read_to_end(&mut conteudo).ok()?;
        total += conteudo.len() as u64;
        if total > LIMITE {
            return None;
        }
        // De uma foto não se precisa mais: ela passa como está.
        if em_texto(&conteudo).is_none() {
            conteudo = Vec::new();
        }
        partes.push((i, nome, conteudo));
    }

    let mut cortou = false;
    // Primeiro as ligações: delas se sabe o que cada parte aponta.
    let mut links: HashMap<String, HashSet<String>> = HashMap::new();
    let mut soltas: HashMap<String, HashSet<String>> = HashMap::new();
    for (_, nome, conteudo) in &partes {
        if let Some(dono) = dono_das_ligacoes(nome) {
            let (de_clicar, de_fora) = ligacoes(&em_texto(conteudo)??)?;
            links.insert(dono.clone(), de_clicar);
            soltas.insert(dono, de_fora);
        }
    }
    let mut mexidas: HashMap<String, HashSet<String>> = HashMap::new();
    let mut novas = Vec::with_capacity(partes.len());
    for (i, nome, conteudo) in &partes {
        let chave = nome.to_ascii_lowercase();
        if dono_das_ligacoes(nome).is_some() || chave == "[content_types].xml" {
            novas.push(None);
            continue;
        }
        let Some(texto) = em_texto(conteudo) else {
            novas.push(None);
            continue;
        };
        let texto = texto?;
        let vazio = HashSet::new();
        let feita = parte(&texto, &chave, links.get(&chave).unwrap_or(&vazio), soltas.get(&chave).unwrap_or(&vazio))?;
        cortou |= feita.cortou;
        mexidas.insert(chave, feita.mal_usados);
        novas.push((feita.texto.as_bytes() != &conteudo[..]).then_some((*i, feita.texto)));
    }
    let mut saida = ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len())));
    for ((i, nome, conteudo), nova) in partes.iter().zip(novas) {
        let nova = match dono_das_ligacoes(nome) {
            Some(dono) => {
                let texto = em_texto(conteudo)??;
                let vazio = HashSet::new();
                Some(sem_ligacoes_de_fora(&texto, mexidas.get(&dono).unwrap_or(&vazio))?)
            }
            None => nova.map(|(_, t)| t),
        };
        match nova {
            Some(texto) => {
                saida.start_file(&**nome, SimpleFileOptions::default()).ok()?;
                saida.write_all(texto.as_bytes()).ok()?;
            }
            None => saida.raw_copy_file(zip.by_index_raw(*i).ok()?).ok()?,
        }
    }
    Some(Limpo { bytes: saida.finish().ok()?.into_inner(), cortou })
}

/// "word/_rels/document.xml.rels" fala por "word/document.xml". As da raiz falam por "".
fn dono_das_ligacoes(nome: &str) -> Option<String> {
    let nome = nome.to_ascii_lowercase();
    let sem = nome.strip_suffix(".rels")?;
    let (pasta, arquivo) = sem.rsplit_once('/').unwrap_or(("", sem));
    let pasta = pasta.strip_suffix("_rels")?;
    Some(format!("{pasta}{arquivo}"))
}

/// O texto de uma parte que é XML. `None`: não é (uma foto). `Some(None)`: é, e não se entende.
fn em_texto(bytes: &[u8]) -> Option<Option<Cow<'_, str>>> {
    let dezesseis = |b: &[u8], de: fn([u8; 2]) -> u16| String::from_utf16(&b.as_chunks::<2>().0.iter().map(|c| de(*c)).collect::<Vec<_>>()).ok();
    let texto = match bytes {
        [0xff, 0xfe, resto @ ..] => Cow::Owned(dezesseis(resto, u16::from_le_bytes).unwrap_or_default()),
        [0xfe, 0xff, resto @ ..] => Cow::Owned(dezesseis(resto, u16::from_be_bytes).unwrap_or_default()),
        [b'<', 0, ..] => Cow::Owned(dezesseis(bytes, u16::from_le_bytes).unwrap_or_default()),
        [0, b'<', ..] => Cow::Owned(dezesseis(bytes, u16::from_be_bytes).unwrap_or_default()),
        _ => {
            let sem_marca = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
            if sem_marca.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'<') {
                return None;
            }
            match std::str::from_utf8(sem_marca) {
                Ok(t) => Cow::Borrowed(t),
                Err(_) => return Some(None),
            }
        }
    };
    if !texto.trim_start().starts_with('<') {
        return Some(None);
    }
    // A declaração diz a codificação, e o que se grava é sempre UTF-8.
    let Some(declaracao) = texto.trim_start().strip_prefix("<?xml").and_then(|t| t.split_once("?>")).map(|(d, _)| d.to_ascii_lowercase()) else {
        return Some(Some(texto));
    };
    if declaracao.contains("encoding") && !["utf-8", "utf8", "us-ascii"].iter().any(|c| declaracao.contains(c)) {
        if !declaracao.contains("utf-16") {
            return Some(None);
        }
        let depois = texto.split_once("?>").map_or("", |(_, d)| d).to_string();
        return Some(Some(Cow::Owned(format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>{depois}"))));
    }
    Some(Some(texto))
}

/// Um pedaço do XML, na ordem em que vem. Juntos, são o texto inteiro.
#[derive(Debug, Clone, PartialEq)]
enum Peca {
    Abre { nome: Range<usize>, sozinha: bool },
    Fecha { nome: Range<usize> },
    /// O que se lê, e também comentário, instrução e CDATA.
    Resto { texto: bool },
}

/// `None`: o XML não se entende, ou traz um DTD com regras dentro, que o Word também recusa.
fn pecas(xml: &str) -> Option<Vec<(Range<usize>, Peca)>> {
    let b = xml.as_bytes();
    let mut saida = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let ate = |fim: &str, de: usize| xml.get(de..)?.find(fim).map(|k| de + k + fim.len());
        if b[i] != b'<' {
            let fim = xml[i..].find('<').map_or(b.len(), |k| i + k);
            saida.push((i..fim, Peca::Resto { texto: true }));
            i = fim;
            continue;
        }
        let (fim, peca) = if xml[i..].starts_with("<!--") {
            (ate("-->", i + 4)?, Peca::Resto { texto: false })
        } else if xml[i..].starts_with("<![CDATA[") {
            (ate("]]>", i + 9)?, Peca::Resto { texto: true })
        } else if xml[i..].starts_with("<?") {
            (ate("?>", i + 2)?, Peca::Resto { texto: false })
        } else if xml[i..].starts_with("<!") {
            // Um desenho pode dizer de que tipo é, e isso se tira (`parte`). Dizer mais que isso, não.
            let fim = ate(">", i + 2)?;
            if !xml[i..fim].to_ascii_lowercase().starts_with("<!doctype") || xml[i..fim].contains('[') {
                return None;
            }
            (fim, Peca::Resto { texto: false })
        } else {
            let fecha = b.get(i + 1) == Some(&b'/');
            let de = i + 1 + fecha as usize;
            let acaba = (de..b.len()).find(|&k| b[k].is_ascii_whitespace() || matches!(b[k], b'/' | b'>'))?;
            // As aspas podem guardar um ">".
            let (mut k, mut aspas) = (acaba, 0u8);
            while b.get(k).is_some_and(|&c| aspas != 0 || c != b'>') {
                match b[k] {
                    c if c == aspas => aspas = 0,
                    c @ (b'"' | b'\'') if aspas == 0 => aspas = c,
                    b'<' => return None,
                    _ => {}
                }
                k += 1;
            }
            b.get(k)?;
            let nome = xml[de..acaba].rfind(':').map_or(de, |c| de + c + 1)..acaba;
            if nome.is_empty() {
                return None;
            }
            (k + 1, if fecha { Peca::Fecha { nome } } else { Peca::Abre { nome, sozinha: b[k - 1] == b'/' } })
        };
        saida.push((i..fim, peca));
        i = fim;
    }
    Some(saida)
}

struct Atributo<'a> {
    /// Com o espaço que vem antes.
    lugar: Range<usize>,
    prefixo: &'a str,
    nome: &'a str,
    valor: Cow<'a, str>,
    /// Onde está o valor, sem as aspas.
    onde: Range<usize>,
}

fn atributos<'a>(xml: &'a str, etiqueta: &Range<usize>, nome: &Range<usize>) -> Option<Vec<Atributo<'a>>> {
    let b = xml.as_bytes();
    let fim = etiqueta.end - 1;
    let mut saida = Vec::new();
    let mut i = nome.end;
    loop {
        let comeca = i;
        while i < fim && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            i += 1;
        }
        if i >= fim {
            return Some(saida);
        }
        let igual = i + xml[i..fim].find('=')?;
        let inteiro = xml[i..igual].trim_end();
        let (prefixo, nome) = inteiro.rsplit_once(':').unwrap_or(("", inteiro));
        let abre = igual + 1 + xml[igual + 1..fim].find(|c: char| !c.is_ascii_whitespace())?;
        let aspas = b[abre];
        if !matches!(aspas, b'"' | b'\'') {
            return None;
        }
        let fecha = abre + 1 + xml[abre + 1..fim].find(aspas as char)?;
        saida.push(Atributo { lugar: comeca..fecha + 1, prefixo, nome, valor: sem_entidades(&xml[abre + 1..fecha])?, onde: abre + 1..fecha });
        i = fecha + 1;
    }
}

fn sem_entidades(t: &str) -> Option<Cow<'_, str>> {
    if !t.contains('&') {
        return Some(Cow::Borrowed(t));
    }
    let mut saida = String::with_capacity(t.len());
    let mut resto = t;
    while let Some((antes, depois)) = resto.split_once('&') {
        saida.push_str(antes);
        let (qual, segue) = depois.split_once(';')?;
        saida.push(match qual {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "quot" => '"',
            "apos" => '\'',
            _ => {
                let n = qual.strip_prefix('#')?;
                char::from_u32(n.strip_prefix(['x', 'X']).map_or_else(|| n.parse(), |h| u32::from_str_radix(h, 16)).ok()?)?
            }
        });
        resto = segue;
    }
    saida.push_str(resto);
    Some(Cow::Owned(saida))
}

struct Ligacao<'a> {
    id: String,
    tipo: String,
    alvo: Option<Atributo<'a>>,
    fora: bool,
}

fn ler_ligacao<'a>(xml: &'a str, lugar: &Range<usize>, nome: &Range<usize>) -> Option<Ligacao<'a>> {
    let mut l = Ligacao { id: String::new(), tipo: String::new(), alvo: None, fora: false };
    for a in atributos(xml, lugar, nome)? {
        match a.nome {
            "Id" => l.id = a.valor.into(),
            "Type" => l.tipo = a.valor.into(),
            "TargetMode" => l.fora |= !a.valor.trim().eq_ignore_ascii_case("internal"),
            "Target" => l.alvo = Some(a),
            _ => {}
        }
    }
    // Um endereço de verdade é de fora, diga ele o que disser.
    l.fora |= l.alvo.as_ref().is_some_and(|a| e_de_fora(&a.valor));
    Some(l)
}

/// Leva para fora do arquivo: tem um protocolo, uma letra de disco ou uma pasta da rede.
fn e_de_fora(alvo: &str) -> bool {
    let alvo = alvo.trim_start();
    alvo.contains(':') || alvo.starts_with(['/', '\\']) && alvo[1..].starts_with(['/', '\\'])
}

impl Ligacao<'_> {
    fn de_clicar(&self) -> bool {
        self.tipo.ends_with("/relationships/hyperlink")
    }
}

/// Os links em que se clica, e o resto do que aponta para fora.
fn ligacoes(xml: &str) -> Option<(HashSet<String>, HashSet<String>)> {
    let (mut de_clicar, mut de_fora) = (HashSet::new(), HashSet::new());
    for (lugar, p) in pecas(xml)? {
        let Peca::Abre { nome, .. } = p else { continue };
        if &xml[nome.clone()] == "Relationship" {
            let l = ler_ligacao(xml, &lugar, &nome)?;
            if l.tipo.ends_with("/aFChunk") {
                return None;
            }
            if l.fora {
                (if l.de_clicar() { &mut de_clicar } else { &mut de_fora }).insert(l.id);
            }
        }
    }
    Some((de_clicar, de_fora))
}

fn sem_ligacoes_de_fora(xml: &str, mal_usados: &HashSet<String>) -> Option<String> {
    let mut saida = String::with_capacity(xml.len());
    let mut ate = 0;
    for (lugar, p) in pecas(xml)? {
        let Peca::Abre { nome, sozinha } = p else { continue };
        if &xml[nome.clone()] != "Relationship" {
            continue;
        }
        let l = ler_ligacao(xml, &lugar, &nome)?;
        if LIGACOES_QUE_SOMEM.iter().any(|t| l.tipo.ends_with(t)) {
            // Uma etiqueta que não se fecha sozinha tem outra que a fecha: fica uma sem nada.
            saida.push_str(&xml[ate..lugar.start]);
            if !sozinha {
                return None;
            }
            ate = lugar.end;
        } else if l.fora && (!l.de_clicar() || mal_usados.contains(&l.id)) {
            let alvo = l.alvo?;
            saida.push_str(&xml[ate..alvo.onde.start]);
            saida.push_str(NADA);
            ate = alvo.onde.end;
        }
    }
    saida.push_str(&xml[ate..]);
    Some(saida)
}

struct Feita {
    texto: String,
    cortou: bool,
    /// Os links de clicar que alguém usa para outra coisa.
    mal_usados: HashSet<String>,
}

#[derive(Default)]
struct Campo {
    codigo: String,
    /// As peças do código, as marcas e o que outros campos escrevem no meio dele: somem se o campo busca fora.
    marcas: Vec<usize>,
    no_resultado: bool,
    /// Outro campo escreve parte do nome deste.
    comeca_com_outro: bool,
}

impl Campo {
    fn pode(&self) -> bool {
        campo_pode(&self.codigo, self.comeca_com_outro)
    }
}

/// Se o campo só olha para o próprio documento. Sem código nenhum ele não faz nada, e é comum em arquivo mal feito.
pub fn campo_pode(codigo: &str, comeca_com_outro: bool) -> bool {
    let codigo = codigo.trim_start();
    if codigo.is_empty() || comeca_com_outro {
        return !comeca_com_outro;
    }
    if codigo.starts_with('=') {
        return true;
    }
    let (nome, resto) = codigo.split_at(codigo.find(|c: char| !c.is_ascii_alphabetic()).unwrap_or(codigo.len()));
    let acaba = resto.chars().next().is_none_or(|c| c.is_whitespace() || matches!(c, '\\' | '"' | '“' | '”'));
    acaba && CAMPOS.contains(&nome.to_ascii_uppercase().as_str())
}

const COM_LINK: [&str; 5] = ["hyperlink", "hlinkClick", "hlinkHover", "hlinkMouseOver", "hlink"];

fn parte(xml: &str, chave: &str, links: &HashSet<String>, de_fora: &HashSet<String>) -> Option<Feita> {
    let pecas = pecas(xml)?;
    let desenho = chave.ends_with(".svg");
    let dados = chave.starts_with("customxml/");
    let mut some = vec![false; pecas.len()];
    let mut trocas: Vec<(Range<usize>, &str)> = Vec::new();
    let mut mal_usados = HashSet::new();
    let mut cortou = false;
    let mut campos: Vec<Campo> = Vec::new();
    let mut simples: Vec<(usize, bool)> = Vec::new();
    let mut pilha: Vec<(&str, usize)> = Vec::new();
    // Dentro de quê se está: o código de um campo, ou algo que some.
    let mut no_codigo = false;
    let mut sumindo: Option<usize> = None;
    let mut marca: Option<usize> = None;
    let nome_de = |n: &Range<usize>| &xml[n.clone()];
    for (i, (lugar, p)) in pecas.iter().enumerate() {
        if let Some(c) = campos.last_mut().filter(|_| marca.is_some()) {
            c.marcas.push(i);
        }
        match p {
            Peca::Abre { nome, sozinha } => {
                let n = nome_de(nome);
                let lista = atributos(xml, lugar, nome)?;
                if sumindo.is_none() && !desenho && SOMEM.contains(&n) && (!dados || matches!(n, "xsnLocation" | "openByDefault")) {
                    cortou |= n == "subDoc";
                    sumindo = Some(pilha.len());
                }
                some[i] |= sumindo.is_some();
                if !desenho && n == "altChunk" {
                    return None;
                }
                for a in &lista {
                    let v = a.valor.as_ref();
                    if !COM_LINK.contains(&n) && links.contains(v) {
                        mal_usados.insert(v.to_string());
                    }
                    if de_fora.contains(v) && matches!(a.nome, "link" | "embed" | "id" | "pict" | "href") && a.prefixo != "w" {
                        // A figura que também está dentro do arquivo continua: só o endereço dela sai.
                        let guardada = matches!(a.nome, "link" | "href") && lista.iter().any(|o| matches!(o.nome, "embed" | "id" | "pict") && o.prefixo == a.prefixo && !o.valor.is_empty() && !de_fora.contains(o.valor.as_ref()));
                        cortou |= !guardada && matches!(n, "blip" | "imagedata" | "OLEObject" | "fill" | "svgBlip");
                        if guardada {
                            trocas.push((a.lugar.clone(), ""));
                        }
                    }
                    let endereco_antigo = matches!(n, "imagedata" | "fill" | "stroke" | "image" | "background") && matches!(a.nome, "src" | "href" | "althref");
                    let endereco_no_desenho = desenho && matches!(a.nome, "href" | "src" | "base") && !v.trim_start().starts_with('#') && !v.trim_start().get(..5).is_some_and(|d| d.eq_ignore_ascii_case("data:"));
                    if (endereco_antigo && !desenho && e_de_fora(v)) || endereco_no_desenho {
                        trocas.push((a.lugar.clone(), ""));
                    }
                    if desenho && busca_no_estilo(v) {
                        trocas.push((a.lugar.clone(), ""));
                    }
                }
                match n {
                    "fldChar" => {
                        match lista.iter().find(|a| a.nome == "fldCharType").map(|a| a.valor.as_ref()) {
                            Some("begin") => {
                                if let Some(fora) = campos.last_mut().filter(|c| !c.no_resultado && c.codigo.trim().is_empty()) {
                                    fora.comeca_com_outro = true;
                                }
                                campos.push(Campo::default());
                            }
                            Some("separate") => {
                                if let Some(c) = campos.last_mut() {
                                    c.no_resultado = true;
                                }
                            }
                            _ => {}
                        }
                        if let Some(c) = campos.last_mut() {
                            c.marcas.push(i);
                            if !sozinha {
                                marca = Some(pilha.len());
                            } else if lista.iter().any(|a| a.nome == "fldCharType" && a.valor == "end") {
                                fechar(&mut campos, &mut some);
                            }
                        }
                    }
                    "instrText" | "delInstrText" if !sozinha => {
                        no_codigo = true;
                        if let Some(c) = campos.last_mut() {
                            c.marcas.push(i);
                        }
                    }
                    "fldSimple" => {
                        let codigo = lista.iter().find(|a| a.nome == "instr").map_or(String::new(), |a| a.valor.to_string());
                        let sai = !Campo { codigo, ..Campo::default() }.pode();
                        some[i] |= sai;
                        if !sozinha {
                            simples.push((pilha.len(), sai));
                        }
                    }
                    _ => {}
                }
                if *sozinha {
                    if sumindo == Some(pilha.len()) {
                        sumindo = None;
                    }
                } else {
                    pilha.push((n, i));
                }
            }
            Peca::Fecha { nome } => {
                let n = nome_de(nome);
                let (aberta, onde) = pilha.pop()?;
                if aberta != n {
                    return None;
                }
                some[i] |= sumindo.is_some();
                if sumindo == Some(pilha.len()) {
                    sumindo = None;
                }
                match n {
                    "fldChar" if marca == Some(pilha.len()) => {
                        marca = None;
                        let acaba = atributos(xml, &pecas[onde].0, &match &pecas[onde].1 {
                            Peca::Abre { nome, .. } => nome.clone(),
                            _ => return None,
                        })?
                        .iter()
                        .any(|a| a.nome == "fldCharType" && a.valor == "end");
                        if acaba {
                            fechar(&mut campos, &mut some);
                        }
                    }
                    "instrText" | "delInstrText" => {
                        no_codigo = false;
                        if let Some(c) = campos.last_mut() {
                            c.marcas.push(i);
                        }
                    }
                    "fldSimple" if simples.last().is_some_and(|(d, _)| *d == pilha.len()) => some[i] |= simples.pop().is_some_and(|(_, sai)| sai),
                    _ => {}
                }
            }
            Peca::Resto { texto } => {
                let cru = &xml[lugar.clone()];
                some[i] |= sumindo.is_some() || cru.starts_with("<!D") || cru.starts_with("<!d") || (desenho && cru.starts_with("<?") && !cru.starts_with("<?xml "));
                if pilha.last().is_some_and(|(n, _)| *n == "t") {
                    for c in campos.iter_mut().filter(|c| !c.no_resultado) {
                        c.marcas.push(i);
                    }
                }
                // O que se escreve entre o começo e o meio de um campo é código, também quando outro campo o escreve.
                if let Some(c) = campos.last_mut().filter(|_| *texto && no_codigo) {
                    c.codigo.push_str(&match cru.strip_prefix("<![CDATA[") {
                        Some(t) => Cow::Borrowed(t.trim_end_matches("]]>")),
                        None => sem_entidades(cru)?,
                    });
                    c.marcas.push(i);
                }
                if desenho && busca_no_estilo(cru) && pilha.last().is_some_and(|(n, _)| *n == "style") {
                    some[i] = true;
                }
            }
        }
    }
    if !pilha.is_empty() {
        return None;
    }
    // Um campo que nunca se fechou: o Word o ignora, e nós também.
    while !campos.is_empty() {
        fechar(&mut campos, &mut some);
    }
    let mut texto = String::with_capacity(xml.len());
    let mut trocas = trocas.into_iter().peekable();
    for ((lugar, _), some) in pecas.iter().zip(some) {
        let mut de = lugar.start;
        while let Some((onde, por)) = trocas.next_if(|(o, _)| o.end <= lugar.end) {
            if !some && onde.start >= de {
                texto.push_str(&xml[de..onde.start]);
                texto.push_str(por);
                de = onde.end;
            }
        }
        if !some {
            texto.push_str(&xml[de..lugar.end]);
        }
    }
    Some(Feita { texto, cortou, mal_usados })
}

/// O campo mais de dentro acabou. Se ele busca fora, somem as marcas e o código, e fica o que ele mostra. Se ele estava no
/// código de outro, some junto com esse outro.
fn fechar(campos: &mut Vec<Campo>, some: &mut [bool]) {
    let Some(c) = campos.pop() else { return };
    if !c.pode() {
        for &i in &c.marcas {
            some[i] = true;
        }
    }
    if let Some(fora) = campos.last_mut().filter(|f| !f.no_resultado) {
        fora.codigo.push(' ');
        fora.marcas.extend(c.marcas);
    }
}

fn busca_no_estilo(t: &str) -> bool {
    let t = t.to_ascii_lowercase();
    t.contains("@import") || t.split("url(").skip(1).any(|d| !d.trim_start_matches([' ', '"', '\'']).starts_with('#') && !d.trim_start_matches([' ', '"', '\'']).starts_with("data:"))
}

#[cfg(test)]
#[path = "limpar_testes.rs"]
mod testes;
