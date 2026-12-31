//! O mesmo PDF, escrito de novo só com o que aparece. É aqui que somem os lugares escondidos: não há uma lista do que
//! tirar, e sim uma do que pode entrar. O que não está nela (dados do arquivo, comentários, anexos, programas, estrutura
//! para leitor de tela, miniaturas, camadas escondidas, versões antigas…) não chega à cópia.
//!
//! O que se vê das anotações e dos campos vira desenho da própria página. Só os links continuam a ser links.

use super::faxina;
use super::desenho::{comandos, escrever_nome, escrever_numero, Comando, Valor};
use super::geometria::{Caixa, Matriz, IGUAL};
use super::mapa::Mapa;
use crate::diminuir::SEM_PERDA;
use crate::inteiro::Inteiro;
use lopdf::{Dictionary, Object, ObjectId, Stream, StringFormat};
use std::collections::{BTreeMap, HashMap, HashSet};

/// O maior conteúdo que se abre.
pub const MAIOR_ABERTO: usize = 256 << 20;
const FUNDO: usize = 24;

/// O que a pessoa tinha e a cópia não leva.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ficou {
    /// Os que têm algo escrito. Os grifos e o texto posto na página continuam à vista, como parte dela.
    pub comentarios: usize,
    pub anexos: usize,
    /// Os campos continuam à vista, preenchidos, mas não se preenchem mais.
    pub campos: usize,
    pub assinatura: bool,
}

pub struct Limpo {
    pub pdf: Inteiro,
    pub paginas: Vec<Folha>,
    pub sumario: Vec<Titulo>,
    /// Os números de página escritos de outro jeito ("iii", "A-1"): a partir de qual folha, o estilo e o começo escrito.
    pub rotulos: Vec<(i64, Dictionary, String)>,
    pub ficou: Ficou,
}

pub struct Folha {
    pub id: ObjectId,
    /// O desenho dela tem algo que não se entende: não se mexe nela por dentro.
    pub duvida: bool,
    pub links: Vec<Link>,
    /// Onde havia o balão de um comentário ou o clipe de um anexo, que a cópia não tem.
    pub tirados: Vec<Caixa>,
}

/// Um item do sumário. Quem está dentro de quem se sabe pelo nível.
#[derive(Debug, Clone)]
pub struct Titulo {
    pub nivel: usize,
    pub aberto: bool,
    pub texto: String,
    pub endereco: Option<Vec<u8>>,
    pub escrito: Dictionary,
}

#[derive(Debug, Clone)]
pub struct Link {
    pub caixa: Caixa,
    pub endereco: Option<Vec<u8>>,
    pub escrito: Dictionary,
}

/// Alguma anotação ou campo veio só com o valor, e quem o desenha é o leitor.
pub fn faltam_desenhos(de: &Inteiro) -> bool {
    let formulario = de.catalogo().and_then(|c| de.dicionario(c, "AcroForm"));
    if formulario.is_some_and(|f| matches!(de.campo(f, "NeedAppearances"), Some(Object::Boolean(true)))) {
        return true;
    }
    let sem_desenho = |a: &Dictionary| !matches!(nome(de, a, "Subtype"), b"Link" | b"Popup" | b"Text" | b"FileAttachment") && de.dicionario(a, "AP").is_none_or(|ap| de.campo(ap, "N").is_none());
    (0..de.paginas().len()).filter_map(|i| de.pagina(i)).any(|p| lista(de, p, "Annots").filter_map(Object::as_dict_ou_fluxo).any(sem_desenho))
}

pub fn limpar(de: &Inteiro) -> Limpo {
    let mut c = Copiador::novo(de);
    let raiz = c.numero();
    let arvore = c.numero();
    let ids: Vec<ObjectId> = de.paginas().iter().map(|_| c.numero()).collect();
    let mut paginas = Vec::new();
    let (mut anexos, mut comentarios, mut campos) = (0, 0, 0);
    for (i, &id) in ids.iter().enumerate() {
        c.duvida = false;
        let mut tirados = Vec::new();
        let (d, links) = match de.pagina(i) {
            Some(p) => {
                for a in lista(de, p, "Annots").filter_map(Object::as_dict_ou_fluxo) {
                    if let (b"FileAttachment" | b"Text" | b"Sound", &[x1, y1, x2, y2]) = (nome(de, a, "Subtype"), &numeros(de, a.get(b"Rect").ok())[..]) {
                        tirados.push(Caixa::from(crate::Quadro { x1, y1, x2, y2 }).folgada(6.0));
                    }
                    match nome(de, a, "Subtype") {
                        b"FileAttachment" => anexos += 1,
                        b"Widget" => campos += 1,
                        b"Text" | b"Sound" => comentarios += 1,
                        // O texto escrito na página continua nela. De um grifo só se perde o que se comentou nele.
                        b"Popup" | b"Link" | b"FreeText" => {}
                        _ => comentarios += usize::from(matches!(de.campo(a, "Contents"), Some(Object::String(t, _)) if !t.is_empty())),
                    }
                }
                c.pagina(p, arvore, &ids)
            }
            None => {
                // Uma página perdida continua a contar, em branco e do tamanho das outras.
                let mut d = Dictionary::new();
                d.set("Type", Object::Name(b"Page".to_vec()));
                d.set("Parent", arvore);
                let folha = (0..ids.len()).filter_map(|i| de.herdado(de.pagina(i)?, "MediaBox")).map(|m| numeros(de, Some(m))).find(|m| m.len() == 4);
                d.set("MediaBox", Object::Array(folha.unwrap_or_else(|| vec![0.0, 0.0, 612.0, 792.0]).into_iter().map(Object::Real).collect()));
                d.set("Contents", c.por(Stream::new(Dictionary::new(), Vec::new())));
                (d, Vec::new())
            }
        };
        c.novos.insert(id, d.into());
        paginas.push(Folha { id, duvida: c.duvida, links, tirados });
    }
    let catalogo = de.catalogo().cloned().unwrap_or_default();
    let nomes = de.dicionario(&catalogo, "Names");
    anexos += nomes.and_then(|n| n.get(b"EmbeddedFiles").ok()).map_or(0, |o| folhas(de, o, "Names").len());

    let mut d = Dictionary::new();
    d.set("Type", Object::Name(b"Pages".to_vec()));
    d.set("Count", ids.len() as i64);
    d.set("Kids", ids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>());
    c.novos.insert(arvore, d.into());
    let mut d = Dictionary::new();
    d.set("Type", Object::Name(b"Catalog".to_vec()));
    d.set("Pages", arvore);
    if matches!(nome(de, &catalogo, "PageLayout"), b"SinglePage" | b"OneColumn" | b"TwoColumnLeft" | b"TwoColumnRight" | b"TwoPageLeft" | b"TwoPageRight") {
        d.set("PageLayout", Object::Name(nome(de, &catalogo, "PageLayout").to_vec()));
    }
    if let Some(Object::String(lingua, _)) = de.campo(&catalogo, "Lang") {
        if (2..=11).contains(&lingua.len()) && lingua.iter().all(|b| b.is_ascii_alphabetic() || *b == b'-') {
            d.set("Lang", Object::String(lingua.clone(), StringFormat::Literal));
        }
    }
    c.novos.insert(raiz, d.into());
    let ficou = Ficou { comentarios, anexos, campos, assinatura: de.assinado() };
    let sumario = c.sumario(&catalogo, &ids);
    let rotulos = c.rotulos(&catalogo);
    Limpo { pdf: Inteiro::feito(c.novos, raiz, ids, de), paginas, sumario, rotulos, ficou }
}

/// O texto de um campo do PDF, em uma das três escritas que ele permite.
pub fn texto(b: &[u8]) -> String {
    match b {
        [0xfe, 0xff, resto @ ..] => String::from_utf16_lossy(&resto.chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect::<Vec<_>>()),
        [0xff, 0xfe, resto @ ..] => String::from_utf16_lossy(&resto.chunks_exact(2).map(|p| u16::from_le_bytes([p[0], p[1]])).collect::<Vec<_>>()),
        [0xef, 0xbb, 0xbf, resto @ ..] => String::from_utf8_lossy(resto).into_owned(),
        _ => lopdf::decode_text_string(&Object::String(b.to_vec(), StringFormat::Literal)).unwrap_or_else(|_| b.iter().map(|b| *b as char).collect()),
    }
}

/// O que é um dicionário, solto ou com conteúdo.
trait ComDicionario {
    fn as_dict_ou_fluxo(&self) -> Option<&Dictionary>;
}

impl ComDicionario for Object {
    fn as_dict_ou_fluxo(&self) -> Option<&Dictionary> {
        match self {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&s.dict),
            _ => None,
        }
    }
}

pub fn nome<'a>(de: &'a Inteiro, d: &'a Dictionary, chave: &str) -> &'a [u8] {
    de.campo(d, chave).and_then(|o| o.as_name().ok()).unwrap_or_default()
}

pub fn numeros(de: &Inteiro, o: Option<&Object>) -> Vec<f64> {
    let Some(Object::Array(v)) = o.and_then(|o| de.seguir(o)) else { return Vec::new() };
    let lidos: Vec<f64> = v.iter().filter_map(|n| de.seguir(n)?.as_float_f64().ok()).filter(|n| n.is_finite()).collect();
    if lidos.len() == v.len() { lidos } else { Vec::new() }
}

pub fn matriz(de: &Inteiro, d: &Dictionary) -> Matriz {
    numeros(de, d.get(b"Matrix").ok()).try_into().map_or(IGUAL, Matriz)
}

fn lista<'a>(de: &'a Inteiro, d: &'a Dictionary, chave: &str) -> impl Iterator<Item = &'a Object> {
    let v = match de.campo(d, chave) {
        Some(Object::Array(v)) => &v[..],
        _ => &[],
    };
    v.iter().filter_map(|o| de.seguir(o))
}

/// Uma árvore de nomes ou de números do PDF, em ordem. `chave`: "Names" ou "Nums".
pub fn folhas<'a>(de: &'a Inteiro, raiz: &'a Object, chave: &str) -> Vec<(&'a Object, &'a Object)> {
    let (mut achadas, mut vistos) = (Vec::new(), HashSet::new());
    let mut por_ver = vec![raiz];
    while let Some(o) = por_ver.pop() {
        if o.as_reference().is_ok_and(|id| !vistos.insert(id)) || vistos.len() > 100_000 {
            continue;
        }
        let Some(d) = de.seguir(o).and_then(|o| o.as_dict().ok()) else { continue };
        if let Some(Object::Array(v)) = de.campo(d, chave) {
            achadas.extend(v.chunks_exact(2).filter_map(|p| Some((de.seguir(&p[0])?, &p[1]))));
        }
        if let Some(Object::Array(v)) = de.campo(d, "Kids") {
            por_ver.extend(v.iter().rev());
        }
    }
    achadas
}

/// O conteúdo aberto de um objeto, só quando se sabe abrir tudo.
pub fn aberto(de: &Inteiro, s: &Stream) -> Option<Vec<u8>> {
    let d = &s.dict;
    let mut simples = Dictionary::new();
    // A lopdf não segue os filtros escritos noutro objeto, e devolveria os bytes ainda fechados.
    for (chave, curta) in [("Filter", "F"), ("DecodeParms", "DP")] {
        if let Some(o) = de.campo(d, chave).or_else(|| de.campo(d, curta).filter(|o| !matches!(o, Object::String(..)))) {
            simples.set(chave, resolvido(de, o, 0));
        }
    }
    if d.has(b"FFilter") || matches!(de.campo(d, "F"), Some(Object::String(..) | Object::Dictionary(_))) {
        return None;
    }
    abrir_com(simples, s.content.clone())
}

/// O que está comprimido chega ao fim como devia: nada cortado, nenhum byte trocado. Quem abre com boa vontade mostra o que
/// deu para ler, e não diz.
pub fn inteiro(de: &Inteiro, s: &Stream) -> bool {
    let filtros: Vec<Object> = match de.campo(&s.dict, "Filter").map(|f| resolvido(de, f, 0)) {
        Some(Object::Array(v)) => v,
        Some(f @ Object::Name(_)) => vec![f],
        _ => return true,
    };
    let parametros = match de.campo(&s.dict, "DecodeParms").map(|p| resolvido(de, p, 0)) {
        Some(Object::Array(v)) => v,
        Some(p) => vec![p],
        None => Vec::new(),
    };
    let mut b = std::borrow::Cow::Borrowed(&s.content[..]);
    for (i, f) in filtros.iter().enumerate() {
        if matches!(f.as_name(), Ok(b"FlateDecode")) && !b.is_empty() && !chega_ao_fim(&b) {
            return false;
        }
        if i + 1 == filtros.len() || filtros[i + 1..].iter().all(|f| !matches!(f.as_name(), Ok(b"FlateDecode"))) {
            break;
        }
        let mut d = Dictionary::new();
        d.set("Filter", f.clone());
        if let Some(p) = parametros.get(i) {
            d.set("DecodeParms", p.clone());
        }
        let Some(aberto) = abrir_com(d, b.into_owned()) else { return false };
        b = aberto.into();
    }
    true
}

pub fn chega_ao_fim(b: &[u8]) -> bool {
    let (mut z, mut fora) = (flate2::Decompress::new(true), vec![0; 1 << 16]);
    loop {
        let (antes, saiu) = (z.total_in(), z.total_out());
        match z.decompress(&b[antes as usize..], &mut fora, flate2::FlushDecompress::None) {
            Ok(flate2::Status::StreamEnd) => return true,
            Ok(_) if z.total_in() > antes || z.total_out() > saiu => {}
            _ => return false,
        }
    }
}

/// `d`: só a compressão, sem referências.
pub fn abrir_com(d: Dictionary, conteudo: Vec<u8>) -> Option<Vec<u8>> {
    let s = Stream { dict: d, content: conteudo, allows_compression: false, start_position: None };
    if s.dict.has(b"Filter") && !s.filters().ok()?.iter().all(|f| SEM_PERDA.contains(f)) {
        return None;
    }
    s.get_plain_content_with_limit(MAIOR_ABERTO).ok()
}

pub fn resolvido(de: &Inteiro, o: &Object, fundo: usize) -> Object {
    let Some(o) = de.seguir(o).filter(|_| fundo < 8) else { return Object::Null };
    match o {
        Object::Array(v) => Object::Array(v.iter().map(|o| resolvido(de, o, fundo + 1)).collect()),
        Object::Dictionary(d) => Object::Dictionary(d.iter().map(|(c, o)| (c.clone(), resolvido(de, o, fundo + 1))).collect()),
        Object::Stream(_) => Object::Null,
        outro => outro.clone(),
    }
}

/// Os grupos dos recursos de uma página, e a inicial dos nomes que eles ganham na cópia. O nome antigo podia ser um dado.
const GRUPOS: [(&str, char); 6] = [("Font", 'F'), ("XObject", 'X'), ("ExtGState", 'E'), ("ColorSpace", 'C'), ("Pattern", 'P'), ("Shading", 'S')];

/// Os recursos que um desenho novo usa, com nomes novos.
#[derive(Default)]
pub struct Recursos {
    grupos: BTreeMap<&'static str, Dictionary>,
    nomes: HashMap<(&'static str, Vec<u8>), Option<Vec<u8>>>,
}

impl Recursos {
    pub fn por(&mut self, grupo: &'static str, objeto: Object) -> Vec<u8> {
        let inicial = GRUPOS.iter().find(|(g, _)| *g == grupo).map_or('R', |g| g.1);
        let itens = self.grupos.entry(grupo).or_default();
        let igual = itens.iter().find(|(_, o)| matches!((o, &objeto), (Object::Reference(a), Object::Reference(b)) if a == b));
        if let Some((nome, _)) = igual {
            return nome.clone();
        }
        let nome = format!("{inicial}{}", itens.len() + 1).into_bytes();
        itens.set(nome.clone(), objeto);
        nome
    }

    pub fn escritos(self) -> Dictionary {
        self.grupos.into_iter().map(|(g, d)| (g.as_bytes().to_vec(), Object::Dictionary(d))).collect()
    }
}

struct Copiador<'a> {
    de: &'a Inteiro,
    novos: BTreeMap<ObjectId, Object>,
    ultimo: u32,
    ja: HashMap<(ObjectId, &'static str), Option<Object>>,
    escondidas: HashSet<ObjectId>,
    destinos: HashMap<Vec<u8>, &'a Object>,
    /// Alguma coisa da página de agora não se entendeu.
    duvida: bool,
    fundo: usize,
}

impl<'a> Copiador<'a> {
    fn novo(de: &'a Inteiro) -> Self {
        let mut c = Self { de, novos: BTreeMap::new(), ultimo: 0, ja: HashMap::new(), escondidas: HashSet::new(), destinos: HashMap::new(), duvida: false, fundo: 0 };
        let Some(catalogo) = de.catalogo() else { return c };
        c.escondidas = camadas_escondidas(de, catalogo);
        if let Some(d) = de.dicionario(catalogo, "Names").and_then(|n| n.get(b"Dests").ok()) {
            for (nome, destino) in folhas(de, d, "Names") {
                if let Object::String(nome, _) = nome {
                    c.destinos.entry(nome.clone()).or_insert(destino);
                }
            }
        }
        for (nome, destino) in de.dicionario(catalogo, "Dests").into_iter().flat_map(Dictionary::iter) {
            c.destinos.entry(nome.clone()).or_insert(destino);
        }
        c
    }

    fn numero(&mut self) -> ObjectId {
        self.ultimo += 1;
        (self.ultimo, 0)
    }

    fn por(&mut self, o: impl Into<Object>) -> Object {
        let id = self.numero();
        self.novos.insert(id, o.into());
        Object::Reference(id)
    }

    /// Copia uma vez só o que tem número. `tipo`: o mesmo objeto pode ser usado de dois jeitos.
    fn uma_vez(&mut self, o: &Object, tipo: &'static str, fazer: impl FnOnce(&mut Self, &Object) -> Option<Object>) -> Option<Object> {
        let feito = |c: &mut Self| {
            if c.fundo > FUNDO {
                return None;
            }
            c.fundo += 1;
            let de = c.de;
            let novo = de.seguir(o).and_then(|o| fazer(c, o));
            c.fundo -= 1;
            novo
        };
        let Object::Reference(id) = o else { return feito(self) };
        if let Some(ja) = self.ja.get(&(*id, tipo)) {
            return ja.clone();
        }
        // Quem se usa a si mesmo não desenha nada.
        self.ja.insert((*id, tipo), None);
        let novo = feito(self).map(|n| if matches!(n, Object::Dictionary(_) | Object::Stream(_)) { self.por(n) } else { n });
        self.ja.insert((*id, tipo), novo.clone());
        novo
    }

    /// Só os campos ditos, e só com números, nomes, sim e não.
    fn simples(&self, d: &Dictionary, campos: &[&str]) -> Dictionary {
        fn vale(o: &Object) -> bool {
            match o {
                Object::Array(v) => v.iter().all(vale),
                Object::Integer(_) | Object::Real(_) | Object::Boolean(_) | Object::Name(_) => true,
                _ => false,
            }
        }
        campos.iter().filter_map(|c| {
            let v = resolvido(self.de, d.get(c.as_bytes()).ok()?, 0);
            vale(&v).then(|| (c.as_bytes().to_vec(), v))
        }).collect()
    }

    fn pagina(&mut self, p: &Dictionary, mae: ObjectId, ids: &[ObjectId]) -> (Dictionary, Vec<Link>) {
        let de = self.de;
        let mut d = self.simples(p, &["UserUnit", "BleedBox", "TrimBox", "ArtBox"]);
        d.set("Type", Object::Name(b"Page".to_vec()));
        d.set("Parent", mae);
        for chave in ["MediaBox", "CropBox", "Rotate"] {
            if let Some(o) = de.herdado(p, chave) {
                let mut so_ele = Dictionary::new();
                so_ele.set(chave, o.clone());
                d.extend(&self.simples(&so_ele, &[chave]));
            }
        }
        if let Some(g) = p.get(b"Group").ok().and_then(|g| self.grupo(g)) {
            d.set("Group", g);
        }
        let vazio = Dictionary::new();
        let recursos = de.herdado(p, "Resources").and_then(Object::as_dict_ou_fluxo);
        let recursos = recursos.unwrap_or(&vazio);
        let mut novos = Recursos::default();
        let mut desenho = b"q\n".to_vec();
        match self.conteudo(p.get(b"Contents").ok()) {
            Some(bruto) => desenho.extend(self.desenho(&bruto, recursos, &mut novos)),
            None => self.duvida = true,
        }
        desenho.extend_from_slice(b"Q\n");
        let mut links = Vec::new();
        for a in lista(de, p, "Annots").filter_map(|a| a.as_dict().ok()) {
            if nome(de, a, "Subtype") == b"Link" {
                links.extend(self.link(a, ids));
            } else {
                self.achatar(a, &mut novos, &mut desenho);
            }
        }
        let desenho = self.por(Stream::new(Dictionary::new(), desenho));
        d.set("Contents", desenho);
        d.set("Resources", novos.escritos());
        (d, links)
    }

    /// `None` quando algum pedaço do desenho não se lê.
    fn conteudo(&self, contents: Option<&Object>) -> Option<Vec<u8>> {
        let mut tudo = Vec::new();
        let pedacos: Vec<&Object> = match contents.and_then(|o| self.de.seguir(o)) {
            Some(Object::Array(v)) => v.iter().filter_map(|o| self.de.seguir(o)).collect(),
            Some(o) => vec![o],
            None => return Some(tudo),
        };
        for s in pedacos.iter().filter_map(|o| o.as_stream().ok()) {
            tudo.extend(aberto(self.de, s)?);
            tudo.push(b'\n');
            if tudo.len() > MAIOR_ABERTO {
                return None;
            }
        }
        Some(tudo)
    }

    /// O desenho sem comentários, sem marcas para leitor de tela, sem camadas escondidas e com os nomes trocados.
    fn desenho(&mut self, bruto: &[u8], recursos: &Dictionary, novos: &mut Recursos) -> Vec<u8> {
        let mut saida = Vec::with_capacity(bruto.len());
        let mut guardados = 0usize;
        // De cada marca aberta, se é ela que esconde.
        let mut marcas: Vec<bool> = Vec::new();
        for comando in comandos(bruto) {
            let Ok(c) = comando else {
                self.duvida = true;
                break;
            };
            let escondido = marcas.contains(&true);
            match c.nome {
                b"q" => {
                    guardados += 1;
                    c.escrever(&mut saida);
                }
                b"Q" => {
                    if guardados > 0 {
                        guardados -= 1;
                        c.escrever(&mut saida);
                    }
                }
                b"BMC" => marcas.push(false),
                b"BDC" => marcas.push(self.esconde(&c, recursos)),
                b"EMC" => {
                    marcas.pop();
                }
                b"MP" | b"DP" | b"BX" | b"EX" => {}
                b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s" if escondido => saida.extend_from_slice(b"n\n"),
                b"Tj" | b"TJ" | b"Do" | b"sh" | b"BI" if escondido => {}
                b"'" if escondido => saida.extend_from_slice(b"T*\n"),
                b"\"" if escondido => match &c.valores[..] {
                    [Valor::Numero(tw), Valor::Numero(tc), _] => {
                        for (n, comando) in [(tw, " Tw\n"), (tc, " Tc\n")] {
                            escrever_numero(*n, &mut saida);
                            saida.extend_from_slice(comando.as_bytes());
                        }
                        saida.extend_from_slice(b"T*\n");
                    }
                    _ => self.duvida = true,
                },
                b"Tf" => self.com_nome(&c, 0, "Font", recursos, novos, &mut saida),
                b"Do" => self.com_nome(&c, 0, "XObject", recursos, novos, &mut saida),
                b"gs" => self.com_nome(&c, 0, "ExtGState", recursos, novos, &mut saida),
                b"sh" => self.com_nome(&c, 0, "Shading", recursos, novos, &mut saida),
                b"cs" | b"CS" => match c.valores.last().and_then(Valor::nome) {
                    Some(n) if cor_de_sempre(n) => c.escrever(&mut saida),
                    _ => self.com_nome(&c, 0, "ColorSpace", recursos, novos, &mut saida),
                },
                b"scn" | b"SCN" => match c.valores.last() {
                    Some(Valor::Nome(_)) => self.com_nome(&c, c.valores.len() - 1, "Pattern", recursos, novos, &mut saida),
                    _ => c.escrever(&mut saida),
                },
                b"BI" => self.figura_no_meio(&c, recursos, novos, &mut saida),
                b"b" | b"B" | b"b*" | b"B*" | b"BT" | b"c" | b"cm" | b"d" | b"d0" | b"d1" | b"ET" | b"F" | b"f" | b"f*" | b"G" | b"g" | b"h" | b"i" | b"J"
                | b"j" | b"K" | b"k" | b"l" | b"M" | b"m" | b"n" | b"re" | b"RG" | b"rg" | b"ri" | b"S" | b"s" | b"SC" | b"sc" | b"T*" | b"Tc" | b"TD" | b"Td"
                | b"TJ" | b"Tj" | b"TL" | b"Tm" | b"Tr" | b"Ts" | b"Tw" | b"Tz" | b"v" | b"W" | b"W*" | b"w" | b"y" | b"'" | b"\"" => c.escrever(&mut saida),
                // Um comando que não existe, todo leitor pula.
                _ => {}
            }
        }
        saida.extend(b"Q\n".repeat(guardados));
        saida
    }

    /// Escreve o comando com o nome novo do recurso que ele chama. Sem o recurso, o comando não faz nada.
    fn com_nome(&mut self, c: &Comando, qual: usize, grupo: &'static str, recursos: &Dictionary, novos: &mut Recursos, saida: &mut Vec<u8>) {
        let Some(antigo) = c.valores.get(qual).and_then(Valor::nome) else {
            self.duvida = true;
            return;
        };
        match self.recurso(grupo, antigo, recursos, novos) {
            Some(nome) => {
                c.escrever_com_nome(qual, &nome, saida)
            }
            // Sem a letra ou a cor que o desenho pede, cada leitor inventa uma.
            None => self.duvida |= matches!(grupo, "Font" | "ColorSpace" | "Pattern"),
        }
    }

    fn recurso(&mut self, grupo: &'static str, antigo: &[u8], recursos: &Dictionary, novos: &mut Recursos) -> Option<Vec<u8>> {
        let chave = (grupo, antigo.to_vec());
        if let Some(ja) = novos.nomes.get(&chave) {
            return ja.clone();
        }
        let de = self.de;
        let id_ou_valor = de.dicionario(recursos, grupo).and_then(|g| g.get(antigo).ok());
        let novo = id_ou_valor.and_then(|o| self.item(grupo, o, recursos, novos)).map(|o| novos.por(grupo, o));
        novos.nomes.insert(chave, novo.clone());
        novo
    }

    fn item(&mut self, grupo: &str, o: &Object, recursos: &Dictionary, novos: &mut Recursos) -> Option<Object> {
        match grupo {
            "Font" => self.uma_vez(o, "letra", |c, o| c.letra(o.as_dict().ok()?, recursos)).map(|o| self.com_numero(o)),
            "XObject" => self.peca(o, recursos),
            "ExtGState" => self.uma_vez(o, "estado", |c, o| c.estado(o.as_dict().ok()?, recursos)),
            "ColorSpace" => self.cor(o),
            "Pattern" => self.uma_vez(o, "padrao", |c, o| c.padrao(o, recursos)),
            "Shading" => self.uma_vez(o, "sombra", |c, o| c.sombra(o)),
            _ => None,
        }
        .inspect(|_| {
            // As cores que valem sem ninguém as chamar.
            for sempre in ["DefaultGray", "DefaultRGB", "DefaultCMYK"] {
                if novos.nomes.contains_key(&("ColorSpace", sempre.as_bytes().to_vec())) {
                    continue;
                }
                let antiga = self.de.dicionario(recursos, "ColorSpace").and_then(|g| g.get(sempre.as_bytes()).ok());
                if let Some(cor) = antiga.and_then(|o| self.cor(o)) {
                    novos.grupos.entry("ColorSpace").or_default().set(sempre, cor);
                }
                novos.nomes.insert(("ColorSpace", sempre.as_bytes().to_vec()), None);
            }
        })
    }

    /// Letras e figuras têm sempre um número, que é por onde se sabe quem as usa.
    fn com_numero(&mut self, o: Object) -> Object {
        if matches!(o, Object::Reference(_)) { o } else { self.por(o) }
    }

    /// Uma figura, ou um desenho dentro do desenho. `None` também para o que está numa camada escondida.
    fn peca(&mut self, o: &Object, recursos: &Dictionary) -> Option<Object> {
        let de = self.de;
        let Object::Stream(s) = de.seguir(o)? else { return None };
        if s.dict.get(b"OC").is_ok_and(|c| self.camada_escondida(c)) {
            return None;
        }
        let nova = match nome(de, &s.dict, "Subtype") {
            b"Image" => self.uma_vez(o, "figura", |c, o| c.figura(o.as_stream().ok()?)),
            // Um desenho sem a sua lista usa a de quem o chama, e assim muda de um lugar para outro.
            b"Form" if s.dict.has(b"Resources") => self.uma_vez(o, "desenho", |c, o| c.forma(o.as_stream().ok()?, recursos)),
            b"Form" if self.fundo <= FUNDO => {
                self.fundo += 1;
                let nova = self.forma(s, recursos);
                self.fundo -= 1;
                nova
            }
            _ => None,
        }?;
        Some(self.com_numero(nova))
    }

    fn forma(&mut self, s: &Stream, de_quem_chama: &Dictionary) -> Option<Object> {
        let de = self.de;
        let mut d = self.simples(&s.dict, &["BBox", "Matrix"]);
        d.set("Type", Object::Name(b"XObject".to_vec()));
        d.set("Subtype", Object::Name(b"Form".to_vec()));
        if let Some(g) = s.dict.get(b"Group").ok().and_then(|g| self.grupo(g)) {
            d.set("Group", g);
        }
        self.com_desenho(s, d, de.dicionario(&s.dict, "Resources").unwrap_or(de_quem_chama))
    }

    fn com_desenho(&mut self, s: &Stream, mut d: Dictionary, recursos: &Dictionary) -> Option<Object> {
        let Some(bruto) = aberto(self.de, s) else {
            self.duvida = true;
            return None;
        };
        let mut novos = Recursos::default();
        let desenho = self.desenho(&bruto, recursos, &mut novos);
        d.set("Resources", novos.escritos());
        Some(Stream::new(d, desenho).into())
    }

    fn grupo(&mut self, o: &Object) -> Option<Object> {
        let g = self.de.seguir(o)?.as_dict().ok()?;
        let mut d = self.simples(g, &["S", "I", "K"]);
        if let Some(cor) = g.get(b"CS").ok().and_then(|c| self.cor(c)) {
            d.set("CS", cor);
        }
        Some(d.into())
    }

    /// Os pontos da figura como estão, sem o que mais houver no arquivo dela.
    fn figura(&mut self, s: &Stream) -> Option<Object> {
        let de = self.de;
        let mut d = self.simples(&s.dict, &["Width", "Height", "BitsPerComponent", "Decode", "ImageMask", "Interpolate", "Intent", "SMaskInData", "Matte"]);
        d.set("Type", Object::Name(b"XObject".to_vec()));
        d.set("Subtype", Object::Name(b"Image".to_vec()));
        if let Some(cor) = s.dict.get(b"ColorSpace").ok().and_then(|c| self.cor(c)) {
            d.set("ColorSpace", cor);
        }
        if s.dict.has(b"FFilter") || matches!(de.campo(&s.dict, "F"), Some(Object::String(..) | Object::Dictionary(_))) {
            self.duvida = true;
            return None;
        }
        if let Some(f) = de.campo(&s.dict, "Filter") {
            d.set("Filter", resolvido(de, f, 0));
        }
        if let Some(p) = de.campo(&s.dict, "DecodeParms") {
            let um = |c: &mut Self, p: &Object| {
                let Some(Object::Dictionary(p)) = c.de.seguir(p) else { return Object::Null };
                let mut novo = c.simples(p, &["Predictor", "Colors", "BitsPerComponent", "Columns", "EarlyChange", "K", "EndOfLine", "EncodedByteAlign", "Rows", "EndOfBlock", "BlackIs1", "DamagedRowsBeforeError", "ColorTransform"]);
                if let Some(Object::Stream(g)) = c.de.campo(p, "JBIG2Globals") {
                    match aberto(c.de, g) {
                        Some(conteudo) => novo.set("JBIG2Globals", c.por(Stream::new(Dictionary::new(), conteudo))),
                        None => c.duvida = true,
                    }
                }
                Object::Dictionary(novo)
            };
            let novo = match p {
                Object::Array(v) => Object::Array(v.iter().map(|p| um(self, p)).collect()),
                p => um(self, p),
            };
            d.set("DecodeParms", novo);
        }
        for mascara in ["SMask", "Mask"] {
            match s.dict.get(mascara.as_bytes()).ok().and_then(|o| Some((o, de.seguir(o)?))) {
                Some((o, Object::Stream(_))) => {
                    if let Some(m) = self.uma_vez(o, "figura", |c, o| c.figura(o.as_stream().ok()?)) {
                        d.set(mascara, self.com_numero(m));
                    }
                }
                Some((_, Object::Array(_))) => d.extend(&self.simples(&s.dict, &[mascara])),
                _ => {}
            }
        }
        let mut nova = Stream::new(d, s.content.clone());
        faxina::figura(self.de, s, &mut nova);
        Some(nova.into())
    }

    /// Uma figura escrita no meio do desenho passa a ser uma peça como as outras.
    fn figura_no_meio(&mut self, c: &Comando, recursos: &Dictionary, novos: &mut Recursos, saida: &mut Vec<u8>) {
        fn objeto(v: &Valor) -> Object {
            match v {
                Valor::Numero(n) if n.fract() == 0.0 => Object::Integer(*n as i64),
                Valor::Numero(n) => Object::Real(*n),
                Valor::Nome(n) => Object::Name(n.clone()),
                Valor::Texto(t) => Object::String(t.clone(), StringFormat::Hexadecimal),
                Valor::Lista(v) => Object::Array(v.iter().map(objeto).collect()),
                Valor::Dicionario(d) => Object::Dictionary(d.iter().map(|(c, v)| (c.clone(), objeto(v))).collect()),
                Valor::Logico(l) => Object::Boolean(*l),
                Valor::Nada => Object::Null,
            }
        }
        fn por_extenso(o: &mut Object) {
            match o {
                Object::Name(n) => {
                    let longo: Option<&[u8]> = match &n[..] {
                        b"G" => Some(b"DeviceGray"),
                        b"RGB" => Some(b"DeviceRGB"),
                        b"CMYK" => Some(b"DeviceCMYK"),
                        b"I" => Some(b"Indexed"),
                        b"AHx" => Some(b"ASCIIHexDecode"),
                        b"A85" => Some(b"ASCII85Decode"),
                        b"LZW" => Some(b"LZWDecode"),
                        b"Fl" => Some(b"FlateDecode"),
                        b"RL" => Some(b"RunLengthDecode"),
                        b"CCF" => Some(b"CCITTFaxDecode"),
                        b"DCT" => Some(b"DCTDecode"),
                        _ => None,
                    };
                    if let Some(longo) = longo {
                        *n = longo.to_vec();
                    }
                }
                Object::Array(v) => v.iter_mut().for_each(por_extenso),
                _ => {}
            }
        }
        let (Some(Valor::Dicionario(ficha)), Some(bytes)) = (c.valores.first(), c.figura) else {
            self.duvida = true;
            return;
        };
        let mut d: Dictionary = ficha.iter().map(|(c, v)| (c.clone(), objeto(v))).collect();
        for chave in ["ColorSpace", "Filter"] {
            if let Ok(o) = d.get_mut(chave.as_bytes()) {
                por_extenso(o);
            }
        }
        if let Some(cor) = d.get(b"ColorSpace").and_then(Object::as_name).ok().filter(|n| !cor_de_sempre(n)) {
            match self.de.dicionario(recursos, "ColorSpace").and_then(|g| g.get(cor).ok()) {
                Some(o) => {
                    let o = o.clone();
                    d.set("ColorSpace", o);
                }
                None => self.duvida = true,
            }
        }
        if let Some(nova) = self.figura(&Stream::new(d, bytes.to_vec())) {
            let nova = self.por(nova);
            escrever_nome(&novos.por("XObject", nova), saida);
            saida.extend_from_slice(b" Do\n");
        }
    }

    fn estado(&mut self, e: &Dictionary, recursos: &Dictionary) -> Option<Object> {
        let de = self.de;
        let mut d = self.simples(e, &["LW", "LC", "LJ", "ML", "D", "RI", "OP", "op", "OPM", "FL", "SM", "SA", "BM", "CA", "ca", "AIS", "TK"]);
        // Escolher a letra por aqui é permitido, e ninguém faz.
        self.duvida |= e.has(b"Font");
        match de.campo(e, "SMask") {
            Some(Object::Name(n)) => d.set("SMask", Object::Name(n.clone())),
            Some(Object::Dictionary(m)) => {
                let mut nova = self.simples(m, &["S", "BC"]);
                nova.set("Type", Object::Name(b"Mask".to_vec()));
                match m.get(b"G").ok().and_then(|g| self.peca(g, recursos)) {
                    Some(g) => nova.set("G", g),
                    None => self.duvida = true,
                }
                if let Some(t) = m.get(b"TR").ok().and_then(|t| self.funcao(t)) {
                    nova.set("TR", t);
                }
                d.set("SMask", nova);
            }
            _ => {}
        }
        Some(d.into())
    }

    fn padrao(&mut self, o: &Object, recursos: &Dictionary) -> Option<Object> {
        let de = self.de;
        let p = o.as_dict_ou_fluxo()?;
        let mut d = self.simples(p, &["PatternType", "PaintType", "TilingType", "BBox", "XStep", "YStep", "Matrix"]);
        if let Object::Stream(s) = o {
            return self.com_desenho(s, d, de.dicionario(p, "Resources").unwrap_or(recursos));
        }
        let sombra = p.get(b"Shading").ok()?;
        d.set("Shading", self.uma_vez(sombra, "sombra", |c, o| c.sombra(o))?);
        if let Some(e) = p.get(b"ExtGState").ok().and_then(|e| self.uma_vez(e, "estado", |c, o| c.estado(o.as_dict().ok()?, recursos))) {
            d.set("ExtGState", e);
        }
        Some(d.into())
    }

    fn sombra(&mut self, o: &Object) -> Option<Object> {
        let s = o.as_dict_ou_fluxo()?;
        let mut d = self.simples(s, &["ShadingType", "Background", "BBox", "AntiAlias", "Coords", "Domain", "Extend", "Matrix", "Decode", "BitsPerCoordinate", "BitsPerComponent", "BitsPerFlag", "VerticesPerRow"]);
        d.set("ColorSpace", self.cor(s.get(b"ColorSpace").ok()?)?);
        if let Ok(f) = s.get(b"Function") {
            d.set("Function", self.funcao(f)?);
        }
        match o {
            Object::Stream(s) => Some(Stream::new(d, aberto(self.de, s)?).into()),
            _ => Some(d.into()),
        }
    }

    fn funcao(&mut self, o: &Object) -> Option<Object> {
        self.uma_vez(o, "funcao", |c, o| match o {
            Object::Name(n) => Some(Object::Name(n.clone())),
            Object::Array(v) => Some(Object::Array(v.iter().map(|f| c.funcao(f)).collect::<Option<_>>()?)),
            _ => {
                let f = o.as_dict_ou_fluxo()?;
                let mut d = c.simples(f, &["FunctionType", "Domain", "Range", "Size", "BitsPerSample", "Order", "Encode", "Decode", "C0", "C1", "N", "Bounds"]);
                if let Ok(varias) = f.get(b"Functions") {
                    d.set("Functions", c.funcao(varias)?);
                }
                match o {
                    Object::Stream(s) => {
                        let conteudo = aberto(c.de, s)?;
                        // A de tipo 4 é um pequeno programa, com lugar para comentários.
                        let programa = matches!(c.de.campo(f, "FunctionType"), Some(Object::Integer(4)));
                        Some(Stream::new(d, if programa { sem_comentarios(&conteudo) } else { conteudo }).into())
                    }
                    _ => Some(d.into()),
                }
            }
        })
    }

    fn cor(&mut self, o: &Object) -> Option<Object> {
        self.uma_vez(o, "cor", |c, o| {
            let v = match o {
                Object::Name(n) if cor_de_sempre(n) => return Some(Object::Name(n.clone())),
                Object::Array(v) => v,
                _ => return None,
            };
            let de = c.de;
            let tipo = de.seguir(v.first()?)?.as_name().ok()?;
            let mut nova = vec![Object::Name(tipo.to_vec())];
            match tipo {
                b"CalGray" | b"CalRGB" | b"Lab" => {
                    nova.push(c.simples(de.seguir(v.get(1)?)?.as_dict().ok()?, &["WhitePoint", "BlackPoint", "Gamma", "Matrix", "Range"]).into());
                }
                b"ICCBased" => {
                    let Object::Stream(s) = de.seguir(v.get(1)?)? else { return None };
                    let mut d = c.simples(&s.dict, &["N", "Range"]);
                    if let Some(outra) = s.dict.get(b"Alternate").ok().and_then(|o| c.cor(o)) {
                        d.set("Alternate", outra);
                    }
                    let perfil = aberto(de, s)?;
                    nova.push(c.por(Stream::new(d, perfil)));
                }
                b"Indexed" | b"I" => {
                    let base = c.cor(v.get(1)?)?;
                    let quantas = de.seguir(v.get(2)?)?.as_i64().ok()?;
                    let mut tabela = match de.seguir(v.get(3)?)? {
                        Object::String(t, _) => t.clone(),
                        Object::Stream(s) => aberto(de, s)?,
                        _ => return None,
                    };
                    // Quatro cores por ponto é o máximo comum; o que passar disso é sobra.
                    tabela.truncate((quantas.clamp(0, 255) as usize + 1) * 32);
                    nova.extend([base, Object::Integer(quantas), Object::String(tabela, StringFormat::Hexadecimal)]);
                }
                b"Separation" | b"DeviceN" => {
                    let nomes = resolvido(de, v.get(1)?, 0);
                    nova.extend([nomes, c.cor(v.get(2)?)?, c.funcao(v.get(3)?)?]);
                }
                b"Pattern" => {
                    if let Some(base) = v.get(1) {
                        nova.push(c.cor(base)?);
                    }
                }
                n if cor_de_sempre(n) => return Some(Object::Name(n.to_vec())),
                _ => return None,
            }
            Some(Object::Array(nova))
        })
    }

    fn letra(&mut self, f: &Dictionary, recursos: &Dictionary) -> Option<Object> {
        let de = self.de;
        let mut d = self.simples(f, &["Subtype", "BaseFont", "FirstChar", "LastChar", "Widths", "FontBBox", "FontMatrix"]);
        d.set("Type", Object::Name(b"Font".to_vec()));
        let tipo = nome(de, f, "Subtype");
        let largo = if tipo == b"Type0" { 2 } else { 1 };
        match de.campo(f, "Encoding") {
            Some(Object::Name(n)) => d.set("Encoding", Object::Name(n.clone())),
            Some(Object::Dictionary(e)) => d.set("Encoding", self.simples(e, &["Type", "BaseEncoding", "Differences"])),
            Some(Object::Stream(s)) => {
                let mut e = self.simples(&s.dict, &["Type", "CMapName", "WMode"]);
                if let Some(conjunto) = self.conjunto(&s.dict) {
                    e.set("CIDSystemInfo", conjunto);
                }
                let conteudo = sem_comentarios(&aberto(de, s)?);
                d.set("Encoding", self.por(Stream::new(e, conteudo)));
            }
            _ => {}
        }
        match de.campo(f, "ToUnicode") {
            Some(Object::Name(n)) => d.set("ToUnicode", Object::Name(n.clone())),
            Some(Object::Stream(s)) => {
                if let Some(conteudo) = aberto(de, s) {
                    let mapa = Mapa::ler(&conteudo);
                    let escrita = match mapa.largo {
                        _ if mapa.usa_outra => sem_comentarios(&conteudo),
                        Some(largo) => mapa.escrever_letras(largo),
                        None => mapa.escrever_letras(largo),
                    };
                    d.set("ToUnicode", self.por(Stream::new(Dictionary::new(), escrita)));
                }
            }
            _ => {}
        }
        if let Some(Object::Dictionary(m)) = de.campo(f, "FontDescriptor") {
            d.set("FontDescriptor", self.medidas(m));
        }
        if tipo == b"Type0" {
            let filha = lista(de, f, "DescendantFonts").next()?.as_dict().ok()?;
            let mut nova = self.simples(filha, &["Type", "Subtype", "BaseFont", "DW", "W", "DW2", "W2"]);
            if let Some(conjunto) = self.conjunto(filha) {
                nova.set("CIDSystemInfo", conjunto);
            }
            match de.campo(filha, "CIDToGIDMap") {
                Some(Object::Stream(s)) => {
                    let mapa = aberto(de, s)?;
                    nova.set("CIDToGIDMap", self.por(Stream::new(Dictionary::new(), mapa)));
                }
                Some(Object::Name(n)) => nova.set("CIDToGIDMap", Object::Name(n.clone())),
                _ => {}
            }
            if let Some(Object::Dictionary(m)) = de.campo(filha, "FontDescriptor") {
                nova.set("FontDescriptor", self.medidas(m));
            }
            d.set("DescendantFonts", Object::Array(vec![nova.into()]));
        }
        if tipo == b"Type3" {
            let mut novos = Recursos::default();
            let recursos = de.dicionario(f, "Resources").unwrap_or(recursos);
            let mut desenhos = Dictionary::new();
            for (letra, o) in de.dicionario(f, "CharProcs")?.iter() {
                let Some(Object::Stream(s)) = de.seguir(o) else { continue };
                let bruto = aberto(de, s)?;
                let desenho = self.desenho(&bruto, recursos, &mut novos);
                desenhos.set(letra.clone(), self.por(Stream::new(Dictionary::new(), desenho)));
            }
            d.set("CharProcs", desenhos);
            d.set("Resources", novos.escritos());
        }
        Some(d.into())
    }

    /// De que coleção de desenhos os números de uma letra são ("Adobe-Japan1"…).
    fn conjunto(&self, d: &Dictionary) -> Option<Dictionary> {
        let c = self.de.dicionario(d, "CIDSystemInfo")?;
        let mut novo = self.simples(c, &["Supplement"]);
        for chave in ["Registry", "Ordering"] {
            let texto = self.de.campo(c, chave).and_then(|o| o.as_str().ok()).filter(|t| [&b"Adobe"[..], b"Identity", b"UCS", b"Japan1", b"GB1", b"CNS1", b"Korea1", b"KR"].contains(t));
            novo.set(chave, Object::string_literal(texto.unwrap_or(if chave == "Registry" { b"Adobe" } else { b"Identity" })));
        }
        Some(novo)
    }

    fn medidas(&mut self, m: &Dictionary) -> Object {
        let de = self.de;
        let mut d = self.simples(m, &["Type", "FontName", "FontStretch", "FontWeight", "Flags", "FontBBox", "ItalicAngle", "Ascent", "Descent", "Leading", "CapHeight", "XHeight", "StemV", "StemH", "AvgWidth", "MaxWidth", "MissingWidth"]);
        for chave in ["FontFile", "FontFile2", "FontFile3"] {
            let Some(o) = m.get(chave.as_bytes()).ok() else { continue };
            let arquivo = self.uma_vez(o, "arquivo", |c, o| {
                let s = o.as_stream().ok()?;
                let conteudo = aberto(c.de, s)?;
                Some(Stream::new(c.simples(&s.dict, &["Subtype", "Length1", "Length2", "Length3"]), conteudo).into())
            });
            match arquivo {
                Some(a) => d.set(chave, self.com_numero(a)),
                None => self.duvida |= de.seguir(o).is_some(),
            }
        }
        self.por(d)
    }

    fn camada_escondida(&self, o: &Object) -> bool {
        let de = self.de;
        if o.as_reference().is_ok_and(|id| self.escondidas.contains(&id)) {
            return true;
        }
        let Some(d) = de.seguir(o).and_then(|o| o.as_dict().ok()).filter(|d| nome(de, d, "Type") == b"OCMD") else { return false };
        let quais: Vec<bool> = match d.get(b"OCGs").ok() {
            Some(o @ Object::Reference(id)) => match de.seguir(o) {
                Some(Object::Array(v)) => v.iter().filter_map(|o| o.as_reference().ok()).map(|id| self.escondidas.contains(&id)).collect(),
                _ => vec![self.escondidas.contains(id)],
            },
            Some(Object::Array(v)) => v.iter().filter_map(|o| o.as_reference().ok()).map(|id| self.escondidas.contains(&id)).collect(),
            _ => Vec::new(),
        };
        if quais.is_empty() {
            return false;
        }
        !match nome(de, d, "P") {
            b"AllOn" => quais.iter().all(|e| !e),
            b"AnyOff" => quais.contains(&true),
            b"AllOff" => quais.iter().all(|e| *e),
            _ => quais.contains(&false),
        }
    }

    fn esconde(&self, c: &Comando, recursos: &Dictionary) -> bool {
        let [Valor::Nome(marca), Valor::Nome(qual)] = &c.valores[..] else { return false };
        marca == b"OC" && self.de.dicionario(recursos, "Properties").and_then(|p| p.get(qual).ok()).is_some_and(|o| self.camada_escondida(o))
    }

    /// O que se vê da anotação ou do campo, desenhado na página.
    fn achatar(&mut self, a: &Dictionary, novos: &mut Recursos, saida: &mut Vec<u8>) {
        const ESCONDIDA: i64 = 1 << 1;
        const NAO_NA_TELA: i64 = 1 << 5;
        let de = self.de;
        let marcas = de.campo(a, "F").and_then(|f| f.as_i64().ok()).unwrap_or(0);
        let tipo = nome(de, a, "Subtype");
        // O balão de um comentário e o clipe de um anexo não são da página.
        if marcas & (ESCONDIDA | NAO_NA_TELA) != 0 || matches!(tipo, b"Popup" | b"Text" | b"FileAttachment" | b"Sound") || a.get(b"OC").is_ok_and(|c| self.camada_escondida(c)) {
            return;
        }
        let Some(desenhos) = de.dicionario(a, "AP") else { return };
        let Ok(o) = desenhos.get(b"N") else { return };
        let o = match de.seguir(o) {
            Some(Object::Dictionary(estados)) => {
                // O PDFium escreve o estado como texto, e não como nome, nos campos a que ele dá o desenho.
                let estado = match de.campo(a, "AS") {
                    Some(Object::Name(n) | Object::String(n, _)) => &n[..],
                    _ => b"Off",
                };
                let Ok(o) = estados.get(estado) else { return };
                o
            }
            Some(_) => o,
            None => return,
        };
        let Some(Object::Stream(s)) = de.seguir(o) else { return };
        let (caixa, lugar) = (numeros(de, s.dict.get(b"BBox").ok()), numeros(de, a.get(b"Rect").ok()));
        let (&[x1, y1, x2, y2], &[a1, b1, a2, b2]) = (&caixa[..], &lugar[..]) else { return };
        let m = matriz(de, &s.dict);
        let girada = Caixa::de(Caixa { x1, y1, x2, y2 }.cantos().map(|p| m.ponto(p))).expect("tem quatro cantos");
        let lugar = Caixa { x1: a1.min(a2), y1: b1.min(b2), x2: a1.max(a2), y2: b1.max(b2) };
        let (l, h) = (girada.x2 - girada.x1, girada.y2 - girada.y1);
        if l <= 0.0 || h <= 0.0 {
            return;
        }
        let (x, y) = ((lugar.x2 - lugar.x1) / l, (lugar.y2 - lugar.y1) / h);
        // Uma forma sem o tipo escrito ainda é uma forma.
        let mut forma = s.clone();
        forma.dict.set("Subtype", Object::Name(b"Form".to_vec()));
        let nova = self.forma(&forma, &Dictionary::new());
        let Some(nova) = nova.map(|n| self.por(n)) else { return };
        saida.extend_from_slice(b"q\n");
        for n in [x, 0.0, 0.0, y, lugar.x1 - girada.x1 * x, lugar.y1 - girada.y1 * y] {
            escrever_numero(n, saida);
            saida.push(b' ');
        }
        saida.extend_from_slice(b"cm\n");
        escrever_nome(&novos.por("XObject", nova), saida);
        saida.extend_from_slice(b" Do\nQ\n");
    }

    fn link(&mut self, a: &Dictionary, ids: &[ObjectId]) -> Option<Link> {
        let de = self.de;
        let &[x1, y1, x2, y2] = &numeros(de, a.get(b"Rect").ok())[..] else { return None };
        let mut d = self.simples(a, &["Rect", "Border", "C", "H", "QuadPoints", "F"]);
        if let Some(b) = de.dicionario(a, "BS") {
            d.set("BS", self.simples(b, &["W", "S", "D"]));
        }
        d.set("Type", Object::Name(b"Annot".to_vec()));
        d.set("Subtype", Object::Name(b"Link".to_vec()));
        let alvo = self.alvo(a, ids)?;
        let endereco = alvo.endereco.clone();
        alvo.por_em(&mut d);
        Some(Link { caixa: crate::Quadro { x1, y1, x2, y2 }.into(), endereco, escrito: d })
    }

    fn sumario(&self, catalogo: &Dictionary, ids: &[ObjectId]) -> Vec<Titulo> {
        const DEMAIS: usize = 50_000;
        let de = self.de;
        let mut titulos = Vec::new();
        let mut vistos = HashSet::new();
        // De cada nível aberto, o item seguinte.
        let mut por_ver = vec![de.dicionario(catalogo, "Outlines").and_then(|o| o.get(b"First").ok())];
        while let Some(o) = por_ver.pop() {
            let Some(o) = o else { continue };
            if o.as_reference().is_ok_and(|id| !vistos.insert(id)) || titulos.len() >= DEMAIS {
                continue;
            }
            let Some(d) = de.seguir(o).and_then(|o| o.as_dict().ok()) else { continue };
            let nivel = por_ver.len();
            let escrito = match de.campo(d, "Title") {
                Some(Object::String(t, _)) => texto(t),
                _ => String::new(),
            };
            let alvo = self.alvo(d, ids).unwrap_or_default();
            let endereco = alvo.endereco.clone();
            let mut novo = self.simples(d, &["C", "F"]);
            alvo.por_em(&mut novo);
            let aberto = matches!(de.campo(d, "Count"), Some(Object::Integer(n)) if *n > 0);
            titulos.push(Titulo { nivel, aberto, texto: escrito, endereco, escrito: novo });
            por_ver.push(d.get(b"Next").ok());
            if por_ver.len() < 64 {
                if let Ok(filho) = d.get(b"First") {
                    por_ver.push(Some(filho));
                }
            }
        }
        titulos
    }

    fn rotulos(&self, catalogo: &Dictionary) -> Vec<(i64, Dictionary, String)> {
        let Ok(raiz) = catalogo.get(b"PageLabels") else { return Vec::new() };
        folhas(self.de, raiz, "Nums").into_iter().filter_map(|(n, o)| {
            let d = self.de.seguir(o)?.as_dict().ok()?;
            let comeco = match self.de.campo(d, "P") {
                Some(Object::String(t, _)) => texto(t),
                _ => String::new(),
            };
            Some((n.as_i64().ok()?, self.simples(d, &["S", "St"]), comeco))
        }).collect()
    }

    /// Para onde um link ou um item do sumário leva. Só o que a pessoa vê acontecer: outra página ou um endereço.
    fn alvo(&self, d: &Dictionary, ids: &[ObjectId]) -> Option<Alvo> {
        let de = self.de;
        if let Some(destino) = d.get(b"Dest").ok().and_then(|o| self.destino(o, ids)) {
            return Some(Alvo { destino: Some(destino), endereco: None });
        }
        let acao = de.dicionario(d, "A")?;
        match nome(de, acao, "S") {
            b"GoTo" => Some(Alvo { destino: Some(self.destino(acao.get(b"D").ok()?, ids)?), endereco: None }),
            b"URI" => match de.campo(acao, "URI")? {
                Object::String(endereco, _) => Some(Alvo { destino: None, endereco: Some(endereco.clone()) }),
                _ => None,
            },
            _ => None,
        }
    }

    fn destino(&self, o: &Object, ids: &[ObjectId]) -> Option<Object> {
        let de = self.de;
        let mut o = o;
        for _ in 0..8 {
            match de.seguir(o)? {
                Object::Name(nome) | Object::String(nome, _) => o = self.destinos.get(nome)?,
                Object::Dictionary(d) => o = d.get(b"D").ok()?,
                Object::Array(v) => {
                    let indice = match v.first()? {
                        Object::Reference(id) => de.paginas().iter().position(|p| p == id)?,
                        Object::Integer(n) => usize::try_from(*n).ok()?,
                        _ => return None,
                    };
                    let simples = |o: &Object| match de.seguir(o) {
                        Some(Object::Name(n)) if [&b"XYZ"[..], b"Fit", b"FitH", b"FitV", b"FitR", b"FitB", b"FitBH", b"FitBV"].contains(&&n[..]) => Object::Name(n.clone()),
                        Some(o @ (Object::Integer(_) | Object::Real(_))) => o.clone(),
                        _ => Object::Null,
                    };
                    return Some(Object::Array(std::iter::once(Object::Reference(*ids.get(indice)?)).chain(v[1..].iter().take(5).map(simples)).collect()));
                }
                _ => return None,
            }
        }
        None
    }
}

#[derive(Debug, Clone, Default)]
pub struct Alvo {
    pub destino: Option<Object>,
    pub endereco: Option<Vec<u8>>,
}

impl Alvo {
    pub fn por_em(self, d: &mut Dictionary) {
        if let Some(destino) = self.destino {
            d.set("Dest", destino);
        }
        if let Some(endereco) = self.endereco {
            let mut acao = Dictionary::new();
            acao.set("S", Object::Name(b"URI".to_vec()));
            acao.set("URI", Object::String(endereco, StringFormat::Literal));
            d.set("A", acao);
        }
    }
}

fn cor_de_sempre(n: &[u8]) -> bool {
    matches!(n, b"DeviceGray" | b"DeviceRGB" | b"DeviceCMYK" | b"Pattern" | b"G" | b"RGB" | b"CMYK" | b"CalGray" | b"CalRGB" | b"CalCMYK")
}

fn sem_comentarios(b: &[u8]) -> Vec<u8> {
    let (mut saida, mut i, mut fundo) = (Vec::with_capacity(b.len()), 0, 0usize);
    while i < b.len() {
        match b[i] {
            b'\\' if fundo > 0 => {
                saida.push(b[i]);
                i += 1;
                saida.extend(b.get(i));
            }
            b'%' if fundo == 0 => {
                i += b[i..].iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(b.len() - i);
                continue;
            }
            c => {
                match c {
                    b'(' => fundo += 1,
                    b')' => fundo = fundo.saturating_sub(1),
                    _ => {}
                }
                saida.push(c);
            }
        }
        i += 1;
    }
    saida
}

/// As camadas que o PDF manda começar escondidas.
fn camadas_escondidas(de: &Inteiro, catalogo: &Dictionary) -> HashSet<ObjectId> {
    let Some(camadas) = de.dicionario(catalogo, "OCProperties") else { return HashSet::new() };
    let ids = |d: &Dictionary, chave: &str| -> Vec<ObjectId> {
        match de.campo(d, chave) {
            Some(Object::Array(v)) => v.iter().filter_map(|o| o.as_reference().ok()).collect(),
            _ => Vec::new(),
        }
    };
    let Some(como) = de.dicionario(camadas, "D") else { return HashSet::new() };
    let mut escondidas: HashSet<ObjectId> = HashSet::new();
    if nome(de, como, "BaseState") == b"OFF" {
        escondidas.extend(ids(camadas, "OCGs"));
        for id in ids(como, "ON") {
            escondidas.remove(&id);
        }
    }
    escondidas.extend(ids(como, "OFF"));
    escondidas
}
