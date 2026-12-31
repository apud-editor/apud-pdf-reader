//! Montar um PDF novo com páginas de um ou mais PDFs: é o que junta, organiza, divide, numera, assina e põe
//! marca-d'água (src/ferramentas/).
//!
//! Quem copia é a lopdf, e o PDFium confere. O PDFium também sabe copiar páginas, mas perde calado o sumário, os
//! destinos com nome, a lista dos campos, os rótulos, as camadas, a língua e a estrutura para leitor de tela.
//!
//! O PDF novo se escreve do começo. Vai nele só o que as páginas escolhidas usam: a página apagada não fica escondida.
//!
//! Vem em passos, um pedido por PDF e um para acabar: assim dá para parar no meio e dizer quanto falta. O que se vai
//! montando mora em [`ANDANDO`].

pub(crate) mod campos;
mod catalogo;
pub(crate) mod conteudo;
pub(crate) mod copia;
mod debaixo;
mod destinos;
mod estrutura;
mod imagens;
mod marca;
mod repetidos;

use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::ler::NOSSA;
use crate::pdfium::{motor, Motor};
use crate::{pedidos, remontar};
use campos::Formulario;
use catalogo::Rotulo;
use copia::{Copia, Nova, Objetos};
use destinos::Capitulo;
use estrutura::Estrutura;
pub use imagens::{Desenho, Imagem};
pub use marca::{Lugar, Marca};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, SaveOptions, StringFormat};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

/// O pedido inteiro, como a interface o faz (src/ponte/montar.ts).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Montagem {
    pub fontes: Vec<Origem>,
    /// As páginas do PDF novo, na ordem.
    pub paginas: Vec<Pagina>,
    #[serde(default)]
    pub numeros: Vec<Numero>,
    /// As imagens que `desenhos` põe nas páginas.
    #[serde(default)]
    pub imagens: Vec<Imagem>,
    #[serde(default)]
    pub desenhos: Vec<Desenho>,
    /// A marca-d'água, por cima do resto.
    #[serde(default)]
    pub marca: Option<Marca>,
}

/// Um dos PDFs de onde vêm as páginas.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Origem {
    pub caminho: PathBuf,
    pub senha: String,
    /// Quantas páginas a pessoa viu nele. Se o motor vê outro número, não se monta nada.
    pub total: u32,
    /// Com título, o PDF vira um item no sumário. Sem título, ele é o principal: o novo é uma versão dele, e fica com o
    /// nome, as datas e o jeito de abrir que ele tinha.
    #[serde(default)]
    pub titulo: Option<String>,
    /// Leva também os arquivos anexados a ele, que não são de página nenhuma.
    pub anexos: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pagina {
    /// A posição na lista das fontes.
    pub fonte: usize,
    /// A partir de 1.
    pub numero: u32,
    /// Quanto girar além do que ela já é girada, no sentido do relógio.
    pub giro: u16,
}

/// Um número escrito numa página. Onde ele fica é conta da tela, a mesma da prévia (src/ferramentas/numerar/conta.ts).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Numero {
    /// O lugar da página no PDF novo, a partir de 1.
    pub pagina: u32,
    pub texto: String,
    /// Onde começa a linha do texto, em pontos do PDF.
    pub x: f64,
    pub y: f64,
    pub tamanho: f64,
    /// Para onde o texto corre, em graus, no sentido contrário ao do relógio.
    pub giro: u16,
}

/// O que se perdeu e a pessoa precisa saber. `fonte` é a posição na lista.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "aviso", rename_all = "kebab-case")]
pub enum Aviso {
    /// Pedia senha para abrir, e o novo não pede.
    SemSenha { fonte: usize },
    /// Tinha assinatura digital, que não vale para um arquivo diferente.
    SemAssinatura { fonte: usize },
    /// A página já não se lia, e está em branco. `pagina`: o lugar dela no PDF novo, a partir de 1.
    PaginaEmBranco { fonte: usize, pagina: u32 },
    /// Dizia ser um PDF/A, e o novo não é.
    SemPdfA { fonte: usize },
}

/// Uma página de uma fonte, como vai no pedido de um passo.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Escolhida {
    pub lugar: usize,
    pub numero: u32,
    pub giro: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Passo {
    /// A posição da fonte na lista, e quantas são. A primeira começa um PDF novo.
    pub fonte: usize,
    pub fontes: usize,
    /// Quantas páginas o PDF novo vai ter.
    pub lugares: usize,
    pub de: Origem,
    pub paginas: Vec<Escolhida>,
}

impl Montagem {
    /// Um passo por PDF de que se usa alguma página.
    pub fn em_passos(&self) -> Result<Vec<Passo>, Falha> {
        let errado = |o_que: &str| Falha::nova(Motivo::PedidoErrado, o_que);
        let mut paginas: Vec<Vec<Escolhida>> = self.fontes.iter().map(|_| Vec::new()).collect();
        let mut ja: HashSet<(usize, u32)> = HashSet::new();
        for (lugar, p) in self.paginas.iter().enumerate() {
            if p.giro % 90 != 0 || p.numero == 0 || p.numero > self.fontes.get(p.fonte).map_or(0, |f| f.total) {
                return Err(errado("página fora do PDF"));
            }
            if !ja.insert((p.fonte, p.numero)) {
                return Err(errado("a mesma página duas vezes: ponha o PDF duas vezes na lista"));
            }
            paginas[p.fonte].push(Escolhida { lugar, numero: p.numero, giro: p.giro % 360 });
        }
        if self.paginas.is_empty() {
            return Err(errado("nenhuma página"));
        }
        if self.numeros.iter().any(|n| n.pagina == 0 || n.pagina as usize > self.paginas.len() || n.giro % 90 != 0 || ![n.x, n.y, n.tamanho].iter().all(|v| v.is_finite() && v.abs() < 1e6)) {
            return Err(errado("número fora da página"));
        }
        imagens::conferir(&self.imagens, &self.desenhos, self.paginas.len())?;
        self.marca.as_ref().map_or(Ok(()), |m| m.conferir(self.paginas.len()))?;
        let fontes = paginas.iter().filter(|p| !p.is_empty()).count();
        let passos = paginas.into_iter().enumerate().filter(|(_, p)| !p.is_empty());
        Ok(passos.map(|(fonte, paginas)| Passo { fonte, fontes, lugares: self.paginas.len(), de: self.fontes[fonte].clone(), paginas }).collect())
    }
}

/// Um PDF já lido. Fica na memória até o próximo: dividir um PDF em vinte é ler vinte vezes o mesmo.
struct Lida {
    caminho: PathBuf,
    senha: String,
    mudou: Option<SystemTime>,
    doc: Documento<'static>,
    nomes: HashMap<Vec<u8>, Object>,
    rotulos: Option<Vec<Rotulo>>,
    /// A largura e a altura de cada página, já girada, e se ela abre.
    folhas: Vec<((f64, f64), bool)>,
    pede_senha: bool,
    assinada: bool,
}

/// O PDF novo, enquanto se monta.
struct Livro {
    novos: Objetos,
    raiz_das_paginas: ObjectId,
    paginas: Vec<Option<ObjectId>>,
    folhas: Vec<((f64, f64), bool)>,
    varias: bool,
    versao: String,
    catalogo: Dictionary,
    sobre: Option<Dictionary>,
    lingua: Option<Object>,
    capitulos: Vec<Capitulo>,
    rotulos: Vec<Rotulo>,
    tem_rotulos: bool,
    destinos: BTreeMap<Vec<u8>, Object>,
    anexos: BTreeMap<Vec<u8>, Object>,
    programas: BTreeMap<Vec<u8>, Object>,
    camadas: Vec<Dictionary>,
    formularios: Vec<Formulario>,
    nomes_de_campo: HashSet<String>,
    estrutura: Estrutura,
    avisos: Vec<Aviso>,
}

static ANDANDO: Mutex<Option<Livro>> = Mutex::new(None);
static ULTIMA: Mutex<Option<Arc<Lida>>> = Mutex::new(None);

fn aberto<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Um PDF pode ter um sumário ou uma estrutura com centenas de andares, e no Windows a pilha comum é pequena.
fn com_folga<T: Send>(trabalho: impl FnOnce() -> Result<T, Falha> + Send) -> Result<T, Falha> {
    std::thread::scope(|s| {
        let linha = std::thread::Builder::new().stack_size(256 << 20).spawn_scoped(s, trabalho);
        let linha = linha.map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
        linha.join().unwrap_or_else(|_| Err(Falha::nova(Motivo::Estrutura, "a montagem parou no meio")))
    })
}

/// Põe no PDF novo as páginas de um dos PDFs.
pub fn passo(passo: Passo, abrir: impl Fn(&Path) -> Result<Vec<u8>, Falha> + Send) -> Result<(), Falha> {
    com_folga(move || {
        let andando = aberto(&ANDANDO).take();
        let mut livro = match andando {
            Some(livro) if livro.paginas.len() == passo.lugares && livro.paginas.iter().any(Option::is_some) && passo.fontes > 1 => livro,
            _ => Livro::novo(passo.lugares, passo.fontes > 1),
        };
        let lida = ler_ou_lembrar(&passo.de, abrir)?;
        livro.juntar(&lida, &passo)?;
        *aberto(&ANDANDO) = Some(livro);
        Ok(())
    })
}

/// Começa um PDF novo, ou desiste do que se montava.
pub fn largar() {
    *aberto(&ANDANDO) = None;
}

pub fn acabar(numeros: &[Numero], imagens: &[Imagem], desenhos: &[Desenho], marca: Option<&Marca>) -> Result<(Vec<Aviso>, Vec<u8>), Falha> {
    com_folga(|| {
        let livro = aberto(&ANDANDO).take().ok_or_else(|| Falha::nova(Motivo::Caiu, "não há PDF começado"))?;
        livro.acabar(numeros, imagens, desenhos, marca)
    })
}

/// Tudo de uma vez, com os PDFs já na memória, sem mexer no que outro pedido esteja montando.
pub fn de_uma_vez(passos: Vec<(Passo, &[u8])>) -> Result<Vec<u8>, Falha> {
    com_folga(move || {
        let Some((primeiro, _)) = passos.first() else { return Err(Falha::nova(Motivo::PedidoErrado, "não há o que montar")) };
        let mut livro = Livro::novo(primeiro.lugares, primeiro.fontes > 1);
        for (passo, pdf) in &passos {
            livro.juntar(&ler(pdf, &passo.de, None)?, passo)?;
        }
        livro.acabar(&[], &[], &[], None).map(|(_, pdf)| pdf)
    })
}

fn ler_ou_lembrar(fonte: &Origem, abrir: impl Fn(&Path) -> Result<Vec<u8>, Falha>) -> Result<Arc<Lida>, Falha> {
    let mudou = std::fs::metadata(&fonte.caminho).and_then(|m| m.modified()).ok();
    let mut ultima = aberto(&ULTIMA);
    let a_mesma = |l: &&Arc<Lida>| l.caminho == fonte.caminho && l.senha == fonte.senha && mudou.is_some() && l.mudou == mudou && l.folhas.len() == fonte.total as usize;
    if let Some(l) = ultima.as_ref().filter(a_mesma) {
        return Ok(l.clone());
    }
    *ultima = None;
    let lida = Arc::new(ler(&abrir(&fonte.caminho)?, fonte, mudou)?);
    *ultima = Some(lida.clone());
    Ok(lida)
}

fn ler(bytes: &[u8], fonte: &Origem, mudou: Option<SystemTime>) -> Result<Lida, Falha> {
    let motor = motor()?;
    let senha = &fonte.senha[..];
    let remontado;
    let mut bytes = bytes;
    let mut pdf = motor.abrir(bytes, Some(senha));
    // O leitor abre alguns arquivos estragados, com páginas que o PDFium não acha; as ferramentas têm de abrir os mesmos.
    if pdf.as_ref().map_or_else(|f| f.motivo == Motivo::Estragado, |p| p.paginas() != fonte.total as usize) {
        if let Ok(r) = remontar::remontar(&motor, bytes, senha) {
            remontado = r.pdf;
            bytes = &remontado;
            pdf = motor.abrir(bytes, Some(senha));
        }
    }
    let pdf = pdf?;
    if !pdf.deixa_montar() {
        return Err(Falha::nova(Motivo::Protegido, "quem fez o PDF não deixa mudar as páginas"));
    }
    let paginas = pdf.paginas();
    if paginas != fonte.total as usize {
        return Err(Falha::nova(Motivo::Estrutura, format!("a tela viu {} páginas, e o motor, {paginas}", fonte.total)));
    }
    let folhas = (0..paginas).map(|i| (pdf.tamanho(i), pdf.tem_pagina(i))).collect();
    let pede_senha = !senha.is_empty() && motor.abrir(bytes, None).is_err_and(|f| f.motivo == Motivo::PedeSenha);

    let com_todas = |doc: Documento<'static>| (doc.paginas().len() == paginas).then_some(doc).ok_or_else(|| Falha::nova(Motivo::Estrutura, "os dois motores veem números de páginas diferentes"));
    let refeito = || -> Result<Documento<'static>, Falha> { Documento::inteiro(&pdf.refazer_sem_cifra()?, "", false).and_then(com_todas) };
    let lido = Documento::inteiro(bytes, senha, false).and_then(com_todas).or_else(|_| Documento::inteiro(bytes, senha, true).and_then(com_todas));
    let doc = match lido {
        Ok(mut doc) => {
            // Um objeto que a lopdf não entendeu some sem aviso. O PDFium talvez o entenda.
            let perdidos = doc.perdidos();
            if !perdidos.is_empty() {
                if let Ok(outro) = refeito() {
                    doc.completar(outro, &perdidos);
                }
            }
            doc
        }
        Err(_) => refeito()?,
    };
    let assinada = doc.objetos().filter_map(|(_, o)| doc.dicionario(o)).any(|d| doc.campo(d, "V").and_then(|v| doc.dicionario(v)).is_some_and(|v| v.has(b"ByteRange")));
    Ok(Lida {
        caminho: fonte.caminho.clone(),
        senha: fonte.senha.clone(),
        mudou,
        nomes: destinos::com_nome(&doc),
        rotulos: catalogo::rotulos(&doc),
        doc,
        folhas,
        pede_senha,
        assinada,
    })
}

impl Livro {
    fn novo(lugares: usize, varias: bool) -> Self {
        let mut novos = Objetos::default();
        Self {
            raiz_das_paginas: novos.numero(),
            estrutura: Estrutura::nova(&mut novos),
            novos,
            paginas: vec![None; lugares],
            folhas: vec![((0.0, 0.0), false); lugares],
            varias,
            versao: "1.5".into(),
            catalogo: Dictionary::new(),
            sobre: None,
            lingua: None,
            capitulos: Vec::new(),
            rotulos: vec![catalogo::rotulo_comum(0); lugares],
            tem_rotulos: false,
            destinos: BTreeMap::new(),
            anexos: BTreeMap::new(),
            programas: BTreeMap::new(),
            camadas: Vec::new(),
            formularios: Vec::new(),
            nomes_de_campo: HashSet::new(),
            avisos: Vec::new(),
        }
    }

    fn juntar(&mut self, lida: &Lida, passo: &Passo) -> Result<(), Falha> {
        let de = &lida.doc;
        let mut novas: Vec<Option<Nova>> = vec![None; de.paginas().len()];
        let mut giros = vec![0; novas.len()];
        for p in &passo.paginas {
            let indice = p.numero as usize - 1;
            let vaga = self.paginas.get_mut(p.lugar).filter(|v| v.is_none() && indice < novas.len());
            let vaga = vaga.ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "duas páginas no mesmo lugar"))?;
            let id = self.novos.numero();
            *vaga = Some(id);
            novas[indice] = Some(Nova { id, lugar: p.lugar });
            giros[indice] = p.giro;
            let ((l, a), abre) = lida.folhas[indice];
            self.folhas[p.lugar] = (if p.giro % 180 == 0 { (l, a) } else { (a, l) }, abre);
            self.rotulos[p.lugar] = lida.rotulos.as_ref().map_or_else(|| catalogo::rotulo_comum(indice), |r| r[indice].clone());
        }
        self.tem_rotulos |= lida.rotulos.is_some();
        if versao(de) > self.versao {
            self.versao = versao(de);
        }

        let mut c = Copia::nova(de, &mut self.novos, &lida.nomes, novas);
        let dele = de.catalogo();
        let campo = |chave: &str| dele.and_then(|k| de.campo(k, chave));
        if self.varias {
            let base = campo("URI").and_then(|u| de.dicionario(u)).and_then(|u| de.campo(u, "Base"));
            c.base_dos_links = base.and_then(|b| b.as_str().ok()).map(Vec::from);
        }

        // Primeiro se decide o que vai, para quem vai não levar junto quem não vai.
        let decididas = decidir_anotacoes(&mut c, passo.de.anexos);
        let numeradas: Vec<(usize, Vec<ObjectId>)> = decididas.iter().map(|(i, v)| (*i, v.iter().filter_map(|o| o.as_reference().ok()).collect())).collect();
        let plano = campos::planejar(&mut c, &numeradas, &mut self.nomes_de_campo);
        for (_, anotacoes) in &numeradas {
            for id in anotacoes {
                if !c.ja_decidido(*id) {
                    c.reservar(*id);
                }
            }
        }

        let mut recursos = conteudo::Recursos::default();
        for (indice, anotacoes) in &decididas {
            let Some(nova) = c.novas[*indice] else { continue };
            let pagina = match de.pagina(*indice) {
                Some(d) => copiar_pagina(&mut c, d, nova.id, anotacoes, giros[*indice], &mut recursos),
                None => {
                    self.avisos.push(Aviso::PaginaEmBranco { fonte: passo.fonte, pagina: nova.lugar as u32 + 1 });
                    em_branco(&mut c, *indice, giros[*indice])
                }
            };
            let mut pagina = pagina;
            pagina.set("Type", Object::Name(b"Page".to_vec()));
            pagina.set("Parent", self.raiz_das_paginas);
            c.novos.todos.insert(nova.id, pagina.into());
        }

        let mut assinados: Vec<_> = plano.assinados.iter().flat_map(|(i, ids)| ids.iter().map(|id| (*i, *id))).collect();
        assinados.sort_unstable();
        let desenhos: Vec<_> = assinados.iter().filter_map(|(i, id)| Some((c.novas[*i]?.id, campos::desenho_na_pagina(&mut c, *id)?))).collect();
        self.formularios.extend(campos::escrever(&mut c, plano));

        let primeiro = campo("Outlines").and_then(|o| de.dicionario(o)).and_then(|o| o.get(b"First").ok());
        let itens = primeiro.map(|p| destinos::sumario(&mut c, p, &mut HashSet::new(), 0)).unwrap_or_default();
        let primeira = passo.paginas.iter().map(|p| p.lugar).min().unwrap_or(0);
        self.capitulos.push(Capitulo { titulo: passo.de.titulo.clone(), primeira, itens });
        for (nome, destino) in &lida.nomes {
            if let Some((destino, _)) = c.destino(destino) {
                self.destinos.entry(nome.clone()).or_insert(destino);
            }
        }
        if passo.de.anexos {
            catalogo::anexos(&mut c, &mut self.anexos);
        }
        if let Some(Object::Dictionary(camadas)) = campo("OCProperties").map(|o| c.valor(o)) {
            self.camadas.push(camadas);
        }
        let lingua = campo("Lang").cloned();
        if passo.de.titulo.is_none() {
            catalogo::do_principal(&mut c, &mut self.catalogo);
            if !passo.de.anexos {
                self.catalogo.remove(b"Collection");
                self.catalogo.remove(b"AF");
            }
            self.sobre = catalogo::sobre(&mut c);
            let programas = campo("Names").and_then(|n| de.dicionario(n)).and_then(|n| n.get(b"JavaScript").ok());
            for (nome, programa) in destinos::folhas(de, programas, "Names") {
                if let (Object::String(nome, _), Some(programa)) = (nome, c.acao(programa)) {
                    self.programas.insert(nome.clone(), programa);
                }
            }
        }
        c.esvaziar();
        let outra_lingua = lingua.clone().filter(|l| self.lingua.as_ref().is_some_and(|da_vez| da_vez != l));
        self.estrutura.juntar(&mut c, outra_lingua);
        c.esvaziar();
        if self.lingua.is_none() {
            self.lingua = lingua;
        }

        for (pagina, (desenho, por_cima)) in desenhos {
            conteudo::estampar(&mut self.novos, pagina, &por_cima, &[("XObject", "Assinatura", desenho)]);
        }
        if lida.pede_senha {
            self.avisos.push(Aviso::SemSenha { fonte: passo.fonte });
        }
        if lida.assinada {
            self.avisos.push(Aviso::SemAssinatura { fonte: passo.fonte });
        }
        Ok(())
    }

    fn acabar(mut self, numeros: &[Numero], imagens: &[Imagem], desenhos: &[Desenho], marca: Option<&Marca>) -> Result<(Vec<Aviso>, Vec<u8>), Falha> {
        let paginas: Option<Vec<ObjectId>> = self.paginas.iter().copied().collect();
        let paginas = paginas.ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "faltou uma página"))?;
        numerar(&mut self.novos, &paginas, numeros)?;
        let refaz = self.formularios.iter().any(|f| f.refazer_o_desenho);
        imagens::desenhar(&mut self.novos, &paginas, imagens, desenhos, refaz)?;
        if let Some(marca) = marca {
            marca.por(&mut self.novos, &paginas)?;
        }

        let novos = &mut self.novos;
        let mut catalogo = self.catalogo;
        catalogo.set("Type", Object::Name(b"Catalog".to_vec()));
        catalogo.set("Pages", self.raiz_das_paginas);
        let folhas = dictionary! { "Type" => "Pages", "Count" => paginas.len() as i64, "Kids" => paginas.iter().map(|id| Object::from(*id)).collect::<Vec<_>>() };
        novos.todos.insert(self.raiz_das_paginas, folhas.into());
        match destinos::escrever_sumario(novos, self.capitulos, &paginas) {
            Some(sumario) => catalogo.set("Outlines", sumario),
            None if matches!(catalogo.get(b"PageMode"), Ok(Object::Name(n)) if n == b"UseOutlines") => {
                catalogo.remove(b"PageMode");
            }
            None => {}
        }
        if self.tem_rotulos {
            catalogo.set("PageLabels", catalogo::escrever_rotulos(&self.rotulos));
        }
        let mut nomes = Dictionary::new();
        for (chave, lista) in [("Dests", self.destinos), ("EmbeddedFiles", self.anexos), ("JavaScript", self.programas)] {
            if !lista.is_empty() {
                nomes.set(chave, destinos::arvore(novos, catalogo::pares(lista), "Names"));
            }
        }
        if !nomes.is_empty() {
            catalogo.set("Names", nomes);
        }
        if let Some(formulario) = campos::juntar(novos, self.formularios) {
            catalogo.set("AcroForm", formulario);
        }
        if let Some(camadas) = catalogo::juntar_camadas(novos, self.camadas) {
            catalogo.set("OCProperties", camadas);
        }
        if let Some((raiz, marcas)) = self.estrutura.acabar(novos) {
            catalogo.set("StructTreeRoot", raiz);
            catalogo.set("MarkInfo", marcas);
        }
        if let Some(lingua) = self.lingua {
            catalogo.set("Lang", lingua);
        }
        let (catalogo, sobre) = (novos.por(catalogo), novos.por(self.sobre.unwrap_or_default()));
        repetidos::juntar_iguais(novos);
        repetidos::varrer(novos, &[catalogo, sobre]);
        let [catalogo, sobre] = repetidos::numerar_de_novo(novos, [catalogo, sobre]);

        let bytes = escrever(self.novos, self.versao, catalogo, sobre)?;
        conferir(&*motor()?, &bytes, &self.folhas)?;
        Ok((self.avisos, bytes))
    }
}

fn versao(de: &Documento) -> String {
    let do_catalogo = de.catalogo().and_then(|k| de.campo(k, "Version")).and_then(|v| v.as_name().ok()).and_then(|v| std::str::from_utf8(v).ok());
    let certa = |v: &&str| matches!(*v, "1.6" | "1.7" | "2.0");
    [Some(de.versao()), do_catalogo].into_iter().flatten().filter(certa).max().unwrap_or("1.5").into()
}

/// As anotações de cada página que continua. As que ficam para trás já saem do caminho: as das páginas que saíram e os
/// links que levavam a elas. A nota do PDF todo não é de página nenhuma: com `do_todo`, ela muda para a primeira que ficou.
fn decidir_anotacoes(c: &mut Copia, do_todo: bool) -> Vec<(usize, Vec<Object>)> {
    let de = c.de;
    let quantas = de.paginas().len();
    let da_pagina = |c: &Copia, i: usize| de.pagina(i).map(|p| c.lista(p, "Annots").to_vec()).unwrap_or_default();
    let e_do_todo = |a: &Object| {
        // As respostas a ela moram na mesma página, e vão junto.
        let mut conversa = std::iter::successors(de.dicionario(a), |d| de.dicionario(d.get(b"IRT").ok()?)).take(64);
        conversa.any(|d| {
            let nossa = de.campo(d, NOSSA).and_then(|n| de.dicionario(n));
            matches!(nossa.and_then(|n| de.campo(n, "PdfTodo")), Some(Object::Boolean(true)))
        })
    };
    let (mut ficam, mut saem, mut mudam) = (Vec::new(), HashSet::new(), Vec::new());
    for i in 0..quantas {
        let todas = da_pagina(c, i);
        if c.novas[i].is_none() {
            let (vao, nao): (Vec<_>, Vec<_>) = todas.into_iter().partition(|a| do_todo && e_do_todo(a));
            mudam.extend(vao);
            saem.extend(nao.iter().filter_map(|a| a.as_reference().ok()));
            continue;
        }
        let vivas: Vec<Object> = todas.into_iter().filter(|a| {
            let vai = de.dicionario(a).is_some_and(|d| !link_perdido(c, d));
            if let (false, Ok(id)) = (vai, a.as_reference()) {
                saem.insert(id);
            }
            vai
        }).collect();
        ficam.push((i, vivas));
    }
    if let Some((_, primeira)) = ficam.iter_mut().find(|(i, _)| de.pagina(*i).is_some()) {
        primeira.extend(mudam);
    }
    for id in ficam.iter().flat_map(|(_, v)| v).filter_map(|a| a.as_reference().ok()) {
        saem.remove(&id);
    }
    saem.into_iter().for_each(|id| c.deixar(id));
    ficam
}

/// Um link que levava a uma página que saiu: o que ele cobria vira texto comum.
fn link_perdido(c: &mut Copia, d: &Dictionary) -> bool {
    if c.nome(d, "Subtype") != b"Link" {
        return false;
    }
    match (d.get(b"Dest"), d.get(b"A")) {
        (Ok(destino), _) => c.destino(destino).is_none(),
        (_, Ok(acao)) => c.acao(acao).is_none(),
        _ => false,
    }
}

fn copiar_pagina(c: &mut Copia, d: &Dictionary, id: ObjectId, anotacoes: &[Object], giro: u16, recursos: &mut conteudo::Recursos) -> Dictionary {
    let de = c.de;
    let mut nova = c.dicionario(d, &["Type", "Parent", "Annots", "Resources", "MediaBox", "CropBox", "Rotate", "B", "AA", "DPart", "SeparationInfo"]);
    for caixa in ["MediaBox", "CropBox"] {
        if let Some(o) = de.herdado(d, caixa) {
            nova.set(caixa, c.valor(o));
        }
    }
    girar(&mut nova, de.herdado(d, "Rotate"), giro);
    nova.set("Resources", recursos.da_pagina(c, d));
    campos::acoes(c, d, &mut nova);
    let mut lista: Vec<Object> = Vec::new();
    let mut daqui: Vec<(ObjectId, ObjectId)> = Vec::new();
    for a in anotacoes {
        let Some(velha) = de.dicionario(a) else { continue };
        let numero = match a.as_reference() {
            // Um campo assinado vai como desenho, mais adiante.
            Ok(velho) if c.novo(velho).is_none() => continue,
            // A mesma página duas vezes no PDF: a segunda leva uma cópia.
            Ok(velho) => c.novo(velho).filter(|n| !c.novos.todos.contains_key(n)),
            Err(_) => None,
        };
        let numero = numero.unwrap_or_else(|| c.novos.numero());
        let mut anotacao = c.dicionario(velha, &["P", "Dest", "A", "AA", "Parent", "Kids"]);
        if let Some((destino, _)) = velha.get(b"Dest").ok().and_then(|o| c.destino(o)) {
            anotacao.set("Dest", destino);
        }
        campos::acoes(c, velha, &mut anotacao);
        if c.nome(velha, "Subtype") == b"Popup" {
            if let Ok(da_nota) = velha.get(b"Parent") {
                let da_nota = c.valor(da_nota);
                anotacao.set("Parent", da_nota);
            }
        }
        anotacao.set("P", id);
        c.novos.todos.insert(numero, anotacao.into());
        lista.push(numero.into());
        daqui.extend(a.as_reference().ok().map(|velho| (velho, numero)));
    }
    // Na segunda vez da mesma página, a resposta e a janelinha são das anotações daqui, e não das da primeira.
    let na_copia: HashMap<ObjectId, ObjectId> = daqui.iter().copied().collect();
    for (velho, numero) in daqui {
        let Some(velha) = de.objeto(velho).and_then(|o| o.as_dict().ok()) else { continue };
        for chave in [&b"IRT"[..], b"Popup", b"Parent"] {
            let outra = velha.get(chave).and_then(Object::as_reference).ok().and_then(|v| na_copia.get(&v));
            if let (Some(outra), Some(Object::Dictionary(d))) = (outra, c.novos.todos.get_mut(&numero)) {
                d.set(chave, *outra);
            }
        }
    }
    if !lista.is_empty() {
        nova.set("Annots", lista);
    }
    nova
}

fn girar(pagina: &mut Dictionary, ja: Option<&Object>, mais: u16) {
    let ja = ja.and_then(|o| o.as_float_f64().ok()).map_or(0, |g| (g / 90.0) as i64);
    let giro = (ja + i64::from(mais) / 90).rem_euclid(4) * 90;
    if giro != 0 {
        pagina.set("Rotate", giro);
    }
}

/// Uma página que não se lê fica em branco, do tamanho da vizinha, para as outras não mudarem de número.
fn em_branco(c: &mut Copia, indice: usize, giro: u16) -> Dictionary {
    let de = c.de;
    let mut d = dictionary! { "Resources" => Dictionary::new() };
    let vizinha = (0..indice).rev().chain(indice + 1..de.paginas().len()).find_map(|i| de.pagina(i));
    if let Some(caixa) = vizinha.and_then(|p| de.herdado(p, "MediaBox")) {
        d.set("MediaBox", c.valor(caixa));
    }
    girar(&mut d, vizinha.and_then(|p| de.herdado(p, "Rotate")), giro);
    d
}

fn numerar(novos: &mut Objetos, paginas: &[ObjectId], numeros: &[Numero]) -> Result<(), Falha> {
    if numeros.is_empty() {
        return Ok(());
    }
    // Uma das letras que todo leitor de PDF já tem.
    let letra = novos.por_repetivel(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" });
    for n in numeros {
        let pagina = paginas.get((n.pagina as usize).wrapping_sub(1)).ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "número fora do PDF"))?;
        // Até "ÿ", o código da letra é o mesmo nas duas tabelas.
        let texto: Option<String> = n.texto.chars().map(|c| u8::try_from(u32::from(c)).ok().filter(|b| *b >= 32).map(|b| format!("{b:02X}"))).collect();
        let texto = texto.ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "o número tem letras que não se escrevem"))?;
        let (seno, cosseno) = match n.giro % 360 {
            0 => (0, 1),
            90 => (1, 0),
            180 => (0, -1),
            _ => (-1, 0),
        };
        let por_cima = format!(
            "/Artifact <</Type /Pagination /Subtype /PageNumber>> BDC BT 0 g {{0}} {:.3} Tf {cosseno} {seno} {} {cosseno} {:.3} {:.3} Tm <{texto}> Tj ET EMC",
            n.tamanho, -seno, n.x, n.y
        );
        conteudo::estampar(novos, *pagina, &por_cima, &[("Font", "Numero", letra)]);
    }
    Ok(())
}

fn escrever(novos: Objetos, versao: String, catalogo: ObjectId, sobre: ObjectId) -> Result<Vec<u8>, Falha> {
    let mut doc = Document::with_version(versao);
    doc.max_id = novos.todos.len() as u32;
    doc.objects = novos.todos;
    doc.trailer.set("Root", catalogo);
    doc.trailer.set("Info", sobre);
    let mut conta = Sha256::new();
    for o in doc.objects.values() {
        if let Object::Stream(s) = o {
            conta.update(&s.content);
        }
    }
    conta.update(format!("{:?}", SystemTime::now()));
    let codigo = Object::String(conta.finalize()[..16].to_vec(), StringFormat::Hexadecimal);
    doc.trailer.set("ID", vec![codigo.clone(), codigo]);
    let mut bytes = Vec::new();
    doc.save_with_options(&mut bytes, SaveOptions { use_object_streams: true, use_xref_streams: true, ..SaveOptions::default() }).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
    if bytes.len() > 2 * pedidos::MAIOR_PDF {
        return Err(Falha::nova(Motivo::GrandeDemais, "o PDF novo passa de 2 GB"));
    }
    Ok(bytes)
}

/// O PDF novo abre, tem as páginas certas, e cada uma abre e tem o tamanho que tinha.
fn conferir(motor: &Motor, bytes: &[u8], folhas: &[((f64, f64), bool)]) -> Result<(), Falha> {
    let nao_deu = |o_que: String| Falha::nova(Motivo::Estrutura, o_que);
    let pdf = motor.abrir(bytes, None).map_err(|f| nao_deu(format!("o PDF novo não abre: {f}")))?;
    if pdf.paginas() != folhas.len() {
        return Err(nao_deu(format!("o PDF novo saiu com {} páginas, e não {}", pdf.paginas(), folhas.len())));
    }
    for (i, ((l, a), abria)) in folhas.iter().enumerate() {
        let (nl, na) = pdf.tamanho(i);
        if *abria && (!pdf.tem_pagina(i) || (nl - l).abs() > 0.05 || (na - a).abs() > 0.05) {
            return Err(nao_deu(format!("a página {} saiu diferente", i + 1)));
        }
    }
    Ok(())
}
