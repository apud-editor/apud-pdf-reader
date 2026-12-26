//! Andar pelo desenho de uma página como um leitor de PDF anda, sabendo a cada passo onde cada coisa cai. A primeira volta
//! só olha: dá o lugar de cada letra. A segunda escreve o desenho de novo, sem o que fica embaixo das tarjas.
//!
//! Nas linhas em que uma letra saiu, as que ficam ganham lugar novo (`linhas.rs`), e nenhum número do lugar antigo pode
//! sobrar: nem o espaço entre as palavras, nem o ponto de onde a linha partia. Por isso, num desenho mexido, o texto se
//! escreve todo com o lugar inteiro de cada trecho, e o que só mudaria o lugar (`cm`, `Td`, `Tw`…) só se escreve quando
//! alguém ainda precisa dele.

use super::enxuto::{chamados, enxugar};
use super::desenho::{comandos, escrever_nome, escrever_numero, escrever_texto, Comando, Valor};
use super::figuras::{self, Apagada};
use super::fontes::Nova;
use super::geometria::{tamanho, Caixa, Matriz, Ponto, Tarja, IGUAL};
use super::letra::Letra;
use super::linhas::{redondo, Faixa, PASSO_DO_LUGAR, PASSO_DO_TRACO};
use super::limpo::{matriz, numeros};
use super::tracos::{Caminho, Trecho};
use crate::inteiro::Inteiro;
use crate::pdfium::Motor;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

/// Um desenho forjado pode chamar a si mesmo por muitos caminhos.
const COMANDOS_DEMAIS: usize = 20_000_000;
const FUNDO: usize = 20;

/// Quanto o risco ou o fundo de uma palavra pode passar da linha dela, em alturas da linha.
const NA_LINHA: f64 = 0.2;

/// Não se tem certeza de ter entendido a página.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Duvida(pub &'static str);

type Lido<T> = Result<T, Duvida>;

/// Uma letra desenhada.
#[derive(Debug, Clone)]
pub struct Glifo {
    /// Do tamanho da letra à página: a origem é o ponto em que ela se apoia, e o primeiro eixo, a direção da linha.
    pub m: Matriz,
    /// Quanto ela anda sozinha, sem os espaços que o PDF acrescenta, em tamanhos da letra.
    pub avanco: f64,
    pub alto: f64,
    pub pe: f64,
    /// A altura da linha dela, em tamanhos da letra.
    pub altura: f64,
    /// Quanto ela se pendura abaixo da linha do texto: os sinais grandes das fórmulas se escrevem a partir do alto deles.
    pub desce: f64,
    /// Um sinal de fórmula que não cabe na linha: um somatório, um parêntese alto ou um pedaço dele.
    pub grande: bool,
    /// Onde está a tinta, quando ela passa do lugar das outras letras.
    pub tinta: Option<Caixa>,
    pub espaco: bool,
    /// O lugar dela foi dito de novo, e não vem da letra anterior.
    pub novo: bool,
    /// Só marca o lugar, sem tinta: é o texto do reconhecimento.
    pub invisivel: bool,
    /// Cai fora da folha ou do recorte: está no arquivo e ninguém a vê.
    pub fora: bool,
    pub letra: ObjectId,
    pub codigo: u32,
}

impl Glifo {
    pub fn origem(&self) -> Ponto {
        [self.m.0[4], self.m.0[5]]
    }

    /// O espaço dela na linha.
    pub fn quadro(&self) -> Tarja {
        Tarja { m: Matriz([self.avanco.max(0.01), 0.0, 0.0, self.alto - self.pe, 0.0, self.pe]).depois(self.m) }
    }

    /// Onde a linha do texto passa por ela.
    pub fn apoio(&self) -> Ponto {
        self.m.ponto([0.0, self.desce])
    }

    /// Acerta o lugar dela pela tinta. Só numa linha deitada ou em pé: numa inclinada, a caixa da tinta não diz a altura.
    pub fn medir(&mut self, tinta: Caixa, sinal: char) {
        /// Quanto a tinta passa do lugar da letra, em tamanhos dela: um acento sobre uma maiúscula ainda cabe nele.
        const PASSA: f64 = 0.15;
        /// Isto já é outro lugar.
        const LONGE: f64 = 0.5;
        const PASSO: f64 = 0.25;
        /// O meio de um sinal grande fica na altura do sinal de mais.
        const EIXO: f64 = 0.25;
        // Os parênteses e as chaves muito altos se montam com três ou mais sinais. O Unicode tem lugar para eles, e as
        // letras antigas usam outros.
        let de_montar = matches!(sinal, '\u{239b}'..='\u{23b3}' | '\u{f8e6}'..='\u{f8fe}' | '\u{f0e6}'..='\u{f0ef}' | '\u{f0f4}'..='\u{f0fe}');
        let [a, b, c, d, ..] = self.m.0;
        let reta = (b.abs() < 1e-3 * a.abs() && c.abs() < 1e-3 * d.abs()) || (a.abs() < 1e-3 * b.abs() && d.abs() < 1e-3 * c.abs());
        let Some(volta) = self.m.inversa().filter(|_| reta && !self.invisivel) else { return };
        let na_letra = Caixa::de(tinta.cantos().map(|p| volta.ponto(p))).expect("tem quatro cantos");
        let passa = (na_letra.y2 - self.alto).max(self.pe - na_letra.y1);
        if passa <= PASSA && !de_montar {
            return;
        }
        self.tinta = Some(tinta);
        // Numa palavra, a altura da tarja contaria que letras havia nela.
        if de_montar || passa > LONGE && !sinal.is_alphanumeric() {
            self.grande = true;
            let ate = |n: f64| ((n + 0.02) / PASSO).ceil() * PASSO;
            (self.alto, self.pe) = (ate(na_letra.y2), -ate(-na_letra.y1));
            self.desce = ((na_letra.meio()[1] - EIXO) / 0.05).round() * 0.05;
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Destino {
    Fica,
    Some,
    /// Vai para outro ponto da página. `comeca`: não segue a letra anterior.
    Vai { para: Ponto, comeca: bool },
}

/// O que a segunda volta tem de fazer.
pub struct Plano<'a> {
    pub destinos: &'a [Destino],
    /// O que se apaga das figuras e dos desenhos de linha.
    pub tarjas: &'a [Tarja],
    /// As linhas que se arrumaram.
    pub faixas: &'a [Faixa],
    /// As letras feitas de novo, em que os códigos são outros.
    pub letras: &'a HashMap<ObjectId, Nova>,
}

/// O que as páginas dividem entre si.
#[derive(Default)]
pub struct Banca {
    letras: HashMap<ObjectId, Option<Rc<Letra>>>,
    /// Os objetos que não havia.
    pub novos: BTreeMap<ObjectId, Object>,
    /// O maior número de objeto em uso.
    ultimo: u32,
    /// Um desenho repetido em várias páginas muda igual em todas: basta um.
    formas: HashMap<(ObjectId, Vec<u8>, String), ObjectId>,
}

impl Banca {
    pub fn nova(pdf: &Inteiro) -> Self {
        Self { ultimo: pdf.objetos().keys().map(|id| id.0).max().unwrap_or(0), ..Self::default() }
    }

    /// Esquece o que se fez de novo. O que se leu continua a valer.
    pub fn recomecar(&mut self) {
        self.novos.clear();
        self.formas.clear();
    }

    pub fn numero(&mut self) -> ObjectId {
        self.ultimo += 1;
        (self.ultimo, 0)
    }

    pub fn por(&mut self, o: impl Into<Object>) -> ObjectId {
        let id = self.numero();
        self.novos.insert(id, o.into());
        id
    }

    pub fn letra(&mut self, pdf: &Inteiro, id: ObjectId) -> Option<Rc<Letra>> {
        self.letras.entry(id).or_insert_with(|| Letra::ler(pdf, id).map(Rc::new)).clone()
    }
}

/// O que se guardou da primeira volta: de cada desenho e de cada bloco de texto, da primeira letra à última.
#[derive(Debug, Default)]
pub struct Olhada {
    pub glifos: Vec<Glifo>,
    /// Onde há fotos.
    pub figuras: Vec<Caixa>,
    trechos: Vec<(usize, usize)>,
}

pub struct Refeita {
    pub desenho: Vec<u8>,
    pub recursos: Dictionary,
}

#[derive(Clone, PartialEq)]
struct Texto {
    letra: Option<(Vec<u8>, ObjectId)>,
    tam: f64,
    /// Entre letras, entre palavras, a largura (1 é a normal), a altura e o jeito de pintar.
    tc: f64,
    tw: f64,
    tz: f64,
    ts: f64,
    tr: i64,
}

#[derive(Clone)]
struct Estado {
    ctm: Matriz,
    texto: Texto,
    tl: f64,
    tracejado: (Vec<f64>, f64),
    /// O padrão com que se pinta por dentro e com que se risca, se não é uma cor lisa.
    padroes: [Option<ObjectId>; 2],
    /// O que já está escrito no desenho novo. Só difere do de cima num desenho mexido.
    escrita: Matriz,
    texto_escrito: Texto,
    corte: Option<Caixa>,
}

pub struct Andar<'a> {
    motor: &'a Motor,
    pdf: &'a Inteiro,
    plano: Option<&'a Plano<'a>>,
    olhada: &'a Olhada,
    banca: &'a mut Banca,
    glifos: Vec<Glifo>,
    figuras: Vec<Caixa>,
    trechos: Vec<(usize, usize)>,
    faltam: usize,
    folha: Caixa,
}

fn sem_nada() -> &'static Olhada {
    static NADA: Olhada = Olhada { glifos: Vec::new(), figuras: Vec::new(), trechos: Vec::new() };
    &NADA
}

/// Onde cada letra da página cai.
pub fn olhar(motor: &Motor, pdf: &Inteiro, banca: &mut Banca, indice: usize) -> Lido<Olhada> {
    let mut a = Andar::novo(motor, pdf, None, sem_nada(), banca, indice);
    a.pagina(indice)?;
    Ok(Olhada { glifos: a.glifos, figuras: a.figuras, trechos: a.trechos })
}

/// O desenho da página sem o que o plano manda tirar.
pub fn refazer(motor: &Motor, pdf: &Inteiro, banca: &mut Banca, indice: usize, olhada: &Olhada, plano: &Plano) -> Lido<Refeita> {
    let mut a = Andar::novo(motor, pdf, Some(plano), olhada, banca, indice);
    let (desenho, recursos) = a.pagina(indice)?;
    // As duas voltas têm de ter visto as mesmas letras.
    if a.glifos.len() != olhada.glifos.len() || a.trechos != olhada.trechos {
        return Err(Duvida("as duas leituras não bateram"));
    }
    Ok(Refeita { desenho, recursos })
}

/// Como sai um desenho depois de andar por ele.
struct Saida {
    bytes: Vec<u8>,
    recursos: Dictionary,
    mudou: bool,
}

/// Os recursos que o desenho novo chama.
struct Chamados<'a> {
    pdf: &'a Inteiro,
    velhos: &'a Dictionary,
    novos: Dictionary,
}

impl Chamados<'_> {
    fn usar(&mut self, grupo: &str, nome: &[u8]) {
        if let Some(o) = self.pdf.dicionario(self.velhos, grupo).and_then(|g| g.get(nome).ok()) {
            self.por(grupo, nome.to_vec(), o.clone());
        }
    }

    fn por(&mut self, grupo: &str, nome: Vec<u8>, o: Object) {
        let mut itens = self.novos.get(grupo.as_bytes()).and_then(Object::as_dict).cloned().unwrap_or_default();
        itens.set(nome, o);
        self.novos.set(grupo, itens);
    }

    /// Um objeto que não havia, com um nome que ninguém usa.
    fn estrear(&mut self, grupo: &str, id: ObjectId) -> Vec<u8> {
        let nome = format!("N{}", id.0).into_bytes();
        self.por(grupo, nome.clone(), id.into());
        nome
    }
}

impl<'a> Andar<'a> {
    fn novo(motor: &'a Motor, pdf: &'a Inteiro, plano: Option<&'a Plano<'a>>, olhada: &'a Olhada, banca: &'a mut Banca, indice: usize) -> Self {
        let folha = folha(pdf, indice);
        Self { motor, pdf, plano, olhada, banca, glifos: Vec::new(), figuras: Vec::new(), trechos: Vec::new(), faltam: COMANDOS_DEMAIS, folha }
    }

    fn pagina(&mut self, indice: usize) -> Lido<(Vec<u8>, Dictionary)> {
        let pdf = self.pdf;
        let p = pdf.pagina(indice).ok_or(Duvida("sem página"))?;
        let vazio = Dictionary::new();
        let recursos = pdf.dicionario(p, "Resources").unwrap_or(&vazio);
        let Some(Object::Stream(s)) = pdf.campo(p, "Contents") else { return Err(Duvida("sem desenho")) };
        let normal = Texto { letra: None, tam: 0.0, tc: 0.0, tw: 0.0, tz: 1.0, ts: 0.0, tr: 0 };
        let inicio = Estado { ctm: IGUAL, texto: normal.clone(), tl: 0.0, tracejado: (Vec::new(), 0.0), padroes: [None; 2], escrita: IGUAL, texto_escrito: normal, corte: Some(self.folha) };
        let saida = self.fluxo(&s.content, recursos, inicio, 0)?;
        Ok((saida.bytes, saida.recursos))
    }

    fn letra(&mut self, id: ObjectId) -> Lido<Rc<Letra>> {
        self.banca.letra(self.pdf, id).ok_or(Duvida("uma letra que não se conhece"))
    }

    /// Começa um trecho de letras; `acabar` diz onde ele terminou. As duas voltas passam pelos mesmos, na mesma ordem.
    fn comecar(&mut self) -> usize {
        self.trechos.push((self.glifos.len(), 0));
        self.trechos.len() - 1
    }

    fn acabar(&mut self, trecho: usize) {
        self.trechos[trecho].1 = self.glifos.len();
    }

    /// Alguma letra do trecho sai ou muda de lugar.
    fn mexido(&self, trecho: usize) -> bool {
        let (Some(plano), Some(&(de, ate))) = (self.plano, self.olhada.trechos.get(trecho)) else { return false };
        plano.destinos.get(de..ate).is_some_and(|d| d.iter().any(|d| *d != Destino::Fica))
    }

    /// As tarjas que tocam a caixa. O que está fora do recorte não aparece, mas continua no arquivo: conta como o resto.
    fn tarjas_em(&self, caixa: Option<Caixa>) -> Vec<Tarja> {
        let (Some(plano), Some(caixa)) = (self.plano, caixa) else { return Vec::new() };
        let caixa = caixa.folgada(0.01);
        plano.tarjas.iter().filter(|t| t.caixa().toca(&caixa)).copied().collect()
    }

    fn fluxo(&mut self, bytes: &[u8], recursos: &Dictionary, inicio: Estado, fundo: usize) -> Lido<Saida> {
        if fundo > FUNDO {
            return Err(Duvida("desenhos demais, um dentro do outro"));
        }
        let trecho = self.comecar();
        // Num desenho mexido, o texto e os lugares se escrevem de novo; também quando o de fora deixou algo por escrever.
        let andou = |f: &Faixa| !f.parada() && inicio.corte.is_some_and(|c| f.caixas().iter().any(|f| f.toca(&c)));
        let refaz = self.mexido(trecho) || self.plano.is_some_and(|pl| pl.faixas.iter().any(andou)) || !inicio.escrita.parecida(inicio.ctm) || inicio.texto_escrito != inicio.texto;
        let mut p = Passeio {
            chamados: Chamados { pdf: self.pdf, velhos: recursos, novos: Dictionary::new() },
            recursos,
            saida: Vec::with_capacity(bytes.len()),
            refaz,
            mudou: refaz,
            guardados: Vec::new(),
            caminho: Caminho::default(),
            caminho_escrito: Vec::new(),
            recorta: None,
            bloco: None,
            tm: IGUAL,
            linha: IGUAL,
            novo: true,
            e: inicio,
            fundo,
        };
        // As cores que valem sem ninguém as chamar.
        for cor in ["DefaultGray", "DefaultRGB", "DefaultCMYK"] {
            p.chamados.usar("ColorSpace", cor.as_bytes());
        }
        for c in comandos(bytes) {
            let c = c.map_err(|_| Duvida("um comando que não se lê"))?;
            self.faltam = self.faltam.checked_sub(1).ok_or(Duvida("desenho comprido demais"))?;
            self.comando(&mut p, &c)?;
        }
        if p.bloco.is_some() {
            self.fechar_bloco(&mut p);
            p.saida.extend_from_slice(b"ET\n");
        }
        p.saida.extend(b"Q\n".repeat(p.guardados.len()));
        self.acabar(trecho);
        let (mut bytes, mut recursos) = (p.saida, p.chamados.novos);
        if p.mudou {
            if let Some(enxuto) = enxugar(&bytes) {
                bytes = enxuto;
            }
            let nomes = chamados(&bytes).ok_or(Duvida("um comando que não se lê"))?;
            for (_, grupo) in recursos.iter_mut() {
                let Object::Dictionary(grupo) = grupo else { continue };
                for sobra in grupo.iter().map(|(n, _)| n.clone()).filter(|n| !nomes.contains(n) && !n.starts_with(b"Default")).collect::<Vec<_>>() {
                    grupo.remove(&sobra);
                }
            }
        }
        Ok(Saida { bytes, recursos, mudou: p.mudou })
    }

    fn fechar_bloco(&mut self, p: &mut Passeio) {
        if let Some(b) = p.bloco.take() {
            self.acabar(b);
        }
    }

    fn comando(&mut self, p: &mut Passeio, c: &Comando) -> Lido<()> {
        const FALTA: Duvida = Duvida("um comando sem os seus valores");
        let numeros1 = || c.numeros::<1>().map(|[n]| n).ok_or(FALTA);
        match c.nome {
            b"q" => {
                p.guardados.push(p.e.clone());
                c.escrever(&mut p.saida);
            }
            b"Q" => {
                if let Some(e) = p.guardados.pop() {
                    p.e = e;
                    p.novo = true;
                    c.escrever(&mut p.saida);
                }
            }
            b"cm" => {
                let m = Matriz(c.numeros().ok_or(FALTA)?);
                if !p.caminho.0.is_empty() {
                    return Err(Duvida("o lugar mudou no meio de um traço"));
                }
                p.e.ctm = m.depois(p.e.ctm);
                if !p.e.ctm.boa() {
                    return Err(Duvida("uma medida sem tamanho"));
                }
                p.novo = true;
                if !p.refaz {
                    p.e.escrita = p.e.ctm;
                    c.escrever(&mut p.saida);
                }
            }
            b"gs" => self.estado(p, c)?,
            b"d" => {
                let [Valor::Lista(v), Valor::Numero(fase)] = &c.valores[..] else { return Err(FALTA) };
                p.e.tracejado = (v.iter().map(|n| n.numero().ok_or(FALTA)).collect::<Lido<_>>()?, *fase);
                c.escrever(&mut p.saida);
            }
            b"cs" | b"CS" => {
                p.e.padroes[usize::from(c.nome == b"CS")] = None;
                p.chamados.usar("ColorSpace", c.valores.last().and_then(Valor::nome).ok_or(FALTA)?);
                c.escrever(&mut p.saida);
            }
            b"g" | b"rg" | b"k" | b"sc" => {
                p.e.padroes[0] = None;
                c.escrever(&mut p.saida);
            }
            b"G" | b"RG" | b"K" | b"SC" => {
                p.e.padroes[1] = None;
                c.escrever(&mut p.saida);
            }
            b"scn" | b"SCN" => {
                let padrao = c.valores.last().and_then(Valor::nome);
                if let Some(n) = padrao {
                    p.chamados.usar("Pattern", n);
                }
                let id = padrao.and_then(|n| self.pdf.dicionario(p.recursos, "Pattern")?.get(n).ok()?.as_reference().ok());
                p.e.padroes[usize::from(c.nome == b"SCN")] = id;
                c.escrever(&mut p.saida);
            }
            b"m" | b"l" | b"c" | b"v" | b"y" | b"re" | b"h" => {
                self.traco(&mut p.caminho, c)?;
                c.escrever(&mut p.caminho_escrito);
            }
            b"W" | b"W*" => p.recorta = Some(c.nome == b"W*"),
            b"f" | b"F" | b"f*" | b"S" | b"s" | b"B" | b"B*" | b"b" | b"b*" | b"n" => self.pintar(p, c.nome)?,
            b"sh" => {
                let n = c.valores.first().and_then(Valor::nome).ok_or(FALTA)?;
                let sombra = self.pdf.dicionario(p.recursos, "Shading").and_then(|s| s.get(n).ok());
                self.sombra_serve(sombra, p.e.corte)?;
                p.chamados.usar("Shading", n);
                p.por_o_lugar();
                c.escrever(&mut p.saida);
            }
            b"Do" => self.peca(p, c)?,
            b"BT" => {
                if p.bloco.is_some() {
                    return Err(Duvida("um texto dentro do outro"));
                }
                let b = self.comecar();
                p.bloco = Some(b);
                (p.tm, p.linha, p.novo) = (IGUAL, IGUAL, true);
                if p.refaz && !self.mexido(b) {
                    p.por_o_lugar();
                }
                c.escrever(&mut p.saida);
            }
            b"ET" => {
                self.fechar_bloco(p);
                c.escrever(&mut p.saida);
            }
            b"Tf" => {
                let [Valor::Nome(n), Valor::Numero(tam)] = &c.valores[..] else { return Err(FALTA) };
                let id = self.pdf.dicionario(p.recursos, "Font").and_then(|f| f.get(n).ok()?.as_reference().ok()).ok_or(Duvida("falta uma letra"))?;
                (p.e.texto.letra, p.e.texto.tam) = (Some((n.clone(), id)), *tam);
                p.texto_dito(c);
            }
            b"Tc" => {
                p.e.texto.tc = numeros1()?;
                p.texto_dito(c);
            }
            b"Tw" => {
                p.e.texto.tw = numeros1()?;
                p.texto_dito(c);
            }
            b"Tz" => {
                p.e.texto.tz = numeros1()? / 100.0;
                p.texto_dito(c);
            }
            b"Ts" => {
                p.e.texto.ts = numeros1()?;
                p.texto_dito(c);
            }
            b"Tr" => {
                p.e.texto.tr = numeros1()? as i64;
                p.texto_dito(c);
            }
            b"TL" => {
                p.e.tl = numeros1()?;
                p.lugar_dito(c);
            }
            b"Td" => {
                p.descer(c.numeros().ok_or(FALTA)?);
                p.lugar_dito(c);
            }
            b"TD" => {
                let [x, y] = c.numeros().ok_or(FALTA)?;
                p.e.tl = -y;
                p.descer([x, y]);
                p.lugar_dito(c);
            }
            b"Tm" => {
                let m = Matriz(c.numeros().ok_or(FALTA)?);
                (p.tm, p.linha, p.novo) = (m, m, true);
                p.lugar_dito(c);
            }
            b"T*" => {
                p.descer([0.0, -p.e.tl]);
                p.lugar_dito(c);
            }
            b"Tj" | b"TJ" | b"'" | b"\"" => self.mostrar(p, c)?,
            b"w" | b"J" | b"j" | b"M" | b"ri" | b"i" | b"d0" | b"d1" => c.escrever(&mut p.saida),
            _ => return Err(Duvida("um comando que não existe")),
        }
        Ok(())
    }

    fn traco(&self, caminho: &mut Caminho, c: &Comando) -> Lido<()> {
        const SOLTO: Duvida = Duvida("um traço que não parte de lugar nenhum");
        let dois = || c.numeros::<2>().ok_or(SOLTO);
        let seis = || c.numeros::<6>().map(|[a, b, c, d, e, f]| ([a, b], [c, d], [e, f])).ok_or(SOLTO);
        let quatro = || c.numeros::<4>().map(|[a, b, c, d]| ([a, b], [c, d])).ok_or(SOLTO);
        let deu = match c.nome {
            b"m" => {
                caminho.mover(dois()?);
                true
            }
            b"l" => caminho.seguir(Trecho::Reta(dois()?)),
            b"c" => {
                let (a, b, f) = seis()?;
                caminho.seguir(Trecho::Curva(a, b, f))
            }
            b"v" => {
                let (b, f) = quatro()?;
                let a = caminho.ponta().ok_or(SOLTO)?;
                caminho.seguir(Trecho::Curva(a, b, f))
            }
            b"y" => {
                let (a, f) = quatro()?;
                caminho.seguir(Trecho::Curva(a, f, f))
            }
            b"re" => {
                caminho.retangulo(c.numeros().ok_or(SOLTO)?);
                true
            }
            _ => {
                caminho.fechar();
                true
            }
        };
        deu.then_some(()).ok_or(SOLTO)
    }

    fn pintar(&mut self, p: &mut Passeio, nome: &[u8]) -> Lido<()> {
        let mut caminho = std::mem::take(&mut p.caminho);
        let escrito = std::mem::take(&mut p.caminho_escrito);
        let recorta = p.recorta.take();
        if matches!(nome, b"s" | b"b" | b"b*") {
            caminho.fechar();
        }
        let mut ctm = p.e.ctm;
        // O que acompanha uma linha que andou, anda com ela.
        let mut andou = false;
        let da_linha = |v: &[Ponto]| self.linha_de(&v.iter().map(|q| ctm.ponto(*q)).collect::<Vec<_>>());
        if let Some(novo) = caminho.levado(da_linha, |f, q| f.levar(ctm.ponto(q)), |q| ctm.ponto(q)) {
            // Muitos programas dizem primeiro o lugar do risco, e riscam a partir dele: escrito, contaria onde a linha estava.
            let [.., x, y] = p.e.escrita.0;
            let [a, b, c, d, ..] = ctm.0;
            ctm = Matriz([a, b, c, d, x, y]);
            let volta = ctm.inversa().ok_or(Duvida("uma medida sem tamanho"))?;
            (caminho, andou) = (novo.mudado(volta), true);
        }
        let caixa = caminho.caixa(ctm);
        let por_dentro = matches!(nome, b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*");
        let por_fora = matches!(nome, b"S" | b"s" | b"B" | b"B*" | b"b" | b"b*");
        let tarjas = self.tarjas_em(caixa);
        if !tarjas.is_empty() {
            for (vale, padrao) in [(por_dentro, p.e.padroes[0]), (por_fora, p.e.padroes[1])] {
                if let Some(id) = padrao.filter(|_| vale) {
                    self.padrao_serve(id, caixa)?;
                }
            }
        }
        // Quando o plano muda alguma coisa no caminho, cada uso dele se escreve em separado.
        let mut miolo: Option<Caminho> = andou.then(|| caminho.clone());
        let mut riscos: Option<Vec<(Caminho, f64)>> = None;
        for t in &tarjas {
            if por_dentro || recorta.is_some() {
                if let Some(novo) = miolo.as_ref().unwrap_or(&caminho).sem_o_miolo(ctm, t) {
                    miolo = Some(novo);
                }
            }
            if por_fora {
                let antes = riscos.take();
                let mudou = antes.is_some();
                let mut depois = Vec::new();
                let mut cortou = false;
                for (c, andado) in antes.unwrap_or_else(|| vec![(caminho.clone(), 0.0)]) {
                    match c.sem_o_risco(ctm, t) {
                        Some(restos) => {
                            cortou = true;
                            depois.extend(restos.into_iter().map(|(c, a)| (c, a + andado)));
                        }
                        None => depois.push((c, andado)),
                    }
                }
                riscos = (mudou || cortou).then_some(depois);
            }
        }
        if !escrito.is_empty() {
            if p.refaz {
                let [a, b, c, d, x, y] = ctm.0;
                ctm = Matriz([a, b, c, d, redondo(x, PASSO_DO_TRACO), redondo(y, PASSO_DO_TRACO)]);
            }
            p.por_lugar(ctm);
        }
        if miolo.is_none() && riscos.is_none() {
            p.saida.extend_from_slice(&escrito);
            if let Some(par) = recorta {
                p.saida.extend_from_slice(if par { b"W*\n" } else { b"W\n" });
            }
            p.saida.extend_from_slice(nome);
            p.saida.push(b'\n');
        } else {
            p.mudou = true;
            let par = nome.ends_with(b"*");
            let mut dentro = Vec::new();
            miolo.as_ref().unwrap_or(&caminho).escrever(&mut dentro);
            if por_dentro && miolo.as_ref().is_none_or(|m| !m.0.is_empty()) {
                p.saida.extend_from_slice(&dentro);
                p.saida.extend_from_slice(if par { b"f*\n" } else { b"f\n" });
            }
            if por_fora {
                match &riscos {
                    None => {
                        caminho.escrever(&mut p.saida);
                        p.saida.extend_from_slice(b"S\n");
                    }
                    Some(restos) => {
                        let (tracos, fase) = p.e.tracejado.clone();
                        for (c, andado) in restos {
                            if !tracos.is_empty() {
                                escrever_tracejado(&tracos, fase + andado, &mut p.saida);
                            }
                            c.escrever(&mut p.saida);
                            p.saida.extend_from_slice(b"S\n");
                        }
                        if !tracos.is_empty() {
                            escrever_tracejado(&tracos, fase, &mut p.saida);
                        }
                    }
                }
            }
            if let Some(par) = recorta {
                if miolo.as_ref().is_some_and(|m| m.0.is_empty()) {
                    // O recorte estava todo embaixo da tarja: nada mais aparece.
                    p.saida.extend_from_slice(b"0 0 0 0 re\n");
                } else {
                    p.saida.extend_from_slice(&dentro);
                }
                p.saida.extend_from_slice(if par { b"W* n\n" } else { b"W n\n" });
            }
        }
        if recorta.is_some() {
            p.e.corte = match (p.e.corte, caixa) {
                (Some(a), Some(b)) if a.toca(&b) => Some(Caixa { x1: a.x1.max(b.x1), y1: a.y1.max(b.y1), x2: a.x2.min(b.x2), y2: a.y2.min(b.y2) }),
                _ => None,
            };
        }
        Ok(())
    }

    /// Uma transição de cor de uma ponta à outra não esconde nada; uma malha de cores pode ser um desenho.
    fn sombra_serve(&self, o: Option<&Object>, caixa: Option<Caixa>) -> Lido<()> {
        if self.tarjas_em(caixa).is_empty() {
            return Ok(());
        }
        let d = o.and_then(|o| self.pdf.seguir(o)).and_then(|o| match o {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&s.dict),
            _ => None,
        });
        match d.and_then(|d| self.pdf.campo(d, "ShadingType")) {
            Some(Object::Integer(2 | 3)) => Ok(()),
            _ => Err(Duvida("um desenho feito de cores")),
        }
    }

    fn padrao_serve(&self, id: ObjectId, caixa: Option<Caixa>) -> Lido<()> {
        match self.pdf.objetos().get(&id) {
            Some(Object::Dictionary(d)) => self.sombra_serve(d.get(b"Shading").ok(), caixa),
            _ => Err(Duvida("um fundo feito de um desenho repetido")),
        }
    }

    fn estado(&mut self, p: &mut Passeio, c: &Comando) -> Lido<()> {
        let n = c.valores.first().and_then(Valor::nome).ok_or(Duvida("um estado sem nome"))?;
        let Some(e) = self.pdf.dicionario(p.recursos, "ExtGState").and_then(|g| self.pdf.seguir(g.get(n).ok()?)).and_then(|o| o.as_dict().ok()) else { return Ok(()) };
        if let Some(Object::Array(d)) = self.pdf.campo(e, "D") {
            if let [tracos, fase] = &d[..] {
                p.e.tracejado = (numeros(self.pdf, Some(tracos)), fase.as_float_f64().unwrap_or(0.0));
            }
        }
        let forma = match self.pdf.campo(e, "SMask") {
            Some(Object::Dictionary(m)) => m.get(b"G").ok().and_then(|g| g.as_reference().ok()),
            _ => None,
        };
        if let Some(id) = forma {
            // A transparência se desenha no lugar em que as coisas estão agora.
            p.por_o_lugar();
            let mut dentro = p.e.clone();
            dentro.corte = Some(self.folha);
            if let Some(nova) = self.forma(id, p.recursos, dentro, p.fundo)? {
                p.mudou = true;
                let mut e = e.clone();
                if let Ok(Object::Dictionary(m)) = e.get_mut(b"SMask") {
                    m.set("G", nova);
                }
                let id = self.banca.por(e);
                let nome = p.chamados.estrear("ExtGState", id);
                c.escrever_com_nome(0, &nome, &mut p.saida);
                return Ok(());
            }
        }
        p.chamados.usar("ExtGState", n);
        c.escrever(&mut p.saida);
        Ok(())
    }

    fn peca(&mut self, p: &mut Passeio, c: &Comando) -> Lido<()> {
        let n = c.valores.first().and_then(Valor::nome).ok_or(Duvida("uma figura sem nome"))?;
        let Some(id) = self.pdf.dicionario(p.recursos, "XObject").and_then(|g| g.get(n).ok()?.as_reference().ok()) else { return Ok(()) };
        let Some(Object::Stream(s)) = self.pdf.objetos().get(&id) else { return Ok(()) };
        let e_figura = figuras::e_figura(self.pdf, &s.dict);
        let nova = if e_figura {
            if matches!(self.pdf.campo(&s.dict, "ImageMask"), Some(Object::Boolean(true))) {
                if let Some(padrao) = p.e.padroes[0] {
                    if !self.tarjas_em(Some(Tarja { m: p.e.ctm }.caixa())).is_empty() {
                        self.padrao_serve(padrao, p.e.corte)?;
                    }
                }
            }
            match self.figura(s, p.e.ctm, p.e.corte)? {
                Troca::Nada => None,
                Troca::Tirar => {
                    p.mudou = true;
                    return Ok(());
                }
                Troca::Por(id) => Some(id),
            }
        } else {
            p.por_o_lugar();
            self.forma(id, p.recursos, p.e.clone(), p.fundo)?
        };
        // Uma figurinha no meio da linha anda com ela, e o lugar em que estava não se escreve.
        let anda = if e_figura { self.na_linha_nova(p.e.ctm) } else { None };
        match anda {
            Some(m) => {
                p.mudou = true;
                p.saida.extend_from_slice(b"q ");
                let ja = p.e.escrita;
                p.por_lugar(m);
                p.e.escrita = ja;
            }
            None => p.por_o_lugar(),
        }
        match nova {
            Some(id) => {
                p.mudou = true;
                let nome = p.chamados.estrear("XObject", id);
                c.escrever_com_nome(0, &nome, &mut p.saida);
            }
            None => {
                p.chamados.usar("XObject", n);
                c.escrever(&mut p.saida);
            }
        }
        if anda.is_some() {
            p.saida.extend_from_slice(b"Q\n");
        }
        Ok(())
    }

    /// A linha, das que andaram, em que está o que tem estes cantos. As de uma fórmula podem ser duas: vale a mais perto.
    fn linha_de(&self, cantos: &[Ponto]) -> Option<&'a Faixa> {
        let daqui = self.plano?.faixas.iter().filter(|f| f.tem(cantos, NA_LINHA));
        daqui.min_by(|a, b| a.longe(cantos).total_cmp(&b.longe(cantos))).filter(|f| !f.parada())
    }

    /// A medida nova de uma figura desenhada com esta, para ela seguir a linha em que está.
    fn na_linha_nova(&self, ctm: Matriz) -> Option<Matriz> {
        let quadro = Tarja { m: ctm };
        let f = self.linha_de(&quadro.cantos())?;
        let meio = ctm.ponto([0.5, 0.5]);
        let para = f.levar(meio);
        Some(ctm.movida([para[0] - meio[0], para[1] - meio[1]]))
    }

    fn figura(&mut self, s: &Stream, m: Matriz, corte: Option<Caixa>) -> Lido<Troca> {
        let caixa = Tarja { m }.caixa();
        let Some(plano) = self.plano else {
            self.figuras.push(caixa);
            return Ok(Troca::Nada);
        };
        if !plano.tarjas.iter().any(|t| t.caixa().toca(&caixa)) {
            return Ok(Troca::Nada);
        }
        // Numa foto em que já se mexe, vai embora também a parte recortada, que a página não mostra.
        let mut tarjas = plano.tarjas.to_vec();
        let longe = caixa.folgada(1.0);
        match corte {
            Some(c) => tarjas.extend(
                [
                    Caixa { x2: c.x1, ..longe },
                    Caixa { x1: c.x2, ..longe },
                    Caixa { y2: c.y1, ..longe },
                    Caixa { y1: c.y2, ..longe },
                ]
                .into_iter()
                // Com uma folga: a beira do recorte ainda aparece um pouco.
                .filter(|f| f.x2 - f.x1 > 3.0 && f.y2 - f.y1 > 3.0)
                .map(|f| Tarja::reta(f.folgada(-1.0))),
            ),
            None => return Ok(Troca::Tirar),
        }
        match figuras::apagar(self.motor, self.pdf, s, m, &tarjas).ok_or(Duvida("uma figura que não se abre"))? {
            Apagada::Igual => Ok(Troca::Nada),
            Apagada::Toda => Ok(Troca::Tirar),
            Apagada::Parte { mut figura, mascaras } => {
                for (chave, mascara) in mascaras {
                    let id = self.banca.por(mascara);
                    figura.dict.set(chave, id);
                }
                Ok(Troca::Por(self.banca.por(*figura)))
            }
        }
    }

    /// Um desenho dentro do desenho. Se algo nele muda, vira outro: o mesmo pode estar em outras páginas.
    fn forma(&mut self, id: ObjectId, de_quem_chama: &Dictionary, mut e: Estado, fundo: usize) -> Lido<Option<ObjectId>> {
        let pdf = self.pdf;
        let Some(Object::Stream(s)) = pdf.objetos().get(&id) else { return Ok(None) };
        let m = matriz(pdf, &s.dict);
        e.ctm = m.depois(e.ctm);
        e.escrita = m.depois(e.escrita);
        if !e.ctm.boa() {
            return Err(Duvida("uma medida sem tamanho"));
        }
        if let &[x1, y1, x2, y2] = &numeros(pdf, s.dict.get(b"BBox").ok())[..] {
            let caixa = Caixa::de(Caixa { x1, y1, x2, y2 }.cantos().map(|p| e.ctm.ponto(p)));
            e.corte = match (e.corte, caixa) {
                (Some(a), Some(b)) if a.toca(&b) => Some(Caixa { x1: a.x1.max(b.x1), y1: a.y1.max(b.y1), x2: a.x2.min(b.x2), y2: a.y2.min(b.y2) }),
                _ => None,
            };
        }
        // O recorte de um desenho que é só um pedaço da linha tem a medida exata dele.
        let mut d = s.dict.clone();
        let mut recorte_novo = false;
        if let (&[x1, y1, x2, y2], Some(volta)) = (&numeros(pdf, s.dict.get(b"BBox").ok())[..], e.ctm.inversa()) {
            let cantos = Caixa { x1, y1, x2, y2 }.cantos().map(|p| e.ctm.ponto(p));
            if let Some(f) = self.linha_de(&cantos) {
                let c = Caixa::de(cantos.map(|p| volta.ponto(f.levar(p)))).expect("tem quatro cantos");
                d.set("BBox", Object::Array([c.x1, c.y1, c.x2, c.y2].map(Object::Real).to_vec()));
                recorte_novo = true;
            }
        }
        let recursos = pdf.dicionario(&s.dict, "Resources").unwrap_or(de_quem_chama);
        let saida = self.fluxo(&s.content, recursos, e, fundo + 1)?;
        if !saida.mudou && !recorte_novo {
            return Ok(None);
        }
        d.set("Resources", saida.recursos);
        let chave = (id, saida.bytes, format!("{:?} {:?}", d.get(b"Resources"), d.get(b"BBox")));
        if let Some(ja) = self.banca.formas.get(&chave) {
            return Ok(Some(*ja));
        }
        let nova = self.banca.por(Stream::new(d, chave.1.clone()));
        self.banca.formas.insert(chave, nova);
        Ok(Some(nova))
    }

    fn mostrar(&mut self, p: &mut Passeio, c: &Comando) -> Lido<()> {
        const RUIM: Duvida = Duvida("um texto que não se lê");
        if p.bloco.is_none() {
            return Err(Duvida("um texto fora do lugar"));
        }
        if matches!(c.nome, b"'" | b"\"") {
            if let (b"\"", [Valor::Numero(tw), Valor::Numero(tc), _]) = (c.nome, &c.valores[..]) {
                (p.e.texto.tw, p.e.texto.tc) = (*tw, *tc);
                if !p.refaz {
                    (p.e.texto_escrito.tw, p.e.texto_escrito.tc) = (*tw, *tc);
                }
            }
            p.descer([0.0, -p.e.tl]);
        }
        let itens: Vec<Valor> = match c.valores.last() {
            Some(Valor::Lista(v)) => v.clone(),
            Some(t @ Valor::Texto(_)) => vec![t.clone()],
            _ => return Err(RUIM),
        };
        let t = p.e.texto.clone();
        let Some((nome, id)) = &t.letra else { return Err(Duvida("um texto sem letra")) };
        let letra = self.letra(*id)?;
        if t.tr >= 4 && self.plano.is_some_and(|pl| pl.destinos.contains(&Destino::Some)) {
            // O texto serve de recorte para o que vem depois.
            return Err(Duvida("um texto que recorta"));
        }
        let primeiro = self.glifos.len();
        let comeco = p.tm;
        let mut lugares = Vec::new();
        for item in &itens {
            match item {
                Valor::Numero(n) => p.tm = Matriz::mover(-n / 1000.0 * t.tam * t.tz, 0.0).depois(p.tm),
                Valor::Texto(bytes) => {
                    if bytes.len() % letra.largo != 0 {
                        return Err(RUIM);
                    }
                    for codigo in letra.codigos(bytes) {
                        let avanco = letra.largura(codigo);
                        let m = Matriz([t.tam * t.tz, 0.0, 0.0, t.tam, 0.0, t.ts]).depois(p.tm).depois(p.e.ctm);
                        if !m.boa() {
                            return Err(Duvida("uma medida sem tamanho"));
                        }
                        lugares.push(p.tm);
                        let mut g = Glifo { m, avanco, alto: letra.alto, pe: letra.pe, altura: letra.alto - letra.pe, desce: 0.0, grande: false, tinta: None, espaco: letra.e_espaco(codigo), novo: std::mem::take(&mut p.novo), invisivel: matches!(t.tr, 3 | 7), fora: false, letra: *id, codigo };
                        g.fora = !p.e.corte.is_some_and(|c| c.toca(&g.quadro().caixa()));
                        self.glifos.push(g);
                        let palavra = if letra.largo == 1 && codigo == 32 { t.tw } else { 0.0 };
                        p.tm = Matriz::mover((avanco * t.tam + t.tc + palavra) * t.tz, 0.0).depois(p.tm);
                    }
                }
                _ => return Err(RUIM),
            }
        }
        let nova = self.plano.and_then(|pl| pl.letras.get(id));
        if !p.refaz {
            p.chamados.usar("Font", nome);
            if nova.is_none() {
                c.escrever(&mut p.saida);
                return Ok(());
            }
            p.mudou = true;
            if c.nome == b"\"" {
                for (n, comando) in [(t.tw, " Tw\n"), (t.tc, " Tc\n")] {
                    escrever_numero(n, &mut p.saida);
                    p.saida.extend_from_slice(comando.as_bytes());
                }
            }
            if matches!(c.nome, b"'" | b"\"") {
                p.saida.extend_from_slice(b"T*\n");
            }
            return escrever_itens(&itens, &letra, nova, &t, &mut p.saida);
        }
        let destinos = self.plano.map_or(&[][..], |pl| pl.destinos.get(primeiro..self.glifos.len()).unwrap_or(&[]));
        if destinos.iter().all(|d| *d == Destino::Fica) {
            if primeiro == self.glifos.len() {
                return Ok(());
            }
            // Igual ao que era, com o lugar inteiro escrito.
            p.por_o_lugar_se_risca();
            p.escrever_texto(&t);
            let g = &self.glifos[primeiro];
            let (de, para) = (g.origem(), lugar_redondo(g.origem(), g.m));
            p.escrever_tm(comeco.depois(p.e.ctm).movida([para[0] - de[0], para[1] - de[1]]))?;
            return escrever_itens(&itens, &letra, nova, &t, &mut p.saida);
        }
        if !destinos.iter().all(|d| *d == Destino::Some) {
            p.por_o_lugar_se_risca();
            // Sem os espaços que o PDF acrescenta: eles contariam o que havia aqui.
            p.escrever_texto(&Texto { tc: 0.0, tw: 0.0, ..t.clone() });
        }
        self.trecho_novo(p, (&letra, nova), primeiro, &lugares, destinos)
    }

    /// As letras que ficam, uma atrás da outra, cada uma no lugar que o plano lhe deu.
    fn trecho_novo(&self, p: &mut Passeio, letra: (&Letra, Option<&Nova>), primeiro: usize, lugares: &[Matriz], destinos: &[Destino]) -> Lido<()> {
        let mut juntas: Vec<u8> = Vec::new();
        let mut aberto = false;
        // Onde a próxima letra cairia sozinha.
        let mut ponta: Option<Ponto> = None;
        // Quanto o trecho saiu do lugar, para começar num redondo.
        let mut sobra = [0.0, 0.0];
        let fechar = |p: &mut Passeio, juntas: &mut Vec<u8>, aberto: &mut bool| {
            if std::mem::take(aberto) {
                escrever_texto(juntas, &mut p.saida);
                p.saida.extend_from_slice(b"] TJ\n");
                juntas.clear();
            }
        };
        for (i, (&destino, &tm)) in destinos.iter().zip(lugares).enumerate() {
            let g = &self.glifos[primeiro + i];
            let (certo, comeca) = match destino {
                Destino::Some => {
                    fechar(p, &mut juntas, &mut aberto);
                    ponta = None;
                    continue;
                }
                Destino::Fica => (g.origem(), false),
                Destino::Vai { para, comeca } => (para, comeca),
            };
            let eixo = g.m.vetor([1.0, 0.0]);
            let quadrado = eixo[0] * eixo[0] + eixo[1] * eixo[1];
            if quadrado <= 0.0 {
                return Err(Duvida("uma letra sem tamanho"));
            }
            let para = [certo[0] + sobra[0], certo[1] + sobra[1]];
            // Quanto falta, em milésimos da letra, para a ponta chegar ao lugar dela.
            let falta = ponta.map(|q| ((para[0] - q[0]) * eixo[0] + (para[1] - q[1]) * eixo[1]) / quadrado * 1000.0);
            let segue = !comeca && aberto && falta.is_some_and(|f| f.abs() < 20_000.0);
            let onde;
            if segue {
                let ajuste = falta.unwrap_or(0.0).round();
                if ajuste != 0.0 {
                    escrever_texto(&juntas, &mut p.saida);
                    juntas.clear();
                    escrever_numero(-ajuste, &mut p.saida);
                }
                // O arredondado de uma não se soma ao da outra.
                let resto = (falta.unwrap_or(0.0) - ajuste) / 1000.0;
                onde = [para[0] - eixo[0] * resto, para[1] - eixo[1] * resto];
            } else {
                fechar(p, &mut juntas, &mut aberto);
                // As que andaram já têm um lugar redondo.
                onde = if destino == Destino::Fica { lugar_redondo(certo, g.m) } else { certo };
                sobra = [onde[0] - certo[0], onde[1] - certo[1]];
                let de = g.origem();
                p.escrever_tm(tm.depois(p.e.ctm).movida([onde[0] - de[0], onde[1] - de[1]]))?;
                p.saida.push(b'[');
                aberto = true;
            }
            por_codigo(letra.0, letra.1, g.codigo, &mut juntas)?;
            ponta = Some([onde[0] + eixo[0] * g.avanco, onde[1] + eixo[1] * g.avanco]);
        }
        fechar(p, &mut juntas, &mut aberto);
        Ok(())
    }
}

/// Um trecho começa sempre num lugar redondo. O que sobra da conta que cada programa faz depende do que veio antes na
/// página, e com uma lista de nomes daria para conferir qual era.
fn lugar_redondo(p: Ponto, da_letra: Matriz) -> Ponto {
    let passo = PASSO_DO_LUGAR * tamanho(da_letra.vetor([0.0, 1.0]));
    if passo > 0.0 { p.map(|n| redondo(n, passo)) } else { p }
}

fn por_codigo(letra: &Letra, nova: Option<&Nova>, codigo: u32, saida: &mut Vec<u8>) -> Lido<()> {
    match nova {
        Some(n) => n.escrever(codigo, saida).ok_or(Duvida("um sinal que a letra nova não tem")),
        None => {
            letra.escrever(codigo, saida);
            Ok(())
        }
    }
}

/// O mesmo texto, com os mesmos espaços.
fn escrever_itens(itens: &[Valor], letra: &Letra, nova: Option<&Nova>, t: &Texto, saida: &mut Vec<u8>) -> Lido<()> {
    saida.push(b'[');
    for item in itens {
        match item {
            Valor::Numero(n) => escrever_numero(*n, saida),
            Valor::Texto(b) if nova.is_none() => escrever_texto(b, saida),
            Valor::Texto(b) => {
                let mut juntas = Vec::new();
                for codigo in letra.codigos(b) {
                    por_codigo(letra, nova, codigo, &mut juntas)?;
                    // O espaço entre palavras do PDF só vale para o código 32, que a letra nova não usa.
                    if letra.largo == 1 && codigo == 32 && t.tw != 0.0 && t.tam != 0.0 {
                        escrever_texto(&juntas, saida);
                        escrever_numero(-1000.0 * t.tw / t.tam, saida);
                        juntas.clear();
                    }
                }
                if !juntas.is_empty() {
                    escrever_texto(&juntas, saida);
                }
            }
            _ => {}
        }
        saida.push(b' ');
    }
    saida.extend_from_slice(b"] TJ\n");
    Ok(())
}

enum Troca {
    Nada,
    Tirar,
    Por(ObjectId),
}

/// O que se sabe no meio do caminho por um desenho.
struct Passeio<'a> {
    chamados: Chamados<'a>,
    recursos: &'a Dictionary,
    saida: Vec<u8>,
    refaz: bool,
    mudou: bool,
    e: Estado,
    guardados: Vec<Estado>,
    caminho: Caminho,
    caminho_escrito: Vec<u8>,
    /// O traço de agora vai recortar o que vem depois; se `true`, pela regra do par e ímpar.
    recorta: Option<bool>,
    bloco: Option<usize>,
    tm: Matriz,
    linha: Matriz,
    novo: bool,
    fundo: usize,
}

impl Passeio<'_> {
    fn descer(&mut self, [x, y]: Ponto) {
        self.linha = Matriz::mover(x, y).depois(self.linha);
        (self.tm, self.novo) = (self.linha, true);
    }

    /// Escreve o que faltava para o lugar das coisas ser o de verdade.
    fn por_o_lugar(&mut self) {
        self.por_lugar(self.e.ctm);
    }

    fn por_lugar(&mut self, lugar: Matriz) {
        if self.e.escrita.parecida(lugar) {
            return;
        }
        if let Some(volta) = self.e.escrita.inversa() {
            lugar.depois(volta).0.iter().for_each(|n| {
                escrever_numero_fino(*n, &mut self.saida);
                self.saida.push(b' ');
            });
            self.saida.extend_from_slice(b"cm\n");
            self.e.escrita = lugar;
        }
    }

    /// A grossura do risco de uma letra riscada depende do tamanho em que as coisas estão.
    fn por_o_lugar_se_risca(&mut self) {
        if matches!(self.e.texto.tr, 1 | 2 | 5 | 6) {
            self.por_o_lugar();
        }
    }

    fn texto_dito(&mut self, c: &Comando) {
        if !self.refaz {
            self.e.texto_escrito = self.e.texto.clone();
            c.escrever(&mut self.saida);
            if let Some((nome, _)) = &self.e.texto.letra {
                self.chamados.usar("Font", nome);
            }
        }
    }

    fn lugar_dito(&mut self, c: &Comando) {
        if !self.refaz {
            c.escrever(&mut self.saida);
        }
    }

    fn escrever_texto(&mut self, quer: &Texto) {
        let ja = self.e.texto_escrito.clone();
        let mut um = |vale: bool, n: f64, comando: &str| {
            if vale {
                escrever_numero(n, &mut self.saida);
                self.saida.extend_from_slice(comando.as_bytes());
            }
        };
        um(ja.tc != quer.tc, quer.tc, " Tc\n");
        um(ja.tw != quer.tw, quer.tw, " Tw\n");
        um(ja.tz != quer.tz, quer.tz * 100.0, " Tz\n");
        um(ja.ts != quer.ts, quer.ts, " Ts\n");
        um(ja.tr != quer.tr, quer.tr as f64, " Tr\n");
        if let Some((nome, _)) = quer.letra.as_ref().filter(|_| ja.letra != quer.letra || ja.tam != quer.tam) {
            escrever_nome(nome, &mut self.saida);
            self.saida.push(b' ');
            escrever_numero(quer.tam, &mut self.saida);
            self.saida.extend_from_slice(b" Tf\n");
            self.chamados.usar("Font", nome);
        }
        self.e.texto_escrito = quer.clone();
    }

    /// `m`: do texto à página.
    fn escrever_tm(&mut self, m: Matriz) -> Lido<()> {
        let volta = self.e.escrita.inversa().ok_or(Duvida("um lugar achatado"))?;
        m.depois(volta).0.iter().for_each(|n| {
            escrever_numero_fino(*n, &mut self.saida);
            self.saida.push(b' ');
        });
        self.saida.extend_from_slice(b"Tm\n");
        Ok(())
    }
}

/// Numa medida que multiplica as outras, um número pequeno precisa de mais casas.
fn escrever_numero_fino(n: f64, saida: &mut Vec<u8>) {
    if n != 0.0 && n.abs() < 0.01 {
        let escrito = format!("{n:.10}");
        let curto = escrito.trim_end_matches('0').trim_end_matches('.');
        saida.extend_from_slice(if matches!(curto, "-0" | "") { b"0" } else { curto.as_bytes() });
    } else {
        escrever_numero(n, saida);
    }
}

fn escrever_tracejado(tracos: &[f64], fase: f64, saida: &mut Vec<u8>) {
    saida.push(b'[');
    for n in tracos {
        escrever_numero(*n, saida);
        saida.push(b' ');
    }
    saida.extend_from_slice(b"] ");
    escrever_numero(fase, saida);
    saida.extend_from_slice(b" d\n");
}

/// A parte da página que aparece.
pub fn folha(pdf: &Inteiro, indice: usize) -> Caixa {
    let ler = |chave: &str| {
        let v = numeros(pdf, pdf.herdado(pdf.pagina(indice)?, chave));
        let &[x1, y1, x2, y2] = &v[..] else { return None };
        Some(Caixa::from(crate::Quadro { x1, y1, x2, y2 })).filter(|c| c.x2 > c.x1 && c.y2 > c.y1)
    };
    let inteira = ler("MediaBox").unwrap_or(Caixa { x1: 0.0, y1: 0.0, x2: 612.0, y2: 792.0 });
    match ler("CropBox") {
        Some(c) if c.toca(&inteira) => Caixa { x1: c.x1.max(inteira.x1), y1: c.y1.max(inteira.y1), x2: c.x2.min(inteira.x2), y2: c.y2.min(inteira.y2) },
        _ => inteira,
    }
}
