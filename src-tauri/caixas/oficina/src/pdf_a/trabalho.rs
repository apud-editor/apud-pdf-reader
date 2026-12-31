//! O trabalho inteiro, em passos: arrumar, escrever, conferir pelas regras e comparar cada página com a do original. A
//! página que não passa vira imagem, e tudo se escreve e se confere de novo. Se ainda assim faltar algo, não há cópia.

use super::anotacoes::{self, Mexidos};
use super::conferir::desenhos::{conteudo, onde, Desenhos, Uso};
use super::conferir::{conferir, letras, Olhar};
use super::letra::{do_computador, Oficio};
use super::{anexos, arrumar, cores, desenho, ficha, imagem, tamanho, Convertido, Ficou};
use crate::cobrir::fechar::apertar_tudo;
use crate::cobrir::limpo::{aberto, faltam_desenhos, nome, numeros};
use crate::cobrir::pagina::folha;
use crate::conferir::{diferenca_fora_de, mesmas_paginas, Diferenca};
use crate::diminuir::em_paralelo;
use crate::falha::{Falha, Motivo};
use crate::inteiro::Inteiro;
use crate::pdfium::{motor, Pdf};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// Quanto dura um passo, mais ou menos.
const PASSO: Duration = Duration::from_millis(250);

/// Até quando vai o passo que começou agora. Abrir de novo um PDF de milhares de páginas demora: o passo compensa.
fn ate_quando(comeco: Instant) -> Instant {
    comeco + PASSO.max(comeco.elapsed() * 5)
}
/// Quanto do trabalho já foi quando se começa a comparar as páginas.
const COMPARAR: f64 = 0.45;
/// Quantas páginas viram imagem ao mesmo tempo: cada uma ocupa uns 40 MB enquanto isso.
const DE_UMA_VEZ: usize = 4;
const TAMANHO_DA_FOLHA: &str = "6.1.13-11";
/// Em pontos: uns cinco metros.
const MAIOR_FOLHA: f64 = 14400.0;
/// Quantas vezes se escreve de novo, com mais páginas virando imagem.
const VEZES: usize = 5;

/// Por que uma página virou imagem.
#[derive(Debug, Clone, PartialEq)]
pub enum Porque {
    Regra(&'static str),
    Desenho(Diferenca),
    Texto,
    /// Uma das duas não se desenhou.
    SemComparar,
}

enum Fase {
    Abrir,
    Limpar(Box<Inteiro>),
    Letras,
    Escrever,
    /// A página que se compara a seguir.
    Comparar(usize),
    Fotografar(Vec<usize>),
    Pronto,
    /// Um passo deu errado: dali em diante não há cópia que se entregue.
    Falhou,
}

pub struct Convertendo {
    original: Vec<u8>,
    senha: String,
    pastas: Vec<PathBuf>,
    fase: Fase,
    base: Option<Inteiro>,
    ja_era: bool,
    ficou: Ficou,
    mexidos: Mexidos,
    /// As páginas com uma letra que não veio no PDF, e as em que ela é só parecida com a que faltava.
    trocadas: BTreeSet<usize>,
    parecidas: BTreeSet<usize>,
    /// O texto que se copiava errado e agora se copia certo: não é troca de letra.
    corrigidas: BTreeMap<usize, Vec<(u16, u16)>>,
    /// As que já não se liam.
    em_branco: BTreeSet<usize>,
    /// As imagens em que falta um texto, porque nem o PDF nem o computador têm a letra dele.
    sem_letra: BTreeSet<usize>,
    /// Há cores de impressora: cada leitor as mostra do seu jeito, e com o perfil elas mudam um pouco.
    com_tinta: bool,
    /// As que viram imagem: se levam as anotações junto, e por quê.
    imagens: BTreeMap<usize, (bool, Porque)>,
    feitas: BTreeSet<usize>,
    /// As que nem como imagem ficaram iguais, e se tentam mais uma vez com tudo dentro dela.
    teimosas: BTreeSet<usize>,
    vez: usize,
    quanto: f64,
    copia: Vec<u8>,
    invisivel: Option<ObjectId>,
}

impl Convertendo {
    pub fn nova(original: Vec<u8>, senha: &str) -> Self {
        Self {
            original,
            senha: senha.into(),
            pastas: do_computador::pastas(),
            fase: Fase::Abrir,
            base: None,
            ja_era: false,
            ficou: Ficou::default(),
            mexidos: Mexidos::new(),
            trocadas: BTreeSet::new(),
            parecidas: BTreeSet::new(),
            corrigidas: BTreeMap::new(),
            em_branco: BTreeSet::new(),
            sem_letra: BTreeSet::new(),
            com_tinta: false,
            imagens: BTreeMap::new(),
            feitas: BTreeSet::new(),
            teimosas: BTreeSet::new(),
            vez: 0,
            quanto: 0.0,
            copia: Vec::new(),
            invisivel: None,
        }
    }

    /// Só com as letras que vão no programa: a prova dá o mesmo em qualquer computador.
    #[cfg(test)]
    pub fn sem_as_do_computador(mut self) -> Self {
        self.pastas.clear();
        self
    }

    /// Por que cada página virou imagem, para as provas.
    #[cfg(test)]
    pub fn porques(&self) -> &BTreeMap<usize, (bool, Porque)> {
        &self.imagens
    }

    #[cfg(test)]
    pub fn vai_comparar(&self) -> bool {
        matches!(self.fase, Fase::Comparar(_))
    }

    #[cfg(test)]
    pub fn copia_mut(&mut self) -> &mut Vec<u8> {
        &mut self.copia
    }

    /// Anda um pouco. De 0 a 1; em 1, é hora de [`Convertendo::acabar`].
    pub fn andar(&mut self) -> Result<f64, Falha> {
        let fase = std::mem::replace(&mut self.fase, Fase::Falhou);
        let (seguinte, quanto) = match fase {
            Fase::Abrir => self.abrir()?,
            Fase::Limpar(pdf) => {
                self.limpar(*pdf)?;
                (Fase::Letras, 0.25)
            }
            Fase::Letras => {
                self.letras();
                (Fase::Escrever, 0.35)
            }
            Fase::Escrever => (self.escrever()?, COMPARAR),
            Fase::Comparar(i) => self.comparar(i)?,
            Fase::Fotografar(v) => self.fotografar(v)?,
            Fase::Pronto => (Fase::Pronto, 1.0),
            Fase::Falhou => return Err(nao_deu("já tinha falhado")),
        };
        self.fase = seguinte;
        // Quando se compara tudo de novo, a espera não anda para trás.
        self.quanto = self.quanto.max(quanto);
        Ok(self.quanto)
    }

    fn abrir(&mut self) -> Result<(Fase, f64), Falha> {
        // Muitos só dizem que são. Só vale o que a conferência confirma.
        if super::ja_e(&self.original) {
            self.ja_era = true;
            return Ok((Fase::Pronto, 1.0));
        }
        let motor = motor()?;
        let pdf = motor.abrir(&self.original, Some(&self.senha))?;
        self.ficou.senha = pdf.cifrado();
        let lido = Inteiro::mesmo_assinado(&self.original, &self.senha, &pdf).ok().filter(|l| !faltam_desenhos(l) && !falta_conteudo(l));
        let lido = match lido {
            Some(l) => l,
            None => {
                // O que só tinha o valor ganha o desenho que o leitor mostra dele. E num arquivo mal escrito o PDFium acha o
                // que a outra biblioteca não acha.
                let com = pdf.com_os_desenhos()?;
                let aberto = motor.abrir(&com, None)?;
                Inteiro::mesmo_assinado(&com, "", &aberto)?
            }
        };
        if !tamanho::cabe(&lido) {
            return Err(nao_deu("há peças demais numa página"));
        }
        let mut lido = lido;
        self.em_branco = por_em_branco(&mut lido, &pdf);
        Ok((Fase::Limpar(Box::new(lido)), 0.1))
    }

    fn limpar(&mut self, mut pdf: Inteiro) -> Result<(), Falha> {
        {
            let motor = motor()?;
            arrumar::arrumar(&motor, &mut pdf, &mut self.ficou);
        }
        anexos::arrumar(&mut pdf, &mut self.ficou);
        anotacoes::arrumar(&mut pdf, &mut self.ficou, &mut self.mexidos);
        pdf.arrumar();
        let no_desenho = desenhos(&mut pdf);
        self.com_tinta = no_desenho || tem_tinta(&pdf);
        cores::arrumar(&mut pdf, no_desenho);
        emprestar(&mut pdf);
        arrumar::abrir_mapas(&mut pdf);
        self.base = Some(pdf);
        Ok(())
    }

    fn letras(&mut self) {
        let Some(pdf) = &mut self.base else { return };
        let do_formulario: BTreeSet<ObjectId> = pdf.catalogo().and_then(|c| pdf.dicionario(c, "AcroForm")).and_then(|f| pdf.dicionario(f, "DR")).and_then(|r| pdf.dicionario(r, "Font"))
            .into_iter().flatten().filter_map(|(_, f)| f.as_reference().ok()).collect();
        let usadas = usos(pdf);
        let mut livre = pdf.objetos().keys().map(|id| id.0).max().unwrap_or(0);
        let mut novos = Vec::new();
        for (id, uso) in usadas {
            let Some(Object::Dictionary(f)) = pdf.objetos().get(&id) else { continue };
            let mut faltas = BTreeSet::new();
            letras::conferir(pdf, f, &uso, &mut faltas);
            // A largura de um desenho que é letra só se vê desenhando.
            if faltas.is_empty() && nome(pdf, f, "Subtype") != b"Type3" {
                continue;
            }
            let mut oficio = Oficio { pdf, pastas: &self.pastas, estrear: || {
                livre += 1;
                (livre, 0)
            } };
            if let Some(r) = oficio.refazer(id, &uso, do_formulario.contains(&id)) {
                novos.extend(r.objetos);
                if r.trocada {
                    self.trocadas.extend(&uso.paginas);
                }
                if r.parecida {
                    self.parecidas.extend(&uso.paginas);
                }
                for i in uso.paginas.iter().filter(|_| !r.corrigidas.is_empty()) {
                    self.corrigidas.entry(*i).or_default().extend(&r.corrigidas);
                }
            }
        }
        pdf.objetos_mut().extend(novos);
    }

    fn escrever(&mut self) -> Result<Fase, Falha> {
        let Some(pdf) = &mut self.base else { return Err(nao_deu("sem PDF")) };
        self.vez += 1;
        if self.vez > VEZES {
            return Err(nao_deu("não acaba"));
        }
        if self.vez == 1 {
            ficha::por_ficha(pdf);
            pdf.ate_o_1_7();
        }
        pdf.arrumar();
        apertar_tudo(pdf);
        self.copia = pdf.escrever(&BTreeMap::new(), None)?;
        let faltas = conferir(&self.copia);
        let mut por_fazer = Vec::new();
        for f in &faltas {
            // O que é do arquivo todo não tem página que conserte, e o que já é imagem não tem outro jeito. E uma folha de
            // mais de cinco metros não cabe num PDF/A de jeito nenhum.
            let Some(i) = f.pagina.filter(|i| !self.feitas.contains(i) && f.regra != TAMANHO_DA_FOLHA) else {
                let enorme = f.regra == TAMANHO_DA_FOLHA && f.pagina.and_then(|i| pdf.herdado(pdf.pagina(i)?, "MediaBox")).is_some_and(|c| {
                    matches!(numeros(pdf, Some(c))[..], [x1, y1, x2, y2] if (x2 - x1).abs().max((y2 - y1).abs()) > MAIOR_FOLHA)
                });
                let falha = nao_deu(format!("falta {} em {:?}", f.regra, f.pagina));
                return Err(if enorme { Falha::nova(Motivo::FolhaEnorme, falha.detalhe) } else { falha });
            };
            let e = self.imagens.entry(i).or_insert((false, Porque::Regra(f.regra)));
            e.0 |= f.na_anotacao;
            por_fazer.push(i);
        }
        por_fazer.dedup();
        por_fazer.sort_unstable();
        por_fazer.dedup();
        Ok(if por_fazer.is_empty() { Fase::Comparar(0) } else { Fase::Fotografar(por_fazer) })
    }

    fn comparar(&mut self, de: usize) -> Result<(Fase, f64), Falha> {
        let comeco = Instant::now();
        let motor = motor()?;
        let antes = motor.abrir(&self.original, Some(&self.senha))?;
        let depois = motor.abrir(&self.copia, None)?;
        if de == 0 {
            mesmas_paginas(&antes, &depois)?;
        }
        let (total, fim) = (antes.paginas(), ate_quando(comeco));
        let mut i = de;
        while i < total && (i == de || Instant::now() < fim) {
            if let Some(p) = self.mudou(&antes, &depois, i)? {
                if !self.feitas.remove(&i) {
                    self.imagens.insert(i, (false, p));
                } else if self.teimosas.insert(i) {
                    self.imagens.entry(i).and_modify(|e| e.0 = true);
                } else {
                    return Err(nao_deu(format!("a página {} mudou mesmo virando imagem: {p:?}", i + 1)));
                }
            }
            i += 1;
        }
        if i < total {
            return Ok((Fase::Comparar(i), COMPARAR + (0.95 - COMPARAR) * i as f64 / total as f64));
        }
        let por_fazer: Vec<usize> = self.imagens.keys().filter(|i| !self.feitas.contains(i)).copied().collect();
        Ok(if por_fazer.is_empty() { (Fase::Pronto, 1.0) } else { (Fase::Fotografar(por_fazer), COMPARAR) })
    }

    /// Se a página da cópia tem outra cara ou outro texto.
    fn mudou(&self, antes: &Pdf, depois: &Pdf, i: usize) -> Result<Option<Porque>, Falha> {
        let (Some(a), Some(b)) = (antes.pagina(i), depois.pagina(i)) else { return Ok(None) };
        let corrigidas = self.corrigidas.get(&i).map_or(&[][..], |v| v);
        let certa = |c: char| corrigidas.iter().find(|(errada, _)| u32::from(*errada) == u32::from(c)).and_then(|(_, certa)| char::from_u32((*certa).into())).unwrap_or(c);
        let letras = |p: &crate::pdfium::Pagina| -> Vec<char> {
            let todas = p.letras_lidas().unwrap_or_default();
            todas.iter().filter(|l| !l.sem_nome && !l.suposta && !l.sinal.is_whitespace() && !l.sinal.is_control()).map(|l| certa(l.sinal)).collect()
        };
        let (la, lb) = (letras(&a), letras(&b));
        // Um desenho que era de uma anotação e virou da página pode trazer texto a mais, no fim.
        if !lb.starts_with(&la) && !subsequencia(&la, &lb) {
            return Ok(Some(Porque::Texto));
        }
        let mexidos = self.mexidos.get(&i).map_or(&[][..], |v| v);
        let papel = self.base.as_ref().map(|b| folha(b, i));
        let tapar = |pontos: &mut [u8], (l, alto): (i32, i32)| {
            let Some(f) = papel else { return };
            if mexidos.is_empty() {
                return;
            }
            // Numa página virada, o lugar é outro: basta não olhar para ela.
            let (el, ea) = (f64::from(l) / (f.x2 - f.x1), f64::from(alto) / (f.y2 - f.y1));
            for q in mexidos {
                let (x1, x2) = (((q.x1 - f.x1) * el - 3.0).max(0.0) as i32, (((q.x2 - f.x1) * el + 3.0) as i32).min(l));
                let (y1, y2) = (((f.y2 - q.y2) * ea - 3.0).max(0.0) as i32, (((f.y2 - q.y1) * ea + 3.0) as i32).min(alto));
                for y in y1..y2 {
                    for x in x1..x2 {
                        let o = ((y * l + x) * 4) as usize;
                        pontos[o..o + 4].fill(255);
                    }
                }
            }
        };
        let Some(d) = diferenca_fora_de(antes, depois, i, crate::conferir::LADO, tapar)? else {
            let (largura, altura) = antes.tamanho(i);
            // Sem tamanho não há o que ver. De outro modo, o que não se pôde comparar não passa por igual.
            return Ok((largura > 0.0 && altura > 0.0).then_some(Porque::SemComparar));
        };
        // De uma letra para outra, e de uma tinta para outra, a cor de cada pedaço quase não muda: o que se procura é o
        // que sumiu, o que apareceu e o que saiu do lugar.
        let (media, pedaco) = if self.trocadas.contains(&i) || self.com_tinta || self.feitas.contains(&i) { (8.0, 24.0) } else { (1.0, 4.0) };
        Ok((d.media > media || d.pedaco > pedaco).then_some(Porque::Desenho(d)))
    }

    fn fotografar(&mut self, mut faltam: Vec<usize>) -> Result<(Fase, f64), Falha> {
        let comeco = Instant::now();
        let motor = motor()?;
        let original = motor.abrir(&self.original, Some(&self.senha))?;
        let fim = ate_quando(comeco);
        let Some(pdf) = &mut self.base else { return Ok((Fase::Pronto, 1.0)) };
        while !faltam.is_empty() && Instant::now() < fim {
            let mut tiradas = Vec::new();
            for i in faltam.split_off(faltam.len().saturating_sub(DE_UMA_VEZ)) {
                let tirada = imagem::tirar(&original, pdf, i, self.imagens.get(&i).is_some_and(|p| p.0), self.teimosas.contains(&i)).map_err(|f| nao_deu(f.detalhe))?;
                if tirada.em_branco {
                    self.sem_letra.insert(i);
                }
                tiradas.push(tirada);
                self.feitas.insert(i);
                self.parecidas.remove(&i);
            }
            let reveladas: Vec<_> = std::thread::scope(|s| {
                let todas: Vec<_> = tiradas.into_iter().map(|t| s.spawn(|| t.revelar())).collect();
                todas.into_iter().map(|t| t.join().unwrap_or_else(|_| Err(nao_deu("a imagem não saiu")))).collect()
            });
            for r in reveladas {
                imagem::por(pdf, r.map_err(|f| nao_deu(f.detalhe))?, &mut self.invisivel);
            }
        }
        let quanto = COMPARAR + (0.95 - COMPARAR) * self.feitas.len() as f64 / (self.feitas.len() + faltam.len()) as f64;
        Ok((if faltam.is_empty() { Fase::Escrever } else { Fase::Fotografar(faltam) }, quanto))
    }

    /// `None`: ele já era um PDF/A, e não há o que gravar.
    pub fn acabar(&mut self) -> Result<(Convertido, Option<Vec<u8>>), Falha> {
        if !matches!(self.fase, Fase::Pronto) {
            return Err(Falha::nova(Motivo::PedidoErrado, "ainda não acabou"));
        }
        let mais_um = |v: &mut dyn Iterator<Item = usize>| v.map(|i| i + 1).collect();
        let c = Convertido {
            ja_era: self.ja_era,
            imagens: mais_um(&mut self.imagens.keys().copied()),
            parecidas: mais_um(&mut self.parecidas.iter().copied()),
            em_branco: mais_um(&mut self.em_branco.iter().copied()),
            sem_letra: mais_um(&mut self.sem_letra.iter().copied()),
            ficou: std::mem::take(&mut self.ficou),
        };
        Ok((c, (!self.ja_era).then(|| std::mem::take(&mut self.copia))))
    }
}

/// A página que nenhum leitor mostra continua no lugar dela, em branco e do tamanho da vizinha.
fn por_em_branco(pdf: &mut Inteiro, original: &Pdf) -> BTreeSet<usize> {
    let total = pdf.paginas().len();
    let (boas, ruins): (Vec<usize>, Vec<usize>) = (0..total).partition(|&i| original.pagina(i).is_some());
    let mut feitas = BTreeSet::new();
    for i in ruins {
        let Some(vizinha) = boas.iter().copied().min_by_key(|b| b.abs_diff(i)) else { break };
        let (id, f) = (pdf.paginas()[i], folha(pdf, vizinha));
        let filha = |o: &Object| o.as_dict().ok().and_then(|d| pdf.campo(d, "Kids")).and_then(|k| k.as_array().ok()).is_some_and(|k| k.contains(&Object::Reference(id)));
        let Some(pai) = pdf.objetos().iter().find(|(_, o)| filha(o)).map(|(pai, _)| *pai) else { break };
        let giro = pdf.pagina(vizinha).and_then(|p| pdf.herdado(p, "Rotate")).cloned().unwrap_or(Object::Integer(0));
        let caixa: Vec<Object> = [f.x1, f.y1, f.x2, f.y2].map(Object::Real).to_vec();
        let nova = dictionary! { "Type" => "Page", "Parent" => pai, "MediaBox" => caixa.clone(), "CropBox" => caixa, "Rotate" => giro, "Resources" => Dictionary::new() };
        pdf.objetos_mut().insert(id, nova.into());
        feitas.insert(i);
    }
    feitas
}

fn nao_deu(detalhe: impl Into<String>) -> Falha {
    Falha::nova(Motivo::NaoViraPdfA, detalhe)
}

/// Uma página aponta para um desenho que não se leu.
fn falta_conteudo(pdf: &Inteiro) -> bool {
    (0..pdf.paginas().len()).filter_map(|i| pdf.pagina(i)).any(|p| match pdf.campo(p, "Contents") {
        None => p.has(b"Contents"),
        Some(Object::Array(v)) => v.iter().any(|o| !matches!(pdf.seguir(o), Some(Object::Stream(_)))),
        Some(o) => !matches!(o, Object::Stream(_)),
    })
}

fn subsequencia(menor: &[char], maior: &[char]) -> bool {
    let mut resto = maior.iter();
    maior.len() > menor.len() && menor.iter().all(|c| resto.any(|m| m == c))
}

/// De quem é cada dicionário por onde se passa.
fn donos(pdf: &Inteiro) -> HashMap<usize, ObjectId> {
    pdf.objetos().iter().filter_map(|(id, o)| match o {
        Object::Dictionary(d) => Some((onde(d), *id)),
        Object::Stream(s) => Some((onde(&s.dict), *id)),
        _ => None,
    }).collect()
}

/// Como cada letra se usa.
fn usos(pdf: &Inteiro) -> Vec<(ObjectId, Uso)> {
    let vazio = Dictionary::new();
    let mut o = Olhar::default();
    let mut d = Desenhos::novo(pdf, pdf.catalogo().unwrap_or(&vazio), &mut o);
    (0..pdf.paginas().len()).for_each(|i| d.pagina(i));
    let donos = donos(pdf);
    d.letras.iter().filter_map(|(quem, (_, uso))| Some((*donos.get(quem)?, uso.clone()))).collect()
}

/// O que um desenho usava emprestado de quem o chamou passa a ser também dele.
fn emprestar(pdf: &mut Inteiro) {
    let vazio = Dictionary::new();
    let mut o = Olhar::default();
    let mut d = Desenhos::novo(pdf, pdf.catalogo().unwrap_or(&vazio), &mut o);
    (0..pdf.paginas().len()).for_each(|i| d.pagina(i));
    let donos = donos(pdf);
    let achados: Vec<(ObjectId, String, Vec<u8>, Object)> = d.emprestados.iter().filter_map(|(quem, g, n, o)| Some((*donos.get(quem)?, g.clone(), n.clone(), (*o).clone()))).collect();
    for (id, grupo, n, o) in achados {
        let dele = match &pdf.objetos()[&id] {
            Object::Dictionary(d) => d,
            Object::Stream(s) => &s.dict,
            _ => continue,
        };
        let mut r = pdf.dicionario(dele, "Resources").cloned().unwrap_or_default();
        let mut g = pdf.dicionario(&r, &grupo).cloned().unwrap_or_default();
        if g.has(&n) {
            continue;
        }
        g.set(n, o);
        r.set(grupo, g);
        match pdf.objetos_mut().get_mut(&id) {
            Some(Object::Dictionary(d)) => d.set("Resources", r),
            Some(Object::Stream(s)) => s.dict.set("Resources", r),
            _ => {}
        }
    }
}

/// Alguma figura ou cor do arquivo é de tinta de impressora.
fn tem_tinta(pdf: &Inteiro) -> bool {
    fn em(o: &Object) -> bool {
        match o {
            Object::Name(n) => n == b"DeviceCMYK",
            Object::Array(v) => v.iter().any(em),
            Object::Dictionary(d) => d.iter().any(|(_, o)| em(o)),
            Object::Stream(s) => s.dict.iter().any(|(_, o)| em(o)),
            _ => false,
        }
    }
    pdf.objetos().values().any(em)
}

/// Escreve de novo os desenhos com algo que não se aceita. Diz se algum pinta com as tintas da impressora.
fn desenhos(pdf: &mut Inteiro) -> bool {
    enum Qual {
        Pagina(usize),
        Outro(ObjectId),
    }
    let mut todos: Vec<Qual> = (0..pdf.paginas().len()).map(Qual::Pagina).collect();
    for (id, o) in pdf.objetos() {
        match o {
            Object::Stream(s) if nome(pdf, &s.dict, "Subtype") == b"Form" || s.dict.has(b"PatternType") => todos.push(Qual::Outro(*id)),
            Object::Dictionary(d) => {
                let letras = pdf.dicionario(d, "CharProcs");
                todos.extend(letras.into_iter().flatten().filter_map(|(_, o)| o.as_reference().ok()).map(Qual::Outro));
            }
            _ => {}
        }
    }
    let feitos = em_paralelo(&todos, |q| {
        let b = match q {
            Qual::Pagina(i) => conteudo(pdf, pdf.pagina(*i)?),
            Qual::Outro(id) => match pdf.objetos().get(id)? {
                Object::Stream(s) => aberto(pdf, s),
                _ => None,
            },
        }?;
        desenho::arrumar(&b).ok()
    });
    let mut tinta = false;
    for (q, feito) in todos.iter().zip(feitos) {
        let Some(feito) = feito else { continue };
        tinta |= feito.tinta;
        let Some(novo) = feito.novo else { continue };
        match q {
            Qual::Pagina(i) => {
                let s = pdf.por(Stream::new(Dictionary::new(), novo));
                let id = pdf.paginas()[*i];
                if let Some(Object::Dictionary(p)) = pdf.objetos_mut().get_mut(&id) {
                    p.set("Contents", s);
                }
            }
            Qual::Outro(id) => {
                if let Some(Object::Stream(s)) = pdf.objetos_mut().get_mut(id) {
                    ["Filter", "DecodeParms"].iter().for_each(|k| drop(s.dict.remove(k.as_bytes())));
                    s.content = novo;
                }
            }
        }
    }
    tinta
}
