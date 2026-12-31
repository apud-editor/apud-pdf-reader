//! O que se troca para o texto continuar à vista, e nenhum outro leitor estranhar o arquivo.

use super::mapa::Mapa;
use super::salvar::{LETRA, PEDACO};
use crate::cobrir::desenho::{comandos, Valor};
use crate::cobrir::letra::nome_do_unicode;
use crate::cobrir::mapa::Mapa as Nomes;
use crate::inteiro::apertar;
use crate::letra;
use lopdf::{dictionary, Dictionary, Object};
use std::collections::BTreeMap;

/// As seis letras do começo dizem que ela não está inteira.
const NOME: &str = "APUDCO+Archivo-Regular";

pub struct Letras<'l> {
    pub livre: &'l mut u32,
    /// A descrição da nossa letra, uma só para o PDF inteiro.
    descricao: Option<u32>,
    /// O que mais falta, por quem usa a letra.
    pub faltas: Vec<(u32, u8)>,
}

fn numero_de(d: &Dictionary, chave: &[u8]) -> Option<u32> {
    d.get(chave).ok()?.as_reference().ok().map(|r| r.0)
}

fn fluxo(m: &mut Mapa, n: u32, mut d: Dictionary, conteudo: &[u8]) {
    d.set("Filter", "FlateDecode");
    m.por_nova(n, Object::Dictionary(d), Some(apertar(conteudo)));
}

/// Duas letras num desenho só também são uma, quando existe a junta.
fn uma_letra(texto: &[u16]) -> Option<char> {
    let texto = String::from_utf16_lossy(texto);
    match &texto[..] {
        "fi" => Some('\u{fb01}'),
        "fl" => Some('\u{fb02}'),
        _ => texto.chars().next().filter(|c| texto.len() == c.len_utf8()),
    }
}

/// Quem lê a descrição de uma letra acha o arquivo dela?
enum Arquivo {
    Esta,
    /// O PDF nunca o teve: cada leitor usa uma letra do computador.
    Nunca,
    Perdido,
}

fn arquivo(m: &Mapa, d: &Dictionary) -> Arquivo {
    let Some(n) = numero_de(d, b"FontDescriptor") else { return if d.has(b"FontDescriptor") { Arquivo::Esta } else { Arquivo::Nunca } };
    let Some(descricao) = m.dicionario(n) else { return Arquivo::Perdido };
    let ditos: Vec<u32> = [&b"FontFile"[..], b"FontFile2", b"FontFile3"].into_iter().filter_map(|c| numero_de(descricao, c)).collect();
    match &ditos[..] {
        [] if m.coisas[&n].estrago => Arquivo::Perdido,
        [] => Arquivo::Nunca,
        v if v.iter().any(|n| m.coisas.get(n).is_some_and(|c| c.dados.is_some())) => Arquivo::Esta,
        _ => Arquivo::Perdido,
    }
}

impl<'l> Letras<'l> {
    pub fn nova(livre: &'l mut u32) -> Self {
        Self { livre, descricao: None, faltas: Vec::new() }
    }

    fn novo(&mut self) -> u32 {
        *self.livre += 1;
        *self.livre - 1
    }

    /// Uma letra cujo arquivo se perdeu: o texto passa a ser desenhado com a nossa, pela tabela que diz que letra é cada código.
    pub fn trocar(&mut self, m: &mut Mapa, n: u32) {
        let Some(d) = m.dicionario(n).cloned() else { return };
        let nome = |c: &[u8]| m.campo(&d, c).and_then(|o| o.as_name().ok()).map(<[u8]>::to_vec);
        let tipo = nome(b"Subtype");
        if tipo.as_deref() == Some(b"Type3") {
            return;
        }
        let tabela = numero_de(&d, b"ToUnicode");
        let cortada = tabela.is_some_and(|t| m.coisas.get(&t).is_none_or(|c| c.estrago));
        let nomes = tabela.and_then(|t| m.aberto(t)).map(|b| Nomes::ler(&b)).unwrap_or_default();
        if tipo.as_deref() == Some(b"Type0") || d.has(b"DescendantFonts") {
            if matches!(nome(b"Encoding").as_deref(), Some(b"Identity-H" | b"Identity-V")) {
                self.composta(m, n, d, &nomes, cortada);
            }
        } else if matches!(arquivo(m, &d), Arquivo::Perdido) {
            self.simples(m, n, d, &nomes);
        }
    }

    fn composta(&mut self, m: &mut Mapa, n: u32, mut d: Dictionary, nomes: &Nomes, cortada: bool) {
        let filha = m.campo(&d, b"DescendantFonts").and_then(|o| m.seguir(o.as_array().ok()?.first()?)?.as_dict().ok());
        // Sem dizer de que tipo é, nenhum leitor a usa.
        let filha = filha.filter(|f| matches!(f.get(b"Subtype").and_then(Object::as_name), Ok(b"CIDFontType0" | b"CIDFontType2"))).cloned();
        if filha.as_ref().is_some_and(|f| !matches!(arquivo(m, f), Arquivo::Perdido)) {
            return;
        }
        if cortada || nomes.letras.is_empty() {
            self.faltas.push((n, PEDACO));
        }
        // Com o nome de antes, cada leitor acha no computador a letra certa, ou a mais parecida.
        if filha.is_some() && !nomes.letras.is_empty() {
            return;
        }
        let mut larguras = Vec::new();
        for (&codigo, texto) in nomes.letras.range(..=0xffff) {
            if let Some((_, largura)) = uma_letra(texto).and_then(letra::numero) {
                larguras.extend([Object::Integer(codigo.into()), Object::Array(vec![Object::Integer(largura.into())])]);
            }
        }
        let mut filha = filha.unwrap_or_else(|| dictionary! { "Type" => "Font", "Subtype" => "CIDFontType2", "DW" => 500, "W" => larguras });
        let medida = self.novo();
        if nomes.letras.is_empty() {
            // Não se sabe que letra é cada número: em vez de letras trocadas, nada.
            let vazia = letra::numero(' ').map_or(0, |(n, _)| n);
            let mapa = self.novo();
            fluxo(m, mapa, Dictionary::new(), [vazia.to_be_bytes(); 1 << 16].as_flattened());
            filha.set("Subtype", "CIDFontType2");
            filha.set("BaseFont", NOME);
            filha.set("CIDToGIDMap", (mapa, 0));
            filha.set("FontDescriptor", (self.nossa(m), 0));
            d.set("BaseFont", NOME);
        }
        if !filha.has(b"BaseFont") {
            filha.set("BaseFont", d.get(b"BaseFont").cloned().unwrap_or_else(|_| "ArialMT".into()));
        }
        filha.set("CIDSystemInfo", letra::do_sistema());
        m.por_nova(medida, Object::Dictionary(filha), None);
        d.set("Subtype", "Type0");
        d.set("DescendantFonts", vec![Object::Reference((medida, 0))]);
        m.por_nova(n, Object::Dictionary(d), None);
        self.faltas.push((n, LETRA));
    }

    /// Com um byte por letra, basta dizer o nome de cada uma: todo leitor tem uma letra para elas.
    fn simples(&mut self, m: &mut Mapa, n: u32, mut d: Dictionary, nomes: &Nomes) {
        let mut diferentes = Vec::new();
        for (&codigo, texto) in nomes.letras.range(..=0xff) {
            if let Some(c) = uma_letra(texto) {
                diferentes.extend([Object::Integer(codigo.into()), Object::Name(nome_do_unicode(c).into_bytes())]);
            }
        }
        let descricao = numero_de(&d, b"FontDescriptor").filter(|n| m.dicionario(*n).is_some());
        match descricao {
            Some(n) => {
                if let (false, Some(Object::Dictionary(d))) = (diferentes.is_empty(), m.coisas.get_mut(&n).map(|c| &mut c.objeto)) {
                    // Não é uma letra de símbolos: vale a lista de nomes.
                    d.set("Flags", 32);
                }
            }
            None => {
                d.remove(b"FontDescriptor");
                d.set("Subtype", "Type1");
                d.set("BaseFont", "Helvetica");
            }
        }
        if diferentes.is_empty() && !d.has(b"Encoding") && matches!(d.get(b"BaseFont"), Ok(Object::Name(n)) if n.get(6) == Some(&b'+')) {
            // Só as letras usadas, com números que só o arquivo dela explicava.
            self.faltas.push((n, PEDACO));
        }
        if !diferentes.is_empty() {
            d.set("Encoding", dictionary! { "Type" => "Encoding", "BaseEncoding" => "WinAnsiEncoding", "Differences" => diferentes });
        }
        m.por_nova(n, Object::Dictionary(d), None);
        self.faltas.push((n, LETRA));
    }

    /// Uma letra de dois bytes de que não se sabe nada. Os números dela não querem dizer nada a ninguém: não se mostram.
    pub fn calada(&mut self, m: &mut Mapa) -> u32 {
        let n = self.novo();
        self.composta(m, n, dictionary! { "Type" => "Font", "Encoding" => "Identity-H" }, &Nomes::default(), true);
        n
    }

    fn nossa(&mut self, m: &mut Mapa) -> u32 {
        if let Some(n) = self.descricao {
            return n;
        }
        let [descricao, arquivo] = [self.novo(), self.novo()];
        if let Object::Stream(s) = letra::no_arquivo() {
            m.por_nova(arquivo, Object::Dictionary(s.dict), Some(s.content));
        }
        m.por_nova(descricao, Object::Dictionary(letra::dizer_como_e(NOME, (arquivo, 0))), None);
        *self.descricao.insert(descricao)
    }
}

/// O que o desenho de uma página chama pelo nome e não existe mais: a lista do que ela usa, o nome, e se é uma letra com
/// dois bytes por sinal.
pub fn sem_dono(m: &Mapa, pagina: &Dictionary, desenho: &[u8]) -> BTreeMap<(&'static str, Vec<u8>), bool> {
    let usa = m.campo(pagina, b"Resources").and_then(|o| o.as_dict().ok());
    let falta = |lista: &str, nome: &[u8]| usa.and_then(|d| m.campo(m.campo(d, lista.as_bytes())?.as_dict().ok()?, nome)?.as_dict().ok()).is_none();
    let mut faltam = BTreeMap::new();
    let mut letra: Option<Vec<u8>> = None;
    for c in comandos(desenho).map_while(Result::ok) {
        let lista = match c.nome {
            b"Tf" => "Font",
            b"Do" => "XObject",
            b"gs" => "ExtGState",
            // A camada, ou outra marca, de um pedaço do desenho.
            b"BDC" | b"DP" => match c.valores.get(1) {
                Some(Valor::Nome(nome)) if falta("Properties", nome) => {
                    faltam.entry(("Properties", nome.clone())).or_insert(false);
                    continue;
                }
                _ => continue,
            },
            b"Tj" | b"TJ" | b"'" | b"\"" => {
                if let Some(dois) = letra.clone().and_then(|l| faltam.get_mut(&("Font", l))) {
                    *dois &= c.valores.iter().all(em_pares);
                }
                continue;
            }
            _ => continue,
        };
        let Some(Valor::Nome(nome)) = c.valores.first() else { continue };
        let sumiu = faltam.len() < 1000 && falta(lista, nome);
        if lista == "Font" {
            letra = sumiu.then(|| nome.clone());
        }
        if sumiu {
            faltam.entry((lista, nome.clone())).or_insert(lista == "Font");
        }
    }
    faltam
}

fn em_pares(v: &Valor) -> bool {
    match v {
        Valor::Texto(t) => t.len() % 2 == 0 && t.iter().step_by(2).all(|b| *b < 0x20),
        Valor::Lista(v) => v.iter().all(em_pares),
        _ => true,
    }
}

/// O desenho de uma anotação precisa dizer de que tamanho é.
pub fn medir_aparencias(m: &mut Mapa, objetos: &[u32]) {
    let lista = |m: &Mapa, d: &Dictionary, chave: &[u8]| -> Option<Vec<f32>> {
        let v = m.campo(d, chave)?.as_array().ok()?.iter().filter_map(|o| m.seguir(o)?.as_float().ok()).collect::<Vec<_>>();
        Some(v).filter(|v| v.len() == 4 && v[0] != v[2] && v[1] != v[3])
    };
    let mut medidas = Vec::new();
    for n in objetos {
        let Some(d) = m.dicionario(*n) else { continue };
        let e_desenho = matches!(d.get(b"Subtype"), Ok(Object::Name(s)) if s == b"Form") && m.coisas[n].dados.is_some();
        if e_desenho && lista(m, d, b"BBox").is_none() {
            medidas.push((*n, [-14400.0, -14400.0, 14400.0, 14400.0]));
        }
    }
    for n in objetos {
        let Some(d) = m.dicionario(*n).filter(|d| d.has(b"AP")) else { continue };
        let (Some(r), Some(ap)) = (lista(m, d, b"Rect"), m.campo(d, b"AP").and_then(|o| o.as_dict().ok())) else { continue };
        let caixa = [0.0, 0.0, (r[2] - r[0]).abs(), (r[3] - r[1]).abs()];
        for (_, o) in ap {
            let varios = m.seguir(o).and_then(|o| o.as_dict().ok()).into_iter().flat_map(|d| d.iter().map(|(_, o)| o));
            for n in std::iter::once(o).chain(varios).filter_map(|o| o.as_reference().ok()).map(|r| r.0) {
                if m.coisas.get(&n).is_some_and(|c| c.dados.is_some()) && m.dicionario(n).is_some_and(|d| lista(m, d, b"BBox").is_none()) {
                    medidas.push((n, caixa));
                }
            }
        }
    }
    for (n, caixa) in medidas {
        if let Some(Object::Dictionary(d)) = m.coisas.get_mut(&n).map(|c| &mut c.objeto) {
            d.set("BBox", caixa.map(|n: f32| Object::Real(n.into())).to_vec());
            d.set("Subtype", "Form");
        }
    }
}
