//! Os campos de formulário: o que o PDF tem para preencher (aqui), a gravação do que a pessoa preencheu (`preencher.rs`) e
//! o desenho novo de cada campo (`desenho.rs`).
//!
//! No PDF, os campos formam uma árvore à parte: o valor mora no campo, e cada lugar em que ele aparece é uma anotação
//! numa página. O mesmo campo pode aparecer em várias páginas, e o que um campo não diz se herda de quem está acima dele.
//!
//! O que não se entende não vai para a interface, e continua na imagem da página como está: botões, campos escondidos,
//! assinaturas já feitas e valores guardados de um jeito incomum.

mod desenho;
mod larguras;
mod letras;
mod preencher;

pub use preencher::{preencher, valor_certo, SO_MUDA};

use crate::documento::Documento;
use crate::folha::Folha;
use crate::ler::{self, texto, texto_de};
use crate::Quadro;
use lopdf::{Dictionary, Object, ObjectId};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Um campo, na forma do contrato (src/contratos/formulario.ts).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Campo {
    /// O nome inteiro dele no PDF, que não se repete; se não tem nenhum, o número.
    pub id: String,
    /// O que o PDF diz que ele é, para quem lê.
    pub nome: String,
    pub tipo: TipoDeCampo,
    /// O texto, a opção escolhida ou as escolhidas. Nenhum, quando está vazio.
    pub valor: Vec<String>,
    pub so_leitura: bool,
    /// Quantas letras cabem nele.
    pub limite: Option<u32>,
    /// Cada letra vai numa casa; são `limite` casas.
    pub casas: bool,
    pub senha: bool,
    /// Numa lista, dá para escolher mais de uma.
    pub varias: bool,
    /// A opção escolhida se desmarca com outro clique.
    pub desmarca: bool,
    /// Na escolha, também se pode escrever o que não está na lista.
    pub escreve: bool,
    pub opcoes: Vec<Opcao>,
    pub lugares: Vec<LugarDoCampo>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoDeCampo {
    /// Uma linha.
    Texto,
    /// Várias linhas.
    Linhas,
    /// Uma caixa de marcar.
    Marcar,
    /// Bolinhas de que só uma fica escolhida.
    Opcoes,
    /// Uma lista que se abre.
    Escolha,
    /// Uma lista sempre à vista.
    Lista,
    /// Um lugar para assinar, ainda vazio.
    Assinatura,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Opcao {
    pub valor: String,
    pub nome: String,
}

/// Onde o campo aparece.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LugarDoCampo {
    pub pagina: u32,
    pub quadro: Quadro,
    /// O nome que o PDF.js dá a ele, para a tela não o desenhar duas vezes.
    pub no_pdf_js: String,
    /// A vez dele quando se anda com a tecla Tab, contando o PDF inteiro.
    pub ordem: u32,
    /// Quanto o que se escreve nele está deitado na página sem giro, no sentido contrário ao do relógio.
    pub giro: u16,
    /// O tamanho da letra, em pontos; zero, se é o que couber.
    pub letra: f64,
    pub alinhar: Alinhar,
    /// O valor que o campo ganha quando se marca este lugar. Só nas caixas e nas opções.
    pub estado: Option<String>,
    /// O que o PDF diz desta opção, se diz.
    pub nome: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Alinhar {
    Inicio,
    Meio,
    Fim,
}

/// O formulário de um PDF.
pub struct Formulario {
    pub achados: Vec<Achado>,
    /// Algum campo faz conta por JavaScript, que aqui não roda.
    pub contas: bool,
    /// Algum campo confere ou arruma o que se escreve nele, também por JavaScript.
    pub mascaras: bool,
    /// Tem também a versão XFA, da Adobe.
    pub xfa: bool,
}

#[derive(Clone)]
pub struct Achado {
    pub campo: Campo,
    /// Onde o valor mora. São mais de um quando o PDF repete o campo em vez de repetir só o lugar.
    pub nos: Vec<ObjectId>,
    pub widgets: Vec<Widget>,
}

#[derive(Clone)]
pub struct Widget {
    pub objeto: ObjectId,
    /// A página, a partir de zero, e a posição na lista dela.
    pub indice: usize,
    pub posicao: usize,
    /// O nome do desenho "marcado", como está escrito no PDF. Sem ele, o desenho ainda se há de fazer.
    pub estado: Option<Vec<u8>>,
}

const FUNDO: usize = 64;

const SO_LEITURA: i64 = 1;
const VARIAS_LINHAS: i64 = 1 << 12;
const SENHA: i64 = 1 << 13;
const NAO_DESMARCA: i64 = 1 << 14;
const BOLINHAS: i64 = 1 << 15;
const BOTAO: i64 = 1 << 16;
const SE_ABRE: i64 = 1 << 17;
const SE_ESCREVE: i64 = 1 << 18;
const ARQUIVO: i64 = 1 << 20;
const VARIAS: i64 = 1 << 21;
const CASAS: i64 = 1 << 24;

const ESCONDIDO: i64 = 2 + 32; // Hidden e NoView

/// Do lugar na página até a raiz da árvore.
fn linhagem<'d>(doc: &'d Documento, id: ObjectId) -> Vec<(ObjectId, &'d Dictionary)> {
    let mut v: Vec<(ObjectId, &Dictionary)> = Vec::new();
    let mut proximo = Some(id);
    while let Some(id) = proximo.filter(|id| v.len() < FUNDO && !v.iter().any(|(x, _)| x == id)) {
        let Some(Object::Dictionary(d)) = doc.objeto(id) else { break };
        v.push((id, d));
        proximo = d.get(b"Parent").and_then(Object::as_reference).ok();
    }
    v
}

/// O que o campo diz ou herda.
fn herdado<'d>(doc: &'d Documento, linhagem: &[(ObjectId, &'d Dictionary)], chave: &str) -> Option<&'d Object> {
    linhagem.iter().find_map(|(_, d)| doc.campo(d, chave))
}

pub fn do_catalogo<'d>(doc: &'d Documento) -> Option<&'d Dictionary> {
    doc.campo(doc.catalogo()?, "AcroForm").and_then(|f| doc.dicionario(f))
}

fn inteiro(o: Option<&Object>) -> Option<i64> {
    o.and_then(|o| o.as_i64().ok())
}

/// Um nome do PDF (`/Sim`) como texto. Cada programa escreve os acentos de um jeito.
fn de_nome(bytes: &[u8]) -> String {
    std::str::from_utf8(bytes).map_or_else(|_| bytes.iter().map(|b| *b as char).collect(), str::to_string)
}

pub fn ler(doc: &Documento) -> Formulario {
    let geral = do_catalogo(doc);
    let mut formulario = Formulario {
        achados: Vec::new(),
        contas: geral.and_then(|f| doc.campo(f, "CO")).is_some_and(|co| matches!(co, Object::Array(v) if !v.is_empty())),
        mascaras: false,
        xfa: geral.is_some_and(|f| doc.campo(f, "XFA").is_some()),
    };
    let trancados = Trancados::ler(doc);
    let mut por_id: HashMap<String, usize> = HashMap::new();
    let mut vistos = HashSet::new();
    let mut ordem = 0;
    for indice in 0..doc.paginas().len() {
        for (posicao, objeto) in na_ordem(doc, indice) {
            if !vistos.insert(objeto) {
                continue;
            }
            let linhagem = linhagem(doc, objeto);
            for (_, d) in &linhagem {
                formulario.contas |= tem_script(doc, d, &["C"]);
                formulario.mascaras |= tem_script(doc, d, &["K", "F", "V"]);
            }
            let Some((mut campo, no, estado)) = entender(doc, geral, &linhagem) else { continue };
            campo.so_leitura |= trancados.tranca(&campo.id);
            let lugar = &mut campo.lugares[0];
            lugar.pagina = indice as u32 + 1;
            lugar.ordem = ordem;
            ordem += 1;
            let widget = Widget { objeto, indice, posicao, estado };
            let Some(&i) = por_id.get(&campo.id) else {
                por_id.insert(campo.id.clone(), formulario.achados.len());
                formulario.achados.push(Achado { campo, nos: vec![no], widgets: vec![widget] });
                continue;
            };
            juntar(&mut formulario.achados[i], campo, no, widget);
        }
    }
    for a in &mut formulario.achados {
        dar_nome_aos_estados(a);
    }
    formulario
}

/// Outro lugar de um campo que já se achou. Dois campos com o mesmo nome também são um só, para todos os leitores.
fn juntar(ja: &mut Achado, mut campo: Campo, no: ObjectId, widget: Widget) {
    // Com o mesmo nome e de outro tipo, é um PDF mal montado: este fica como está na página.
    if ja.campo.tipo != campo.tipo {
        return;
    }
    ja.campo.so_leitura &= campo.so_leitura;
    if ja.campo.valor.is_empty() {
        ja.campo.valor = std::mem::take(&mut campo.valor);
    }
    ja.campo.lugares.append(&mut campo.lugares);
    ja.widgets.push(widget);
    if !ja.nos.contains(&no) {
        ja.nos.push(no);
    }
}

/// O campo de que este lugar faz parte, com um lugar só; o objeto em que o valor mora; e o nome do desenho "marcado".
fn entender(doc: &Documento, geral: Option<&Dictionary>, linhagem: &[(ObjectId, &Dictionary)]) -> Option<(Campo, ObjectId, Option<Vec<u8>>)> {
    let &(objeto, d) = linhagem.first()?;
    if inteiro(doc.campo(d, "F")).unwrap_or(0) & ESCONDIDO != 0 || d.has(b"OC") {
        return None;
    }
    let quadro = ler::um_quadro(doc, doc.campo(d, "Rect"))?;
    let bandeiras = inteiro(herdado(doc, linhagem, "Ff")).unwrap_or(0);
    let tem = |b: i64| bandeiras & b != 0;
    let tipo = match herdado(doc, linhagem, "FT")?.as_name().ok()? {
        b"Tx" if tem(ARQUIVO) => return None,
        b"Tx" if tem(VARIAS_LINHAS) => TipoDeCampo::Linhas,
        b"Tx" => TipoDeCampo::Texto,
        b"Btn" if tem(BOTAO) => return None,
        b"Btn" if tem(BOLINHAS) => TipoDeCampo::Opcoes,
        b"Btn" => TipoDeCampo::Marcar,
        b"Ch" if tem(SE_ABRE) => TipoDeCampo::Escolha,
        b"Ch" => TipoDeCampo::Lista,
        b"Sig" => TipoDeCampo::Assinatura,
        _ => return None,
    };

    // O campo é quem tem o nome; abaixo dele, só há lugares.
    let i = linhagem.iter().position(|(_, d)| d.has(b"T")).unwrap_or(0);
    let (no, do_campo) = linhagem[i];
    let partes: Vec<String> = linhagem[i..].iter().rev().map(|(_, d)| texto(doc, d, "T")).filter(|t| !t.is_empty()).collect();
    let inteiro_ = partes.join(".");
    let dito = linhagem[i..].iter().map(|(_, d)| texto(doc, d, "TU")).find(|t| !t.trim().is_empty());
    let do_lugar = (i > 0).then(|| texto(doc, d, "TU")).filter(|t| !t.trim().is_empty());

    let opcoes = opcoes(doc, herdado(doc, linhagem, "Opt"));
    let (estado, valor) = match tipo {
        TipoDeCampo::Marcar | TipoDeCampo::Opcoes => {
            let estado = estado_marcado(doc, d);
            (estado.clone(), o_que_esta_marcado(doc, linhagem, d, estado.as_deref()))
        }
        TipoDeCampo::Assinatura if herdado(doc, linhagem, "V").is_some() => return None,
        TipoDeCampo::Assinatura => (None, Vec::new()),
        TipoDeCampo::Escolha | TipoDeCampo::Lista => (None, escolhidas(doc, linhagem, &opcoes)?),
        TipoDeCampo::Texto | TipoDeCampo::Linhas => {
            let escrito = match herdado(doc, linhagem, "V") {
                None => String::new(),
                Some(v @ Object::String(..)) => texto_de(doc, v),
                Some(_) => return None,
            };
            (None, Some(escrito).filter(|t| !t.is_empty()).into_iter().collect())
        }
    };

    let de_marcar = matches!(tipo, TipoDeCampo::Marcar | TipoDeCampo::Opcoes);
    let limite = inteiro(herdado(doc, linhagem, "MaxLen")).filter(|n| (1..=100_000).contains(n) && tipo_de_texto(tipo)).map(|n| n as u32);
    let senha = tipo_de_texto(tipo) && tem(SENHA);
    let da = letras::Da::ler(doc, linhagem.iter().map(|(_, d)| *d).chain(geral));
    let alinhar = match inteiro(herdado(doc, linhagem, "Q").or_else(|| doc.campo(geral?, "Q"))) {
        Some(1) => Alinhar::Meio,
        Some(2) => Alinhar::Fim,
        _ => Alinhar::Inicio,
    };
    // Nas opções, a lista guarda o que cada bolinha quer dizer, na ordem dos lugares.
    let da_opcao = || {
        let Some(Object::Array(filhos)) = doc.campo(do_campo, "Kids") else { return None };
        let qual = filhos.iter().position(|k| k.as_reference().is_ok_and(|k| k == objeto))?;
        opcoes.get(qual).map(|o| o.nome.clone())
    };
    let lugar = LugarDoCampo {
        pagina: 0,
        quadro,
        no_pdf_js: if objeto.1 == 0 { format!("{}R", objeto.0) } else { format!("{}R{}", objeto.0, objeto.1) },
        ordem: 0,
        giro: desenho::giro(doc, d),
        letra: da.tamanho,
        alinhar,
        estado: estado.as_deref().map(de_nome),
        nome: if de_marcar { do_lugar.or_else(da_opcao) } else { None },
    };
    let campo = Campo {
        id: if inteiro_.is_empty() { format!("#{}-{}", no.0, no.1) } else { inteiro_ },
        nome: dito.or_else(|| partes.last().cloned()).unwrap_or_default(),
        tipo,
        valor,
        so_leitura: tem(SO_LEITURA),
        limite,
        casas: tipo == TipoDeCampo::Texto && tem(CASAS) && limite.is_some() && !senha,
        senha,
        varias: tipo == TipoDeCampo::Lista && tem(VARIAS),
        desmarca: tipo == TipoDeCampo::Opcoes && !tem(NAO_DESMARCA),
        escreve: tipo == TipoDeCampo::Escolha && tem(SE_ESCREVE),
        opcoes: if de_marcar { Vec::new() } else { opcoes },
        lugares: vec![lugar],
    };
    Some((campo, no, estado))
}

fn tipo_de_texto(tipo: TipoDeCampo) -> bool {
    matches!(tipo, TipoDeCampo::Texto | TipoDeCampo::Linhas)
}

/// Cada opção é um texto, ou dois: o que se guarda e o que se mostra.
fn opcoes(doc: &Documento, o: Option<&Object>) -> Vec<Opcao> {
    let Some(Object::Array(v)) = o else { return Vec::new() };
    v.iter()
        .filter_map(|item| match doc.seguir(item)? {
            Object::Array(par) => {
                let valor = texto_de(doc, par.first()?);
                Some(Opcao { nome: par.get(1).map_or_else(|| valor.clone(), |n| texto_de(doc, n)), valor })
            }
            so => Some(texto_de(doc, so)).map(|t| Opcao { valor: t.clone(), nome: t }),
        })
        .collect()
}

/// O que está escolhido numa lista. `None` se está guardado de um jeito que não se entende.
fn escolhidas(doc: &Documento, linhagem: &[(ObjectId, &Dictionary)], opcoes: &[Opcao]) -> Option<Vec<String>> {
    // Alguns programas guardam o que se mostra em vez do valor.
    let da_lista = |t: String| {
        let achada = opcoes.iter().find(|o| o.valor == t).or_else(|| opcoes.iter().find(|o| o.nome == t));
        achada.map_or(t, |o| o.valor.clone())
    };
    let escritas: Vec<String> = match herdado(doc, linhagem, "V") {
        None => {
            let Some(Object::Array(quais)) = herdado(doc, linhagem, "I") else { return Some(Vec::new()) };
            quais.iter().filter_map(|i| opcoes.get(usize::try_from(inteiro(doc.seguir(i))?).ok()?)).map(|o| o.valor.clone()).collect()
        }
        Some(v @ Object::String(..)) => vec![texto_de(doc, v)],
        Some(Object::Array(v)) => v.iter().map(|o| texto_de(doc, o)).collect(),
        Some(_) => return None,
    };
    Some(escritas.into_iter().filter(|t| !t.is_empty()).map(da_lista).collect())
}

/// O nome do desenho que não é o "desligado".
fn estado_marcado(doc: &Documento, d: &Dictionary) -> Option<Vec<u8>> {
    let ap = doc.campo(d, "AP").and_then(|ap| doc.dicionario(ap))?;
    ["N", "D"].iter().find_map(|chave| match doc.campo(ap, chave) {
        Some(Object::Dictionary(desenhos)) => desenhos.iter().map(|(nome, _)| nome).find(|nome| *nome != b"Off").cloned(),
        _ => None,
    })
}

/// Vale o que se vê (`AS`). Sem isso, o valor do campo.
fn o_que_esta_marcado(doc: &Documento, linhagem: &[(ObjectId, &Dictionary)], d: &Dictionary, estado: Option<&[u8]>) -> Vec<String> {
    let Some(estado) = estado else { return Vec::new() };
    let nome = match (doc.campo(d, "AS"), herdado(doc, linhagem, "V")) {
        (Some(Object::Name(n)), _) | (None, Some(Object::Name(n))) => n.clone(),
        (None, Some(v @ Object::String(..))) => texto_de(doc, v).into_bytes(),
        _ => return Vec::new(),
    };
    if nome == estado { vec![de_nome(estado)] } else { Vec::new() }
}

/// Os lugares que não têm o desenho "marcado" ainda não têm nome para ele: ganham um, sem repetir.
fn dar_nome_aos_estados(a: &mut Achado) {
    if !matches!(a.campo.tipo, TipoDeCampo::Marcar | TipoDeCampo::Opcoes) {
        return;
    }
    let usados: HashSet<String> = a.campo.lugares.iter().filter_map(|l| l.estado.clone()).collect();
    let mut livres = (1..).map(|n| format!("Opcao{n}")).filter(|n| !usados.contains(n));
    let da_caixa = usados.iter().next().cloned().unwrap_or_else(|| "Sim".into());
    for l in a.campo.lugares.iter_mut().filter(|l| l.estado.is_none()) {
        // Os lugares de uma mesma caixa se marcam juntos; as bolinhas, uma de cada vez.
        l.estado = if a.campo.tipo == TipoDeCampo::Marcar { Some(da_caixa.clone()) } else { livres.next() };
    }
}

fn tem_script(doc: &Documento, d: &Dictionary, quais: &[&str]) -> bool {
    let Some(acoes) = doc.campo(d, "AA").and_then(|a| doc.dicionario(a)) else { return false };
    quais.iter().any(|q| {
        let acao = doc.campo(acoes, q).and_then(|a| doc.dicionario(a));
        acao.is_some_and(|a| matches!(doc.campo(a, "S"), Some(Object::Name(n)) if n == b"JavaScript"))
    })
}

/// Procura uma conta escrita na parte XFA. Lê o arquivo de novo, porque o `Documento` não guarda o conteúdo dos pedaços
/// grandes; só para os poucos PDFs que têm essa parte.
pub fn a_xfa_faz_contas(bytes: &[u8], senha: &str) -> bool {
    const MAIOR: usize = 100 << 20;
    if bytes.len() > MAIOR {
        return false;
    }
    let Ok(doc) = Documento::inteiro(bytes, senha, false) else { return false };
    let pedacos = match do_catalogo(&doc).and_then(|f| doc.campo(f, "XFA")) {
        Some(Object::Array(v)) => v.iter().filter_map(|o| doc.seguir(o)).collect(),
        Some(so) => vec![so],
        None => Vec::new(),
    };
    pedacos.into_iter().any(|o| match o {
        Object::Stream(s) => {
            let xml = s.decompressed_content_with_limit(MAIOR).unwrap_or_else(|_| s.content.clone());
            xml.windows(10).any(|j| j == b"<calculate")
        }
        _ => false,
    })
}

/// Os campos da página na ordem em que a tecla Tab passa por eles, com a posição de cada um na lista de anotações.
fn na_ordem(doc: &Documento, indice: usize) -> Vec<(usize, ObjectId)> {
    let widget = |id: &ObjectId| {
        let subtipo = doc.objeto(*id).and_then(|o| doc.dicionario(o)).and_then(|d| doc.campo(d, "Subtype"));
        matches!(subtipo, Some(Object::Name(n)) if n == b"Widget")
    };
    let lista = ler::lista_da_pagina(doc, indice);
    let mut v: Vec<(usize, ObjectId)> = lista.iter().enumerate().filter_map(|(i, o)| Some((i, o.as_reference().ok()?))).filter(|(_, id)| widget(id)).collect();
    let Some(pagina) = doc.pagina(indice).filter(|_| !v.is_empty()) else { return v };
    let lugar = |id: ObjectId| {
        let q = doc.objeto(id).and_then(|o| doc.dicionario(o)).and_then(|d| ler::um_quadro(doc, doc.campo(d, "Rect")));
        q.map_or([0.0; 4], |q| Folha::de(doc, pagina).como_se_ve(&q))
    };
    match doc.campo(pagina, "Tabs") {
        // Por linhas ou por colunas: quem começa antes de a primeira da fila acabar é da mesma fila.
        Some(Object::Name(n)) if n == b"R" || n == b"C" => {
            let (atravessa, segue) = if n == b"R" { (1, 0) } else { (0, 1) };
            let mut com_lugar: Vec<_> = v.into_iter().map(|x| (lugar(x.1), x)).collect();
            com_lugar.sort_by(|a, b| a.0[atravessa].total_cmp(&b.0[atravessa]));
            let mut filas: Vec<Vec<([f64; 4], _)>> = Vec::new();
            for x in com_lugar {
                match filas.last_mut() {
                    Some(fila) if x.0[atravessa] < fila[0].0[atravessa] + fila[0].0[atravessa + 2] / 2.0 => fila.push(x),
                    _ => filas.push(vec![x]),
                }
            }
            v = filas.into_iter().flat_map(|mut f| { f.sort_by(|a, b| a.0[segue].total_cmp(&b.0[segue])); f }).map(|(_, x)| x).collect();
        }
        Some(Object::Name(n)) if n == b"S" => {
            let vez = na_estrutura(doc);
            v.sort_by_key(|(_, id)| vez.get(id).copied().unwrap_or(usize::MAX));
        }
        _ => {}
    }
    v
}

/// A vez de cada anotação na ordem de leitura do PDF.
fn na_estrutura(doc: &Documento) -> HashMap<ObjectId, usize> {
    let mut vez = HashMap::new();
    let raiz = doc.catalogo().and_then(|c| doc.campo(c, "StructTreeRoot")).and_then(|r| doc.dicionario(r)).and_then(|r| r.get(b"K").ok());
    let (mut por_ver, mut vistos): (Vec<&Object>, HashSet<ObjectId>) = (raiz.into_iter().collect(), HashSet::new());
    while let Some(o) = por_ver.pop() {
        if o.as_reference().is_ok_and(|id| !vistos.insert(id)) {
            continue;
        }
        match doc.seguir(o) {
            Some(Object::Array(v)) => por_ver.extend(v.iter().rev()),
            Some(Object::Dictionary(d)) => {
                if let Ok(id) = d.get(b"Obj").and_then(Object::as_reference) {
                    let n = vez.len();
                    vez.entry(id).or_insert(n);
                }
                por_ver.extend(d.get(b"K").ok());
            }
            _ => {}
        }
    }
    vez
}

/// Quem assina pode trancar campos: preencher um deles desfaria a assinatura.
#[derive(Default)]
struct Trancados {
    todos_menos: Option<Vec<String>>,
    estes: Vec<String>,
}

impl Trancados {
    fn ler(doc: &Documento) -> Self {
        let mut t = Self::default();
        for (_, assinatura) in crate::recusa::assinaturas(doc) {
            let Some(Object::Array(referencias)) = doc.campo(assinatura, "Reference") else { continue };
            for r in referencias.iter().filter_map(|r| doc.dicionario(r)) {
                if !matches!(doc.campo(r, "TransformMethod"), Some(Object::Name(n)) if n == b"FieldMDP") {
                    continue;
                }
                let Some(p) = doc.campo(r, "TransformParams").and_then(|p| doc.dicionario(p)) else { continue };
                let nomes = match doc.campo(p, "Fields") {
                    Some(Object::Array(v)) => v.iter().map(|o| texto_de(doc, o)).collect(),
                    _ => Vec::new(),
                };
                match doc.campo(p, "Action") {
                    Some(Object::Name(n)) if n == b"Include" => t.estes.extend(nomes),
                    Some(Object::Name(n)) if n == b"Exclude" => t.todos_menos = Some(nomes),
                    _ => t.todos_menos = Some(Vec::new()),
                }
            }
        }
        t
    }

    /// O nome de um grupo vale por tudo o que há nele.
    fn tranca(&self, id: &str) -> bool {
        let esta = |v: &[String]| v.iter().any(|n| id == n || id.strip_prefix(n.as_str()).is_some_and(|resto| resto.starts_with('.')));
        esta(&self.estes) || self.todos_menos.as_ref().is_some_and(|v| !esta(v))
    }
}
