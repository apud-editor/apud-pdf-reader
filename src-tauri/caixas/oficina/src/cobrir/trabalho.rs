//! O trabalho inteiro, em passos curtos ([`Cobrindo::andar`]), para a tela mostrar o andamento e a pessoa poder parar.
//!
//! Cada página se escreve de novo sem o que foi coberto, e depois a cópia pronta se abre e se confere, página por página.
//! A página de que restar dúvida vira imagem, e tudo se refaz e se confere outra vez. Se ainda assim a dúvida continuar,
//! não há cópia.

use super::conferencia::{self, Esperada};
use super::dado::{Cobertos, Dado};
use super::fechar;
use super::fontes::{self, Nova, Refeita};
use super::foto::{da_tela, Chapa};
use super::geometria::{Caixa, Tarja};
use super::leitura::{esconde, ler, usados, Lida, NaTela, Usados};
use super::limpo::{faltam_desenhos, limpar, Ficou, Folha, Titulo};
use super::linhas::{planejar, redondo, Faixa, Mudancas, Pedido};
use super::pagina::{folha, refazer, Banca, Destino, Duvida, Glifo, Plano};
use super::recortes::{arrumar, Arrumada};
use crate::diminuir::em_paralelo;
use crate::falha::{Falha, Motivo};
use crate::inteiro::Inteiro;
use crate::pdfium::{motor, Motor, Pdf};
use crate::Quadro;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::rc::Rc;
use std::time::{Duration, Instant};

/// Quanto dura um passo, mais ou menos.
const PASSO: Duration = Duration::from_millis(250);
/// Quantas vezes se recomeça com mais páginas virando imagem.
const VEZES: usize = 4;
/// Os cantos da tarja são múltiplos disto, em pontos: mais certos que isto, contariam o arredondado de quem fez o PDF.
const PASSO_DA_TARJA: f64 = 0.05;

/// O que a pessoa cobriu numa página, que conta a partir de zero.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trecho {
    pub pagina: usize,
    pub onde: Onde,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Onde {
    /// Da primeira letra à última (que não entra), na lista de [`Cobrindo::letras`].
    Letras(usize, usize),
    Area(Quadro),
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Coberto {
    /// As páginas que viraram imagem, contadas a partir de 1.
    pub imagens: Vec<usize>,
    /// O que se cobriu num lugar e continua à vista em outro, com as páginas.
    pub continuam: Vec<Continua>,
    pub ficou: Ficou,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Continua {
    pub texto: String,
    pub paginas: Vec<usize>,
}

/// O que se guarda de cada página depois de a ler uma vez.
struct Guardada {
    /// `None` quando não se entende o que está escrito nela.
    usados: Option<Usados>,
    texto: String,
    /// Tem texto que ninguém vê.
    escondido: bool,
}

pub struct Cobrindo {
    original: Rc<[u8]>,
    senha: String,
    /// O mesmo PDF, escrito de novo só com o que aparece, e ele em bytes, para o PDFium.
    base: Inteiro,
    bytes: Rc<[u8]>,
    folhas: Vec<Folha>,
    sumario: Vec<Titulo>,
    rotulos: Vec<(i64, Dictionary, String)>,
    ficou: Ficou,
    banca: Banca,
    guardadas: Vec<Option<Guardada>>,
    /// As letras que o texto dos fundos repetidos e das letras desenhadas usa: nelas não se mexe.
    presas: BTreeSet<ObjectId>,
    /// De cada letra, as que dividem com ela um pedaço do arquivo.
    irmas: HashMap<ObjectId, Rc<BTreeSet<ObjectId>>>,
    tentativa: Option<Tentativa>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Passo {
    Planejar(usize),
    Letras,
    Refazer(usize),
    Fotografar(usize),
    Juntar,
    Conferir(usize),
    Procurar,
    Pronto,
}

struct Tentativa {
    passo: Passo,
    vez: usize,
    trechos: BTreeMap<usize, Vec<Onde>>,
    /// De cada página em que algo sai: as letras que ficam e o texto que resta.
    depois: BTreeMap<usize, (Usados, String)>,
    /// As letras do PDF que perderam algum sinal.
    tocadas: BTreeSet<ObjectId>,
    dados: Vec<Dado>,
    /// Os que a pessoa escolheu pelas palavras, e não por uma área.
    escolhidos: Vec<Dado>,
    /// Cobriu-se algo que não dá para ler, e que não se pode procurar nos outros lugares.
    as_cegas: bool,
    cobertos: Cobertos,
    imagens: BTreeMap<usize, &'static str>,
    /// Onde ficaram as tarjas nas que já viraram.
    fotos: BTreeMap<usize, Arrumada>,
    novas: HashMap<ObjectId, Nova>,
    trocas: BTreeMap<ObjectId, Object>,
    /// O que apareceu de errado na conferência desta vez.
    estranhas: BTreeMap<usize, &'static str>,
    copia: Rc<[u8]>,
    foi: f64,
}

/// O que muda numa página.
struct Preparada {
    lida: Lida,
    mudancas: Mudancas,
}

impl Cobrindo {
    pub fn nova(original: Vec<u8>, senha: &str) -> Result<Self, Falha> {
        let motor = motor()?;
        let limpo = {
            let pdf = motor.abrir(&original, Some(senha))?;
            let de = Inteiro::mesmo_assinado(&original, senha, &pdf)?;
            if faltam_desenhos(&de) {
                // O formulário que só tem os valores: o PDFium desenha o que falta.
                let com = pdf.com_os_desenhos()?;
                let mut com = Inteiro::mesmo_assinado(&com, "", &motor.abrir(&com, None)?)?;
                com.cifrar_como(&de);
                limpar(&com)
            } else {
                limpar(&de)
            }
        };
        let base = limpo.pdf;
        let bytes = base.escrever(&BTreeMap::new(), None)?;
        let (presas, irmas) = (letras_presas(&base), letras_irmas(&base));
        let (banca, quantas) = (Banca::nova(&base), base.paginas().len());
        // As duas leituras do mesmo arquivo têm de dar no mesmo.
        if motor.abrir(&bytes, None)?.paginas() != quantas {
            return Err(Falha::nova(Motivo::Estrutura, "o PDF limpo tem outro número de páginas"));
        }
        Ok(Self {
            original: original.into(),
            senha: senha.into(),
            base,
            bytes: bytes.into(),
            folhas: limpo.paginas,
            sumario: limpo.sumario,
            rotulos: limpo.rotulos,
            ficou: limpo.ficou,
            banca,
            guardadas: (0..quantas).map(|_| None).collect(),
            presas,
            irmas,
            tentativa: None,
        })
    }

    pub fn paginas(&self) -> usize {
        self.folhas.len()
    }

    /// As letras das páginas a partir de `de`, quantas couberem no tempo de um passo. Devolve a primeira que faltou.
    pub fn letras(&mut self, de: usize) -> Result<(usize, Vec<Vec<NaTela>>), Falha> {
        let (motor, comeco) = (motor()?, Instant::now());
        let bytes = self.bytes.clone();
        let pdf = motor.abrir(&bytes, None)?;
        let mut i = de.min(self.paginas());
        let mut saida = Vec::new();
        while i < self.paginas() && (saida.is_empty() || comeco.elapsed() < PASSO) {
            let lida = ler(&motor, &pdf, &self.base, &mut self.banca, i);
            self.guardadas[i] = Some(guardar(&lida, self.folhas[i].duvida));
            saida.push(lida.letras);
            i += 1;
        }
        Ok((i, saida))
    }

    /// Começa uma cópia nova. O que se fez da anterior se perde.
    pub fn cobrir(&mut self, trechos: Vec<Trecho>) -> Result<(), Falha> {
        let mut por_pagina: BTreeMap<usize, Vec<Onde>> = BTreeMap::new();
        for t in trechos {
            if t.pagina >= self.paginas() {
                return Err(Falha::nova(Motivo::PedidoErrado, "a página não existe"));
            }
            por_pagina.entry(t.pagina).or_default().push(t.onde);
        }
        if por_pagina.is_empty() {
            return Err(Falha::nova(Motivo::PedidoErrado, "nada para cobrir"));
        }
        self.tentativa = Some(Tentativa {
            passo: Passo::Planejar(0),
            vez: 0,
            trechos: por_pagina,
            depois: BTreeMap::new(),
            tocadas: BTreeSet::new(),
            dados: Vec::new(),
            escolhidos: Vec::new(),
            as_cegas: false,
            cobertos: Cobertos::default(),
            imagens: BTreeMap::new(),
            fotos: BTreeMap::new(),
            novas: HashMap::new(),
            trocas: BTreeMap::new(),
            estranhas: BTreeMap::new(),
            copia: Rc::default(),
            foi: 0.0,
        });
        Ok(())
    }

    /// Um pedaço do trabalho. Devolve quanto já foi, de 0 a 1.
    pub fn andar(&mut self) -> Result<f64, Falha> {
        let mut t = self.tentativa.take().ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "nada para cobrir"))?;
        let motor = motor()?;
        let comeco = Instant::now();
        while t.passo != Passo::Pronto && comeco.elapsed() < PASSO {
            self.um_passo(&motor, &mut t, comeco)?;
        }
        let n = self.paginas().max(1) as f64;
        let foi = match t.passo {
            Passo::Planejar(i) => 0.1 * i as f64 / n,
            Passo::Letras => 0.1,
            Passo::Refazer(i) => 0.15 + 0.25 * i as f64 / n,
            Passo::Fotografar(_) => 0.4,
            Passo::Juntar => 0.45,
            Passo::Conferir(i) => 0.55 + 0.4 * i as f64 / n,
            Passo::Procurar => 0.95,
            Passo::Pronto => 1.0,
        };
        // Quando é preciso recomeçar, o andamento espera em vez de voltar.
        t.foi = t.foi.max(foi);
        let foi = t.foi;
        self.tentativa = Some(t);
        Ok(foi)
    }

    pub fn acabar(&mut self) -> Result<(Coberto, Vec<u8>), Falha> {
        let t = self.tentativa.take().filter(|t| t.passo == Passo::Pronto).ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "a cópia ainda não está pronta"))?;
        let mut continuam: Vec<Continua> = Vec::new();
        for d in &t.escolhidos {
            let paginas: Vec<usize> = (0..self.paginas()).filter(|i| d.esta_em(self.resto(&t, *i))).map(|i| i + 1).collect();
            if !paginas.is_empty() {
                continuam.push(Continua { texto: d.texto.clone(), paginas });
            }
        }
        Ok((Coberto { imagens: t.imagens.keys().map(|i| i + 1).collect(), continuam, ficou: self.ficou.clone() }, t.copia.to_vec()))
    }

    /// O texto que resta numa página. Numa que virou imagem ele se vê, mas não se lê mais.
    fn resto<'a>(&'a self, t: &'a Tentativa, i: usize) -> &'a str {
        match t.depois.get(&i) {
            Some((_, texto)) => texto,
            None => self.guardadas[i].as_ref().map_or("", |g| &g.texto),
        }
    }

    fn um_passo(&mut self, motor: &Motor, t: &mut Tentativa, comeco: Instant) -> Result<(), Falha> {
        let paginas = self.paginas();
        let (original, bytes, senha) = (self.original.clone(), self.bytes.clone(), self.senha.clone());
        t.passo = match t.passo {
            Passo::Planejar(mut i) => {
                let pdf = motor.abrir(&bytes, None)?;
                while i < paginas && comeco.elapsed() < PASSO {
                    self.planejar_pagina(motor, &pdf, t, i);
                    i += 1;
                }
                if i < paginas {
                    Passo::Planejar(i)
                } else {
                    let dados = std::mem::take(&mut t.dados);
                    t.cobertos = Cobertos::novos(dados, (0..paginas).map(|i| self.resto(t, i)), t.as_cegas);
                    // O arquivo de uma letra também tem textos: o nome dela, o de quem a fez.
                    t.tocadas.extend(self.letras_que_dizem(&t.cobertos.dados));
                    Passo::Letras
                }
            }
            Passo::Letras => {
                self.fazer_letras(t)?;
                Passo::Refazer(0)
            }
            Passo::Refazer(mut i) => {
                let pdf = motor.abrir(&bytes, None)?;
                while i < paginas && comeco.elapsed() < PASSO {
                    if let Err(d) = self.refazer_pagina(motor, &pdf, t, i) {
                        t.estranhas.insert(i, d.0);
                    }
                    i += 1;
                }
                if i < paginas {
                    Passo::Refazer(i)
                } else if t.estranhas.is_empty() {
                    Passo::Fotografar(0)
                } else {
                    self.recomecar(t)?
                }
            }
            Passo::Fotografar(n) => match t.imagens.keys().nth(n).copied() {
                None => Passo::Juntar,
                Some(i) => {
                    let pdf = motor.abrir(&original, Some(&senha))?;
                    self.fotografar_pagina(motor, &pdf, t, i)?;
                    Passo::Fotografar(n + 1)
                }
            },
            Passo::Juntar => {
                self.juntar(t)?;
                Passo::Conferir(0)
            }
            Passo::Conferir(mut i) => {
                let copia = t.copia.clone();
                let (antes, base) = (motor.abrir(&original, Some(&senha))?, motor.abrir(&bytes, None)?);
                let depois = motor.abrir(&copia, Some(&senha))?;
                if depois.paginas() != paginas {
                    return Err(Falha::nova(Motivo::Estrutura, "a cópia tem outro número de páginas"));
                }
                while i < paginas && comeco.elapsed() < PASSO {
                    if let Some(estranho) = self.conferir_pagina(motor, [&antes, &base, &depois], t, i)? {
                        t.estranhas.insert(i, estranho);
                    }
                    i += 1;
                }
                if i < paginas {
                    Passo::Conferir(i)
                } else if t.estranhas.is_empty() {
                    Passo::Procurar
                } else {
                    self.recomecar(t)?
                }
            }
            Passo::Procurar => {
                let copia = Inteiro::mesmo_assinado(&t.copia, &senha, &motor.abrir(&t.copia, Some(&senha))?)?;
                let a_vista: Vec<&str> = (0..paginas).filter(|i| !t.imagens.contains_key(i)).map(|i| self.resto(t, i)).collect();
                let mut achados: BTreeSet<ObjectId> = conferencia::procurar(&copia, &t.cobertos.dados, &a_vista).into_iter().collect();
                let solto = conferencia::solto_no_arquivo(&t.copia, &t.cobertos.dados, &a_vista);
                if !achados.is_empty() {
                    let mut em_paginas = BTreeSet::new();
                    for (i, id) in copia.paginas().iter().enumerate() {
                        let mut da_pagina = alcance(&copia, *id);
                        if !da_pagina.is_disjoint(&achados) {
                            t.estranhas.insert(i, "o que foi coberto ainda está num pedaço dela");
                            em_paginas.append(&mut da_pagina);
                        }
                    }
                    achados.retain(|id| !em_paginas.contains(id));
                }
                if solto || !achados.is_empty() {
                    return Err(Falha::nova(Motivo::Estrutura, "o que foi coberto ainda está no arquivo"));
                }
                if t.estranhas.is_empty() {
                    Passo::Pronto
                } else {
                    self.recomecar(t)?
                }
            }
            Passo::Pronto => Passo::Pronto,
        };
        Ok(())
    }

    /// As páginas de que restou dúvida viram imagem, e o resto se faz de novo.
    fn recomecar(&mut self, t: &mut Tentativa) -> Result<Passo, Falha> {
        t.vez += 1;
        let repetida = t.estranhas.iter().find(|(i, _)| t.imagens.contains_key(i));
        if let Some((i, motivo)) = repetida.or(t.estranhas.first_key_value()).filter(|_| repetida.is_some() || t.vez > VEZES) {
            return Err(Falha::nova(Motivo::Estrutura, format!("página {}: {motivo}", i + 1)));
        }
        let novas = std::mem::take(&mut t.estranhas);
        t.imagens.extend(novas);
        Ok(Passo::Letras)
    }

    fn letras_que_dizem(&self, dados: &[Dado]) -> Vec<ObjectId> {
        let procura = conferencia::Procura::nova(dados);
        let letras: Vec<ObjectId> = self.base.objetos().iter().filter(|(_, o)| e_letra(o)).map(|(id, _)| *id).collect();
        let base = &self.base;
        em_paralelo(&letras, |id| {
            let diz = alcance(base, *id).iter().filter_map(|i| base.objetos().get(i)).any(|o| o.as_stream().is_ok() && procura.no_objeto(base, o));
            diz.then_some(*id)
        }).into_iter().flatten().collect()
    }

    fn preparar(&mut self, motor: &Motor, pdf: &Pdf, t: &Tentativa, i: usize) -> Preparada {
        let lida = ler(motor, pdf, &self.base, &mut self.banca, i);
        let trechos = t.trechos.get(&i).map_or(&[][..], |v| v);
        let Ok(o) = &lida.olhada else { return Preparada { lida, mudancas: Mudancas::default() } };
        let pedidos: Vec<Pedido> = trechos.iter().map(|onde| match onde {
            Onde::Letras(de, ate) => Pedido::Letras(lida.letras.get(*de..*ate).unwrap_or(&[]).iter().filter_map(|l| l.glifo).collect()),
            Onde::Area(q) => Pedido::Area((*q).into()),
        }).collect();
        let mut mudancas = planejar(&o.glifos, &pedidos, &o.figuras);
        // O que está no arquivo e ninguém vê sai sempre: podia ser o dado de novo.
        for (g, destino) in o.glifos.iter().zip(&mut mudancas.destinos) {
            if esconde(g, &o.figuras) {
                *destino = Destino::Some;
            }
        }
        Preparada { lida, mudancas }
    }

    fn sem_nome(&mut self, g: &Glifo) -> bool {
        self.banca.letra(&self.base, g.letra).is_some_and(|l| l.sem_nome(g.codigo))
    }

    /// Como o PDFium tem de ler esta letra na cópia.
    fn na_copia(&mut self, t: &Tentativa, g: &Glifo, l: &NaTela) -> Vec<Option<char>> {
        // Quando ele não sabe que letra é, lê o código dela; feita de novo, ela ganhou outro código, e o que o nome diz.
        let Some(letra) = self.banca.letra(&self.base, g.letra) else { return vec![Some(l.sinal)] };
        let Some(codigo) = l.so_o_codigo else { return vec![(!letra.composta || !letra.sem_nome(g.codigo)).then_some(l.sinal)] };
        match (t.novas.get(&g.letra), letra.texto(g.codigo)) {
            (None, _) if !letra.composta => vec![Some(codigo)],
            (Some(_), Some(texto)) => char::decode_utf16(texto.iter().copied()).map(|c| Some(c.unwrap_or('\u{fffd}'))).collect(),
            (Some(nova), None) if !letra.composta && nova.largo == 1 => vec![nova.codigos.get(&g.codigo).and_then(|c| char::from_u32(*c))],
            _ => vec![None],
        }
    }

    /// Uma letra que esta página usa se fez de novo.
    fn tem_letra_nova(&self, t: &Tentativa, i: usize) -> bool {
        self.guardadas[i].as_ref().and_then(|g| g.usados.as_ref()).is_some_and(|u| u.iter().any(|(id, _)| t.novas.contains_key(id)))
    }

    fn planejar_pagina(&mut self, motor: &Motor, pdf: &Pdf, t: &mut Tentativa, i: usize) {
        let guardada = self.guardadas[i].is_some();
        let trechos = t.trechos.get(&i).cloned().unwrap_or_default();
        if guardada && trechos.is_empty() && !self.guardadas[i].as_ref().is_some_and(|g| g.escondido) {
            return;
        }
        let Preparada { lida, mudancas } = self.preparar(motor, pdf, t, i);
        if !guardada {
            self.guardadas[i] = Some(guardar(&lida, self.folhas[i].duvida));
        }
        // O que se escolheu, por escrito, para se procurar nos outros lugares.
        let mut coberta = vec![false; lida.letras.len()];
        // Atrás de uma foto o texto é o que um programa achou que leu, e pode ter erros.
        let legivel: Vec<bool> = lida.letras.iter().map(|l| {
            let glifo = l.glifo.zip(lida.olhada.as_ref().ok()).map(|(g, o)| &o.glifos[g]);
            l.suposta || glifo.is_some_and(|g| !g.invisivel && !self.sem_nome(g))
        }).collect();
        for onde in &trechos {
            match onde {
                Onde::Letras(de, ate) => {
                    let quais = *de.min(&lida.letras.len())..*ate.min(&lida.letras.len());
                    coberta[quais.clone()].fill(true);
                    if !legivel[quais.clone()].iter().all(|l| *l) {
                        t.as_cegas = true;
                    }
                    let texto: String = lida.letras[quais].iter().map(|l| l.sinal).collect();
                    t.escolhidos.extend(Dado::novo(&texto).filter(|d| !t.escolhidos.contains(d)));
                    t.dados.extend(Dado::novo(&texto).filter(|d| !t.dados.contains(d)));
                }
                Onde::Area(q) => {
                    let area = Tarja::reta((*q).into());
                    let mut texto = String::new();
                    t.as_cegas |= match &lida.olhada {
                        Ok(o) => o.figuras.iter().any(|f| f.toca(&(*q).into())) || {
                            let mut embaixo = lida.letras.iter().zip(&legivel).filter(|(l, _)| !l.suposta && !l.sinal.is_whitespace() && area.tem(l.quadro.meio())).peekable();
                            embaixo.peek().is_none() || embaixo.any(|(_, legivel)| !legivel)
                        },
                        Err(_) => true,
                    };
                    for (l, coberta) in lida.letras.iter().zip(&mut coberta) {
                        if l.suposta {
                            texto.push(l.sinal);
                        } else if area.tem(l.quadro.meio()) {
                            *coberta = true;
                            texto.push(l.sinal);
                        } else {
                            texto.push('\n');
                        }
                    }
                    for linha in texto.split(['\r', '\n']) {
                        t.dados.extend(Dado::novo(linha).filter(|d| !t.dados.contains(d)));
                    }
                }
            }
        }
        let destinos = &mudancas.destinos;
        let some = |g: Option<usize>| g.is_some_and(|g| destinos.get(g) == Some(&Destino::Some));
        // Onde algo saiu fica uma marca, para o que sobrou de um lado não se juntar ao do outro.
        let resto = lida.letras.iter().zip(&coberta).map(|(l, c)| if *c || some(l.glifo) { '\u{1}' } else { l.sinal }).collect();
        match &lida.olhada {
            Ok(o) if !self.folhas[i].duvida && !mudancas.duvida => {
                for (g, _) in o.glifos.iter().zip(destinos).filter(|(_, d)| **d == Destino::Some) {
                    t.tocadas.insert(g.letra);
                }
                t.depois.insert(i, (usados(&o.glifos, |k| destinos[k] != Destino::Some), resto));
            }
            olhada => {
                t.depois.insert(i, (Usados::new(), resto));
                if !trechos.is_empty() {
                    t.imagens.insert(i, olhada.as_ref().err().map_or("a página não se entendeu inteira", |d| d.0));
                }
            }
        }
    }

    /// As letras que uma página usa, mesmo quando não se sabe quais sinais.
    fn da_pagina(&self, i: usize) -> BTreeSet<ObjectId> {
        match self.guardadas[i].as_ref().and_then(|g| g.usados.as_ref()) {
            Some(u) => u.iter().map(|(id, _)| *id).collect(),
            None => letras_de(&self.base, self.folhas[i].id),
        }
    }

    /// Faz de novo as letras que perderam algum sinal. Onde uma não dá para refazer, as páginas dela viram imagem.
    fn fazer_letras(&mut self, t: &mut Tentativa) -> Result<(), Falha> {
        let paginas = self.paginas();
        let das_paginas: Vec<BTreeSet<ObjectId>> = (0..paginas).map(|i| self.da_pagina(i)).collect();
        'de_novo: loop {
            self.banca.recomecar();
            (t.novas, t.trocas) = (HashMap::new(), BTreeMap::new());
            for i in t.imagens.keys() {
                t.tocadas.extend(&das_paginas[*i]);
            }
            // O pedaço que duas letras dividem (o arquivo dos desenhos, a lista dos sinais) diz o que qualquer uma delas usava.
            for id in t.tocadas.clone() {
                t.tocadas.extend(self.irmas.get(&id).into_iter().flat_map(|irmas| irmas.iter()));
            }
            for (ordem, id) in t.tocadas.clone().into_iter().enumerate() {
                let quem_usa = || (0..paginas).filter(|i| !t.imagens.contains_key(i) && das_paginas[*i].contains(&id));
                let sem_leitura: Vec<usize> = quem_usa().filter(|i| self.guardadas[*i].as_ref().is_none_or(|g| g.usados.is_none())).collect();
                if !sem_leitura.is_empty() {
                    t.imagens.extend(sem_leitura.into_iter().map(|i| (i, "uma letra dela perdeu sinais")));
                    continue 'de_novo;
                }
                let (mut ficam, mut vistos) = (Vec::new(), BTreeSet::new());
                for i in quem_usa() {
                    let usados = t.depois.get(&i).map(|d| &d.0).or_else(|| self.guardadas[i].as_ref()?.usados.as_ref());
                    for c in usados.into_iter().flatten().filter(|u| u.0 == id).flat_map(|u| &u.1) {
                        if vistos.insert(*c) {
                            ficam.push(*c);
                        }
                    }
                }
                if ficam.is_empty() && !self.presas.contains(&id) {
                    continue;
                }
                let refeita = match self.banca.letra(&self.base, id) {
                    Some(letra) if !self.presas.contains(&id) => fontes::refazer(&self.base, &letra, &ficam, ordem, t.cobertos.as_cegas(), &mut || self.banca.numero()),
                    _ => None,
                };
                match refeita {
                    Some(Refeita::Mesma { objeto, outros }) => {
                        t.trocas.extend(outros);
                        t.trocas.insert(id, objeto);
                    }
                    Some(Refeita::Outra(mut nova)) => {
                        t.trocas.extend(std::mem::take(&mut nova.outros));
                        t.trocas.insert(id, std::mem::replace(&mut nova.objeto, Object::Null));
                        t.novas.insert(id, nova);
                    }
                    None => {
                        let quais: Vec<usize> = quem_usa().collect();
                        if quais.is_empty() {
                            continue;
                        }
                        t.imagens.extend(quais.into_iter().map(|i| (i, "uma letra dela não se refaz")));
                        continue 'de_novo;
                    }
                }
            }
            return Ok(());
        }
    }

    fn refazer_pagina(&mut self, motor: &Motor, pdf: &Pdf, t: &mut Tentativa, i: usize) -> Result<(), Duvida> {
        if t.imagens.contains_key(&i) {
            return Ok(());
        }
        let id = self.folhas[i].id;
        let mut nova = None;
        let mut mudancas = Mudancas::default();
        if t.depois.contains_key(&i) || self.tem_letra_nova(t, i) {
            let p = self.preparar(motor, pdf, t, i);
            mudancas = p.mudancas;
            let olhada = p.lida.olhada?;
            let plano = Plano { destinos: &mudancas.destinos, tarjas: &mudancas.tarjas, faixas: &mudancas.faixas, letras: &t.novas };
            let mut r = refazer(motor, &self.base, &mut self.banca, i, &olhada, &plano)?;
            desenhar_tarjas(&mudancas.tarjas, &mut r.desenho);
            let desenho = self.banca.por(Stream::new(Dictionary::new(), r.desenho));
            nova = Some(fechar::com_outro_desenho(&self.base, id, desenho, r.recursos));
        }
        let links = fechar::links(&self.folhas[i].links, &mudancas.tarjas, &mudancas.faixas, &t.cobertos);
        self.por_links(t, i, nova, links);
        Ok(())
    }

    fn por_links(&self, t: &mut Tentativa, i: usize, nova: Option<Dictionary>, links: Vec<Object>) {
        if links.is_empty() && nova.is_none() {
            return;
        }
        let id = self.folhas[i].id;
        let mut pagina = nova.unwrap_or_else(|| self.base.pagina(i).cloned().unwrap_or_default());
        if !links.is_empty() {
            pagina.set("Annots", links);
        }
        t.trocas.insert(id, pagina.into());
    }

    fn fotografar_pagina(&mut self, motor: &Motor, original: &Pdf, t: &mut Tentativa, i: usize) -> Result<(), Falha> {
        let mut chapa = Chapa::nova(original, i, folha(&self.base, i), self.giro(i))?;
        let bytes = self.bytes.clone();
        let pdf = motor.abrir(&bytes, None)?;
        let lida = ler(motor, &pdf, &self.base, &mut self.banca, i);
        let trechos = t.trechos.get(&i).map_or(&[][..], |v| v);
        let arrumada = match pdf.pagina(i) {
            Some(p) if !trechos.is_empty() => arrumar(&p, &mut chapa, &lida.letras, trechos)?,
            _ => Arrumada::default(),
        };
        chapa.tapar(&arrumada.tarjas);
        let foto = chapa.revelar()?;
        let figura = self.banca.por(foto.figura);
        let mut desenho = b"q\n".to_vec();
        for n in foto.lugar.0 {
            super::desenho::escrever_numero(n, &mut desenho);
            desenho.push(b' ');
        }
        desenho.extend_from_slice(b"cm\n/X1 Do\nQ\n");
        desenhar_tarjas(&arrumada.tarjas, &mut desenho);
        let desenho = self.banca.por(Stream::new(Dictionary::new(), desenho));
        let (mut recursos, mut figuras) = (Dictionary::new(), Dictionary::new());
        figuras.set("X1", figura);
        recursos.set("XObject", figuras);
        let nova = fechar::com_outro_desenho(&self.base, self.folhas[i].id, desenho, recursos);
        let links = fechar::links(&self.folhas[i].links, &arrumada.tarjas, &arrumada.faixas, &t.cobertos);
        self.por_links(t, i, Some(nova), links);
        t.fotos.insert(i, arrumada);
        Ok(())
    }

    fn juntar(&mut self, t: &mut Tentativa) -> Result<(), Falha> {
        let raiz = self.base.raiz();
        let mut catalogo = self.base.catalogo().cloned().unwrap_or_default();
        if let Some((comeco, objetos)) = fechar::sumario(&self.sumario, &t.cobertos, || self.banca.numero()) {
            t.trocas.extend(objetos);
            catalogo.set("Outlines", comeco);
        }
        if let Some(r) = fechar::rotulos(&self.rotulos, &t.cobertos) {
            catalogo.set("PageLabels", r);
        }
        t.trocas.insert(raiz, catalogo.into());
        let mut trocas = std::mem::take(&mut t.trocas);
        trocas.append(&mut self.banca.novos);
        let mut pdf = fechar::juntar(&self.base, trocas);
        conferencia::trocar_nomes(&mut pdf, &t.cobertos.dados);
        fechar::apertar_tudo(&mut pdf);
        t.copia = pdf.escrever(&BTreeMap::new(), pdf.cifra())?.into();
        Ok(())
    }

    fn conferir_pagina(&mut self, motor: &Motor, [antes, base, depois]: [&Pdf; 3], t: &Tentativa, i: usize) -> Result<Option<&'static str>, Falha> {
        let imagem = t.imagens.contains_key(&i);
        let mut fora: Vec<Caixa> = self.folhas[i].tirados.clone();
        let esperada = if imagem {
            let Arrumada { tarjas, faixas } = t.fotos.get(&i).cloned().unwrap_or_default();
            fora.extend(faixas.iter().flat_map(Faixa::caixas));
            Esperada { letras: Vec::new(), tarjas, imagem }
        } else if t.depois.contains_key(&i) || self.tem_letra_nova(t, i) {
            let Preparada { lida, mudancas } = self.preparar(motor, base, t, i);
            fora.extend(mudancas.faixas.iter().flat_map(Faixa::caixas));
            let mut letras = Vec::new();
            for (l, i) in lida.letras.iter().filter_map(|l| Some((l, l.glifo?))) {
                let (Ok(o), Some(destino)) = (&lida.olhada, mudancas.destinos.get(i)) else { continue };
                let g = &o.glifos[i];
                let para = match destino {
                    Destino::Some => continue,
                    Destino::Fica => g.origem(),
                    Destino::Vai { para, .. } => *para,
                };
                letras.extend(self.na_copia(t, g, l).into_iter().map(|c| (c, para)));
            }
            Esperada { letras, tarjas: mudancas.tarjas, imagem }
        } else {
            let lidas = base.pagina(i).and_then(|p| p.letras_lidas()).unwrap_or_default();
            Esperada { letras: lidas.iter().filter(|l| !l.suposta).map(|l| (Some(l.sinal), l.origem)).collect(), tarjas: Vec::new(), imagem }
        };
        conferencia::pagina(antes, depois, i, da_tela(folha(&self.base, i), self.giro(i)), &esperada, &fora)
    }

    /// Quanto a página se vira para se ler, em graus.
    fn giro(&self, i: usize) -> i64 {
        self.base.pagina(i).and_then(|p| self.base.herdado(p, "Rotate")?.as_i64().ok()).unwrap_or(0)
    }
}

fn guardar(lida: &Lida, duvida: bool) -> Guardada {
    let olhada = lida.olhada.as_ref().ok().filter(|_| !duvida);
    Guardada {
        usados: olhada.map(|o| usados(&o.glifos, |_| true)),
        texto: lida.letras.iter().map(|l| l.sinal).collect(),
        escondido: olhada.is_some_and(|o| o.glifos.iter().any(|g| esconde(g, &o.figuras))),
    }
}

/// #262626, a cor da tarja na tela.
fn desenhar_tarjas(tarjas: &[Tarja], saida: &mut Vec<u8>) {
    if tarjas.is_empty() {
        return;
    }
    saida.extend_from_slice(b"q\n0.149 0.149 0.149 rg\n");
    for t in tarjas {
        for (i, p) in t.cantos().iter().enumerate() {
            for n in p {
                super::desenho::escrever_numero(redondo(*n, PASSO_DA_TARJA), saida);
                saida.push(b' ');
            }
            saida.extend_from_slice(if i == 0 { b"m\n" } else { b"l\n" });
        }
        saida.extend_from_slice(b"h f\n");
    }
    saida.extend_from_slice(b"Q\n");
}

/// Tudo a que se chega a partir de um objeto, sem voltar para as outras páginas.
fn alcance(pdf: &Inteiro, id: ObjectId) -> BTreeSet<ObjectId> {
    let (mut vistos, mut por_ver) = (BTreeSet::new(), vec![id]);
    while let Some(id) = por_ver.pop() {
        if !vistos.insert(id) {
            continue;
        }
        let Some(o) = pdf.objetos().get(&id) else { continue };
        let mae = match o {
            Object::Dictionary(d) => d.get(b"Parent").and_then(Object::as_reference).ok(),
            _ => None,
        };
        let mut quais = Vec::new();
        super::figuras::referencias(o, &mut quais);
        por_ver.extend(quais.into_iter().filter(|r| Some(*r) != mae && !pdf.paginas().contains(r)));
    }
    vistos
}

fn e_letra(o: &Object) -> bool {
    o.as_dict().and_then(|d| d.get(b"Type")).and_then(Object::as_name).is_ok_and(|t| t == b"Font")
}

fn letras_de(pdf: &Inteiro, id: ObjectId) -> BTreeSet<ObjectId> {
    alcance(pdf, id).into_iter().filter(|id| pdf.objetos().get(id).is_some_and(e_letra)).collect()
}

/// As letras que dividem algum pedaço, em grupos. As que uma letra desenhada chama por dentro não contam.
fn letras_irmas(pdf: &Inteiro) -> HashMap<ObjectId, Rc<BTreeSet<ObjectId>>> {
    #[derive(PartialEq, Eq, Hash)]
    enum Pedaco {
        Objeto(ObjectId),
        /// Há programas que fazem uma lista só, com os sinais de todas as letras do texto.
        Sinais(String),
    }
    let (mut grupos, mut de_qual): (Vec<BTreeSet<ObjectId>>, HashMap<Pedaco, usize>) = (Vec::new(), HashMap::new());
    for (id, o) in pdf.objetos().iter().filter(|(_, o)| e_letra(o)) {
        let Object::Dictionary(d) = o else { continue };
        let mut dela = d.clone();
        dela.remove(b"Resources");
        let mut quais = Vec::new();
        super::figuras::referencias(&dela.into(), &mut quais);
        let com_algo = |p: &ObjectId| matches!(pdf.objetos().get(p), Some(Object::Dictionary(_) | Object::Array(_) | Object::Stream(_)));
        let mut pedacos: Vec<Pedaco> = quais.into_iter().flat_map(|r| alcance(pdf, r)).filter(com_algo).map(Pedaco::Objeto).collect();
        let sinais = pdf.dicionario(d, "Encoding").and_then(|e| pdf.campo(e, "Differences"));
        pedacos.extend(sinais.map(|s| Pedaco::Sinais(format!("{s:?}"))));

        let achados: BTreeSet<usize> = pedacos.iter().filter_map(|p| de_qual.get(p).copied()).collect();
        let deste = achados.first().copied().unwrap_or_else(|| {
            grupos.push(BTreeSet::new());
            grupos.len() - 1
        });
        grupos[deste].insert(*id);
        for outro in achados.into_iter().skip(1) {
            let mut letras = std::mem::take(&mut grupos[outro]);
            grupos[deste].append(&mut letras);
            de_qual.values_mut().filter(|g| **g == outro).for_each(|g| *g = deste);
        }
        de_qual.extend(pedacos.into_iter().map(|p| (p, deste)));
    }
    grupos.into_iter().filter(|g| g.len() > 1).map(Rc::new).flat_map(|g| g.iter().map(|id| (*id, g.clone())).collect::<Vec<_>>()).collect()
}

fn letras_presas(pdf: &Inteiro) -> BTreeSet<ObjectId> {
    let mut presas = BTreeSet::new();
    for (id, o) in pdf.objetos() {
        let (d, de_dentro) = match o {
            Object::Stream(s) if s.dict.has(b"PatternType") => (&s.dict, true),
            Object::Dictionary(d) if d.get(b"Subtype").and_then(Object::as_name).is_ok_and(|n| n == b"Type3") => (d, true),
            _ => continue,
        };
        if de_dentro && d.has(b"Resources") {
            presas.extend(letras_de(pdf, *id).into_iter().filter(|l| l != id));
        }
    }
    presas
}
