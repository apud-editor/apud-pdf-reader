//! Da interface para o PDF: criar, mudar e apagar, só acrescentando no fim do arquivo.
//!
//! Cada tipo vira a anotação do PDF que os outros programas conhecem: grifo, sublinhado, retângulo, texto e nota. O
//! trecho só comentado vira um balãozinho de comentário na margem, na altura da linha: a página fica limpa, e o
//! comentário aparece na lista de comentários de qualquer leitor.

use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::folha::{self, Folha};
use crate::formulario::{self, Formulario};
use crate::ler::{self, arredondar, arrumar, Achada, NOSSA};
use crate::pdf_a::anotacoes::balao as balao_desenhado;
use crate::pdf_a::marca;
use crate::pdfium::{CampoVisto, Motor, Pdf};
use crate::{aparencia, cores, datas, letra, Anotacao, Quadro};
use lopdf::{dictionary, text_string, Dictionary, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Repetir a mesma mudança não muda nada: se o leitor não souber se a gravação chegou ao fim, pode pedi-la de novo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "fazer", rename_all = "lowercase", deny_unknown_fields)]
pub enum Mudanca {
    /// Cria, ou troca a que tem o mesmo id.
    Por { anotacao: Anotacao },
    Apagar { id: String },
    /// O que fica escrito, ou escolhido, num campo de formulário. Nenhum valor: o campo fica vazio.
    Preencher { campo: String, valor: Vec<String> },
}

impl Mudanca {
    /// O que ela muda: a anotação ou o campo.
    pub fn de_quem(&self) -> &str {
        match self {
            Self::Por { anotacao } => anotacao.comum().id,
            Self::Apagar { id } => id,
            Self::Preencher { campo, .. } => campo,
        }
    }

    pub fn preenche(&self) -> bool {
        matches!(self, Self::Preencher { .. })
    }
}

const IMPRIME: i64 = 4;
/// O balãozinho tem sempre o mesmo tamanho e fica em pé.
const NAO_CRESCE_NEM_GIRA: i64 = 8 + 16;
const BALAO: f64 = 20.0;
const MARGEM: f64 = 8.0;
/// O amarelo-escuro do balãozinho: os outros leitores pintam o desenho deles com esta cor.
const COR_DO_BALAO: [f64; 3] = [0.89, 0.68, 0.17];

/// Os campos que este arquivo escreve. Os outros, que algum programa tenha posto numa anotação nossa, ficam.
const NOSSOS_CAMPOS: [&str; 28] = [
    "AP", "AS", "BE", "BS", "Border", "C", "CA", "CL", "ca", "BM", "Contents", "CreationDate", "DA", "DS", "F", "IC", "IT", "M",
    "NM", "Name", "Open", "Q", "QuadPoints", "RC", "RD", "Rect", "Rotate", "T",
];

/// Os bytes que se põem no fim do arquivo, já conferidos; nenhum, se não há nada para mudar.
pub fn anotar(motor: &Motor, pdf: &Pdf, doc: &Documento, senha: &str, mudancas: &[Mudanca]) -> Result<Vec<u8>, Falha> {
    let mut mesa = Mesa::nova(doc, pdf)?;
    // Só a última palavra sobre cada anotação e cada campo interessa.
    let mut por_id: BTreeMap<(bool, &str), (usize, &Mudanca)> = BTreeMap::new();
    for (ordem, m) in mudancas.iter().enumerate() {
        por_id.insert((m.preenche(), m.de_quem()), (ordem, m));
    }
    let mut em_ordem: Vec<_> = por_id.into_values().collect();
    em_ordem.sort_by_key(|(ordem, _)| *ordem);
    for (_, m) in em_ordem {
        match m {
            Mudanca::Por { anotacao } => mesa.por(anotacao)?,
            Mudanca::Apagar { id } => mesa.apagar(id),
            Mudanca::Preencher { campo, valor } => mesa.preencher(campo, valor)?,
        }
    }
    mesa.ligar();
    if mesa.mudados.is_empty() && mesa.listas.is_empty() {
        return Ok(Vec::new());
    }
    mesa.fechar_as_listas();
    let mut final_novo = doc.final_novo(&mesa.mudados)?;
    let mut novo = [pdf.bytes, &final_novo].concat();
    // Um PDF/A que deixa de ser não continua a dizer que é.
    if let Some((id, ficha)) = marca::depois_de_anotar(doc, pdf.bytes, &novo) {
        mesa.mudados.insert(id, ficha);
        final_novo = doc.final_novo(&mesa.mudados)?;
        novo = [pdf.bytes, &final_novo].concat();
    }
    mesa.conferir(motor, &novo, senha)?;
    Ok(final_novo)
}

/// Onde se junta o que vai mudar, sem mexer no documento.
pub(crate) struct Mesa<'d, 'b> {
    pub doc: &'d Documento<'b>,
    pdf: &'d Pdf<'b>,
    achadas: Vec<Achada>,
    /// A lista de anotações de cada página tocada. Um lugar vazio é uma anotação apagada.
    listas: BTreeMap<usize, Vec<Option<Object>>>,
    mudados: BTreeMap<ObjectId, Object>,
    /// As que saíram da lista da página.
    apagadas: BTreeSet<ObjectId>,
    /// A dos textos escritos na página, assim que um deles precisou dela.
    letra: Option<ObjectId>,
    proximo: u32,
    /// Só se lê se há o que preencher.
    formulario: Option<Formulario>,
    /// A posição de cada campo preenchido em `formulario`.
    preenchidos: BTreeSet<usize>,
    /// O PDF diz que é um PDF/A.
    em_pdf_a: bool,
}

impl<'d, 'b> Mesa<'d, 'b> {
    fn nova(doc: &'d Documento<'b>, pdf: &'d Pdf<'b>) -> Result<Self, Falha> {
        let (listas, mudados) = (BTreeMap::new(), BTreeMap::new());
        Ok(Self { achadas: ler::ler(doc), listas, mudados, apagadas: BTreeSet::new(), letra: None, proximo: doc.proximo_numero()?, doc, pdf, formulario: None, preenchidos: BTreeSet::new(), em_pdf_a: marca::no_documento(doc) })
    }

    fn lista(&mut self, indice: usize) -> &mut Vec<Option<Object>> {
        let doc = self.doc;
        self.listas.entry(indice).or_insert_with(|| ler::lista_da_pagina(doc, indice).into_iter().map(Some).collect())
    }

    pub fn numero_novo(&mut self) -> ObjectId {
        self.proximo += 1;
        (self.proximo - 1, 0)
    }

    /// O objeto como ele está agora, já com o que mudou.
    pub fn agora(&self, id: ObjectId) -> Option<&Object> {
        self.mudados.get(&id).or_else(|| self.doc.objeto(id))
    }

    pub fn trocar(&mut self, id: ObjectId, objeto: Object) {
        self.mudados.insert(id, objeto);
    }

    fn preencher(&mut self, id: &str, valor: &[String]) -> Result<(), Falha> {
        let mut f = self.formulario.take().unwrap_or_else(|| formulario::ler(self.doc));
        let feito = match f.achados.iter().position(|a| a.campo.id == id) {
            None => Err(Falha::nova(Motivo::PedidoErrado, "o PDF não tem esse campo")),
            Some(i) => formulario::valor_certo(&f.achados[i].campo, valor).map(|valor| {
                if f.achados[i].campo.valor != valor {
                    formulario::preencher(self, &f.achados[i], &valor);
                    f.achados[i].campo.valor = valor;
                    self.preenchidos.insert(i);
                }
            }),
        };
        self.formulario = Some(f);
        feito
    }

    fn por(&mut self, a: &Anotacao) -> Result<(), Falha> {
        let a = &mut arrumada(a)?;
        let indice = self.pagina_de(a)?;
        if let Anotacao::Texto { giro, .. } = a {
            *giro = giro.filter(|g| *g != ler::giro_da_pagina(self.doc, indice as u32 + 1));
        }
        let Some(i) = self.achadas.iter().position(|x| x.atende_por(a.comum().id)) else {
            return self.criar(a, indice);
        };
        let velha = self.achadas[i].clone();
        if iguais(&velha.anotacao, a) {
            // Passou a responder a outra: quem escreve isso é o `ligar`, também numa de outro programa.
            self.achadas[i].anotacao.responder_a(a.responde_a().map(Into::into));
            return Ok(());
        }
        if velha.anotacao.comum().de_fora {
            return Err(Falha::nova(Motivo::PedidoErrado, "uma anotação de outro programa se apaga, mas não se muda"));
        }
        // A do PDF todo mora numa página qualquer, e fica nela.
        let indice = if a.comum().pagina.is_none() && velha.anotacao.comum().pagina.is_none() { velha.indice } else { indice };
        let objeto = velha.objeto.unwrap_or_else(|| self.numero_novo());
        let campos = self.dicionario_de(&velha);
        let d = self.escrever(a, indice, Some((&velha, campos)))?;
        self.mudados.insert(objeto, Object::Dictionary(d));
        let referencia = Some(Object::Reference(objeto));
        let mesmo_lugar = velha.indice == indice;
        self.lista(velha.indice)[velha.posicao] = if mesmo_lugar { referencia.clone() } else { None };
        let mut posicao = velha.posicao;
        if !mesmo_lugar {
            posicao = self.lista(indice).len();
            self.lista(indice).push(referencia);
        }
        self.achadas[i] = Achada { anotacao: a.clone(), indice, objeto: Some(objeto), posicao, outro_codigo: velha.outro_codigo };
        Ok(())
    }

    fn criar(&mut self, a: &Anotacao, indice: usize) -> Result<(), Falha> {
        let voltou = self.a_que_foi_apagada(a);
        let objeto = match voltou {
            Some(o) => o,
            None => {
                let d = self.escrever(a, indice, None)?;
                let o = self.numero_novo();
                self.mudados.insert(o, Object::Dictionary(d));
                o
            }
        };
        let posicao = self.lista(indice).len();
        self.lista(indice).push(Some(Object::Reference(objeto)));
        if let Some(janelinha) = voltou.and_then(|o| self.janelinha_de(o)) {
            self.lista(indice).push(Some(Object::Reference(janelinha)));
        }
        let outro_codigo = format!("fora-{}-{}", objeto.0, objeto.1);
        self.achadas.push(Achada { anotacao: a.clone(), indice, objeto: Some(objeto), posicao, outro_codigo });
        Ok(())
    }

    /// Apagar só tira da lista da página; a anotação continua escrita no arquivo. Ao desfazer, a mesma volta para a
    /// lista, tal como o outro programa a fez.
    fn a_que_foi_apagada(&self, a: &Anotacao) -> Option<ObjectId> {
        let c = a.comum();
        let pagina = c.pagina.unwrap_or(1);
        let mut candidatas = self.doc.objetos().filter_map(|(&o, objeto)| match objeto {
            Object::Dictionary(d) if d.has(b"Subtype") && d.has(b"Rect") => Some((o, d)),
            _ => None,
        });
        let (objeto, _) = candidatas.find(|(o, d)| {
            let mesmo_codigo = ler::texto(self.doc, d, "NM") == c.id || format!("fora-{}-{}", o.0, o.1) == c.id;
            mesmo_codigo && ler::entender(self.doc, d, pagina, c.id.into()).is_some_and(|velha| iguais(&velha, a))
        })?;
        (!self.achadas.iter().any(|x| x.objeto == Some(objeto))).then_some(objeto)
    }

    /// A que saiu da lista junto com ela.
    fn janelinha_de(&self, anotacao: ObjectId) -> Option<ObjectId> {
        let janelinha = self.doc.objeto(anotacao)?.as_dict().ok()?.get(b"Popup").ok()?.as_reference().ok()?;
        let d = self.doc.objeto(janelinha)?.as_dict().ok()?;
        let dela = d.get(b"Parent").and_then(Object::as_reference).is_ok_and(|a| a == anotacao);
        (dela && matches!(self.doc.campo(d, "Subtype"), Some(Object::Name(n)) if n == b"Popup")).then_some(janelinha)
    }

    /// Põe no arquivo a quem cada nota responde. Só se escreve de novo a que mudou: a que passou para outro trecho, a que
    /// respondia a uma resposta que se apagou (ela continua na conversa), a que ficou sem ter a quem responder.
    fn ligar(&mut self) {
        let querem = {
            let mut onde: HashMap<&str, usize> = self.achadas.iter().enumerate().map(|(i, a)| (&a.outro_codigo[..], i)).collect();
            onde.extend(self.achadas.iter().enumerate().map(|(i, a)| (a.anotacao.comum().id, i)));
            ler::primeiras(self.achadas.iter().map(|a| onde.get(a.anotacao.responde_a()?).copied()).collect())
        };
        // Mudar uma pode mudar a conversa das que respondiam a ela: confere de novo até não haver o que mudar.
        for _ in 0..=self.achadas.len() {
            let estao = ler::primeiras(ler::a_quem_respondem(&self.achadas, |a| self.escrita(a)));
            // Quem ficou sem o comentário não continua apontando para ele: outro programa poderia não a mostrar.
            let sobrou = |i: usize| {
                let a = &self.achadas[i];
                matches!(a.anotacao, Anotacao::Nota { .. }) && self.escrita(a).and_then(ler::aponta_para).is_some_and(|o| self.apagadas.contains(&o))
            };
            let mudam: Vec<usize> = (0..estao.len()).filter(|i| estao[*i] != querem[*i] || sobrou(*i)).collect();
            if mudam.is_empty() {
                break;
            }
            for i in mudam {
                let a_quem = querem[i].map(|p| self.com_numero(p));
                let objeto = self.com_numero(i);
                let Some(mut d) = self.escrita(&self.achadas[i]).cloned() else { continue };
                d.remove(b"IRT");
                d.remove(b"RT");
                if let Some(a_quem) = a_quem {
                    d.set("IRT", a_quem);
                }
                self.mudados.insert(objeto, Object::Dictionary(d));
            }
        }
        for (i, primeira) in querem.into_iter().enumerate() {
            let quem = primeira.map(|p| self.achadas[p].anotacao.comum().id.to_string());
            self.achadas[i].anotacao.responder_a(quem);
        }
    }

    /// Como ela está agora, já com o que mudou.
    fn escrita(&self, a: &Achada) -> Option<&Dictionary> {
        match a.objeto.and_then(|o| self.mudados.get(&o)) {
            Some(o) => o.as_dict().ok(),
            None => ler::dicionario_de(self.doc, a),
        }
    }

    /// A que está escrita dentro da lista da página não tem número, e ninguém pode responder a ela: ganha um.
    fn com_numero(&mut self, i: usize) -> ObjectId {
        if let Some(o) = self.achadas[i].objeto {
            return o;
        }
        let mut d = self.escrita(&self.achadas[i]).cloned().unwrap_or_default();
        // O código dela vinha de não ter número.
        d.set("NM", text_string(self.achadas[i].anotacao.comum().id));
        let objeto = self.numero_novo();
        self.mudados.insert(objeto, Object::Dictionary(d));
        let (indice, posicao) = (self.achadas[i].indice, self.achadas[i].posicao);
        self.lista(indice)[posicao] = Some(Object::Reference(objeto));
        self.achadas[i].objeto = Some(objeto);
        objeto
    }

    fn apagar(&mut self, id: &str) {
        let Some(i) = self.achadas.iter().position(|x| x.atende_por(id)) else { return };
        let achada = self.achadas.remove(i);
        self.apagadas.extend(achada.objeto);
        let doc = self.doc;
        // A janelinha que alguns programas penduram na anotação vai junto.
        let janelinha = |item: &Object| {
            let Some(Object::Dictionary(d)) = doc.seguir(item) else { return false };
            matches!(doc.campo(d, "Subtype"), Some(Object::Name(n)) if n == b"Popup")
                && achada.objeto.is_some_and(|o| matches!(d.get(b"Parent"), Ok(Object::Reference(p)) if *p == o))
        };
        let lista = self.lista(achada.indice);
        lista[achada.posicao] = None;
        for item in lista.iter_mut() {
            if item.as_ref().is_some_and(janelinha) {
                *item = None;
            }
        }
    }

    /// Em que página a anotação se escreve. A nota do PDF todo fica na primeira que se lê.
    fn pagina_de(&self, a: &Anotacao) -> Result<usize, Falha> {
        let paginas = self.doc.paginas();
        let achada = match a.comum().pagina {
            Some(p) => (p as usize).checked_sub(1).filter(|i| self.doc.pagina(*i).is_some()),
            None => (0..paginas.len()).find(|i| self.doc.pagina(*i).is_some()),
        };
        let indice = achada.ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "o PDF não tem essa página, ou ela não se lê"))?;
        // Um PDF pode repetir a mesma página; as anotações dela são umas só.
        Ok(paginas.iter().position(|p| *p == paginas[indice]).unwrap_or(indice))
    }

    fn dicionario_de(&self, achada: &Achada) -> Dictionary {
        let item = match achada.objeto {
            Some(o) => self.mudados.get(&o).or_else(|| self.doc.objeto(o)).cloned(),
            None => ler::lista_da_pagina(self.doc, achada.indice).get(achada.posicao).cloned(),
        };
        match item {
            Some(Object::Dictionary(d)) => d,
            _ => Dictionary::new(),
        }
    }

    fn escrever(&mut self, a: &Anotacao, indice: usize, velha: Option<(&Achada, Dictionary)>) -> Result<Dictionary, Falha> {
        let doc = self.doc;
        let pagina = doc.pagina(indice).ok_or_else(|| Falha::nova(Motivo::PedidoErrado, "a página não se lê"))?;
        let folha = Folha::de(doc, pagina);
        let (lugar_antigo, mut d) = match velha {
            Some((v, campos)) => (lugar_do_balao(doc, v, a, &campos), campos),
            None => (None, Dictionary::new()),
        };
        for chave in NOSSOS_CAMPOS {
            d.remove(chave.as_bytes());
        }
        let c = a.comum();
        d.set("Type", "Annot");
        d.set("P", doc.paginas()[indice]);
        d.set("NM", text_string(c.id));
        if !c.autor.is_empty() {
            d.set("T", text_string(c.autor));
        }
        for (chave, iso) in [("CreationDate", c.criada_em), ("M", c.mudada_em)] {
            if let Some(data) = datas::para_pdf(iso) {
                d.set(chave, text_string(&data));
            }
        }
        d.set("F", IMPRIME);

        let mut nossa = dictionary! { "Versao" => 1 };
        if c.de_fora {
            nossa.set("DeFora", true);
        }
        let desenho;
        let balao = |mesa: &Self, d: &mut Dictionary, nome: &str, x: f64, y: f64| {
            d.set("Subtype", "Text");
            d.set("Name", nome);
            d.set("F", IMPRIME + NAO_CRESCE_NEM_GIRA);
            d.set("C", COR_DO_BALAO.map(Object::Real).to_vec());
            let lugar = lugar_antigo.unwrap_or_else(|| mesa.lugar_livre(indice, &folha, x, y));
            d.set("Rect", aparencia::quatro(&lugar));
            // Vai sem desenho, e cada leitor põe o dele. No PDF/A, toda anotação tem de levar o seu.
            mesa.em_pdf_a.then(|| balao_desenhado(&lugar, COR_DO_BALAO))
        };
        match a {
            Anotacao::Grifo { cor, quadros, trecho, comentario, .. } => {
                nossa.set("Tipo", "Grifo");
                nossa.set("Trecho", texto_do_pdf(trecho));
                d.set("Contents", texto_do_pdf(comentario));
                match cor {
                    Some(cor) => {
                        let caixa = em_volta(quadros);
                        d.set("Subtype", "Highlight");
                        d.set("Rect", aparencia::quatro(&caixa));
                        d.set("QuadPoints", em_lista(&self.cantos(indice, &folha, quadros)));
                        d.set("C", cores::rgb(*cor).map(|n| Object::Real(n.into())).to_vec());
                        desenho = Some(aparencia::pintado(quadros, &caixa, *cor));
                    }
                    None => {
                        nossa.set("Quadros", quadros.iter().flat_map(|q| [q.x1, q.y1, q.x2, q.y2]).map(Object::Real).collect::<Vec<_>>());
                        desenho = balao(self, &mut d, "Comment", MARGEM, folha.topo(&quadros[0]));
                    }
                }
            }
            Anotacao::Sublinhado { quadros, trecho, comentario, .. } => {
                let caixa = em_volta(quadros);
                nossa.set("Tipo", "Sublinhado");
                nossa.set("Trecho", texto_do_pdf(trecho));
                d.set("Contents", texto_do_pdf(comentario));
                d.set("Subtype", "Underline");
                d.set("Rect", aparencia::quatro(&caixa));
                d.set("C", vec![Object::Real(0.149); 3]);
                let cantos = self.cantos(indice, &folha, quadros);
                d.set("QuadPoints", em_lista(&cantos));
                desenho = Some(aparencia::sublinhado(&cantos, &caixa));
            }
            Anotacao::Area { cor, quadro, comentario, .. } => {
                nossa.set("Tipo", "Area");
                d.set("Contents", texto_do_pdf(comentario));
                match cor {
                    Some(cor) => {
                        let rgb = cores::rgb(*cor).map(|n| Object::Real(n.into())).to_vec();
                        d.set("Subtype", "Square");
                        d.set("Rect", aparencia::quatro(quadro));
                        d.set("C", rgb.clone());
                        d.set("IC", rgb);
                        d.set("BS", dictionary! { "Type" => "Border", "W" => 0 });
                        desenho = Some(aparencia::pintado(&[*quadro], quadro, *cor));
                    }
                    None => {
                        nossa.set("Quadro", aparencia::quatro(quadro));
                        desenho = balao(self, &mut d, "Comment", MARGEM, folha.topo(quadro));
                    }
                }
            }
            Anotacao::Texto { quadro, texto, giro, .. } => {
                // Numa página que se girou depois, o texto continua deitado com ela, e a caixa é a dele.
                let giro = giro.unwrap_or(folha.giro);
                nossa.set("Tipo", "Texto");
                d.set("Contents", texto_do_pdf(texto));
                d.set("Subtype", "FreeText");
                d.set("Rect", aparencia::quatro(quadro));
                d.set("BS", dictionary! { "Type" => "Border", "W" => 0 });
                if giro != 0 {
                    d.set("Rotate", giro);
                }
                // Com letra que a Archivo não tem, vai sem desenho: cada leitor usa a letra que tiver, em vez de mostrar
                // um quadradinho nosso.
                let pronto = letra::ler(texto).map(|linhas| aparencia::escrito(&linhas, quadro, giro, self.letra()));
                let tamanho = pronto.as_ref().map_or(aparencia::LETRA, |(_, tamanho)| *tamanho);
                // Só para quem for mudar o texto em outro programa: lá, a letra que todos têm é a Helvetica.
                d.set("DA", Object::string_literal(format!("0.149 0.149 0.149 rg /Helv {tamanho} Tf")));
                desenho = pronto.map(|(desenho, _)| desenho);
            }
            Anotacao::Nota { pagina, texto, .. } => {
                nossa.set("Tipo", "Nota");
                if pagina.is_none() {
                    nossa.set("PdfTodo", true);
                }
                d.set("Contents", texto_do_pdf(texto));
                desenho = balao(self, &mut d, "Note", MARGEM, MARGEM);
            }
        }
        d.set(NOSSA, nossa);
        if let Some(desenho) = desenho {
            d.set("AP", self.desenho(desenho));
        }
        Ok(d)
    }

    /// O texto pode estar deitado em relação à página: quem sabe é o PDFium. Sem texto (numa página escaneada), vale o
    /// jeito como a página aparece.
    fn cantos(&self, indice: usize, folha: &Folha, quadros: &[Quadro]) -> Vec<[(f64, f64); 4]> {
        let giro = self.pdf.pagina(indice).and_then(|p| p.giro_do_texto(quadros)).unwrap_or(folha.giro);
        quadros.iter().map(|q| folha::cantos(q, giro)).collect()
    }

    fn desenho(&mut self, desenho: Stream) -> Dictionary {
        let numero = self.numero_novo();
        self.mudados.insert(numero, Object::Stream(desenho));
        dictionary! { "N" => numero }
    }

    /// A letra vai uma vez só em cada PDF, e serve a todos os textos dele.
    pub fn letra(&mut self) -> ObjectId {
        let doc = self.doc;
        let letra = self.letra.or_else(|| letra::no_pdf(doc.objetos(), |id| doc.objeto(id))).unwrap_or_else(|| {
            let numeros = [(); 5].map(|_| self.numero_novo());
            self.mudados.extend(letra::pecas(numeros));
            numeros[0]
        });
        self.letra = Some(letra);
        letra
    }

    /// Ao lado dos balões que a página já tem, nunca em cima: em cima, um deles não se abre.
    fn lugar_livre(&self, indice: usize, folha: &Folha, x: f64, y: f64) -> Quadro {
        let itens = match self.listas.get(&indice) {
            Some(l) => l.iter().flatten().cloned().collect(),
            None => ler::lista_da_pagina(self.doc, indice),
        };
        let ocupados: Vec<Quadro> = itens
            .iter()
            .filter_map(|o| match o {
                Object::Reference(id) => self.mudados.get(id).or_else(|| self.doc.objeto(*id)),
                outro => Some(outro),
            })
            .filter_map(|o| match o {
                Object::Dictionary(d) => Some(d),
                _ => None,
            })
            .filter(|d| matches!(self.doc.campo(d, "Subtype"), Some(Object::Name(n)) if n == b"Text"))
            .filter_map(|d| ler::um_quadro(self.doc, self.doc.campo(d, "Rect")))
            .collect();
        let livre = |q: &Quadro| ocupados.iter().all(|o| q.x2 <= o.x1 || o.x2 <= q.x1 || q.y2 <= o.y1 || o.y2 <= q.y1);
        let y = y.clamp(0.0, (folha.altura() - BALAO).max(0.0));
        let ultimo = (folha.largura() - BALAO).max(0.0);
        let lugares = (0..).map(|n| x + n as f64 * (BALAO + 4.0)).take_while(|x| *x <= ultimo);
        lugares.map(|x| folha.quadrado(x, y, BALAO)).find(livre).unwrap_or_else(|| folha.quadrado(x, y, BALAO))
    }

    fn fechar_as_listas(&mut self) {
        let doc = self.doc;
        let paginas = doc.paginas();
        for (indice, lista) in std::mem::take(&mut self.listas) {
            let itens = Object::Array(lista.iter().flatten().cloned().collect());
            let Some(pagina) = doc.pagina(indice) else { continue };
            // Quando a lista tem número, só ela se escreve de novo. A menos que outra página use a mesma lista.
            let numero = pagina.get(b"Annots").ok().and_then(|o| o.as_reference().ok()).filter(|n| {
                let usa = |i: usize| doc.pagina(i).and_then(|p| p.get(b"Annots").ok()).and_then(|o| o.as_reference().ok()) == Some(*n);
                matches!(doc.objeto(*n), Some(Object::Array(_)))
                    && (0..paginas.len()).filter(|i| usa(*i)).all(|i| paginas[i] == paginas[indice])
            });
            let numero = numero.unwrap_or_else(|| {
                let novo = self.numero_novo();
                let mut pagina = pagina.clone();
                pagina.set("Annots", novo);
                self.mudados.insert(paginas[indice], Object::Dictionary(pagina));
                novo
            });
            self.mudados.insert(numero, itens);
            self.listas.insert(indice, lista);
        }
    }

    /// Lê o arquivo novo do começo, com os dois motores, antes de ele chegar perto do disco: as anotações são as que se
    /// pediram, e nada do que já existia mudou.
    fn conferir(&self, motor: &Motor, novo: &[u8], senha: &str) -> Result<(), Falha> {
        let errado = |o_que: &str| Err(Falha::nova(Motivo::Estrutura, format!("ao conferir: {o_que}")));
        let depois = Documento::abrir(novo, senha, false)?;
        if depois.indice_foi_refeito() || depois.paginas() != self.doc.paginas() {
            return errado("o índice novo não serviu");
        }
        for (id, objeto) in self.doc.objetos() {
            if !self.mudados.contains_key(id) && depois.objeto(*id) != Some(objeto) {
                return errado(&format!("o objeto {} mudou", id.0));
            }
        }
        for &indice in self.listas.keys() {
            let sem_lista = |doc: &Documento| {
                let mut p = doc.pagina(indice).cloned().unwrap_or_default();
                p.remove(b"Annots");
                p
            };
            if sem_lista(&depois) != sem_lista(self.doc) {
                return errado(&format!("a página {} mudou", indice + 1));
            }
        }
        // De uma anotação de outro programa, só muda a quem ela responde.
        for objeto in self.achadas.iter().filter(|a| a.anotacao.comum().de_fora).filter_map(|a| a.objeto) {
            let sem_a_ligacao = |o: &Object| {
                let mut d = o.as_dict().cloned().unwrap_or_default();
                [b"IRT", &b"RT"[..]].iter().for_each(|c| drop(d.remove(c)));
                d
            };
            if let (Some(antes), Some(agora)) = (self.doc.objeto(objeto), self.mudados.get(&objeto)) {
                if sem_a_ligacao(antes) != sem_a_ligacao(agora) {
                    return errado(&format!("a anotação {} mudou mais do que devia", objeto.0));
                }
            }
        }
        let lidas = ler::ler(&depois);
        let (pedidos, lidos) = (ler::numeros_por_id(&self.achadas), ler::numeros_por_id(&lidas));
        let achou = |a: &Achada| {
            let lida = lidas.iter().find(|l| l.indice == a.indice && l.atende_por(a.anotacao.comum().id));
            lida.is_some_and(|l| {
                let responde = |x: &Achada, numeros: &HashMap<&str, ObjectId>| x.anotacao.responde_a().map(|q| numeros.get(q).copied());
                iguais(&l.anotacao, &com_a_pagina(&a.anotacao, a.indice)) && responde(l, &lidos) == responde(a, &pedidos)
            })
        };
        if lidas.len() != self.achadas.len() || !self.achadas.iter().all(achou) {
            return errado("as anotações não são as que se pediram");
        }

        let pdf = motor.abrir(novo, Some(senha))?;
        if pdf.paginas() != depois.paginas().len() {
            return errado("o PDFium vê outro número de páginas");
        }
        self.conferir_os_campos(&depois, &pdf)?;
        for (&indice, lista) in &self.listas {
            let Some(pagina) = pdf.pagina(indice) else { return errado("o PDFium não abre a página anotada") };
            let vistos: BTreeSet<String> = pagina.codigos().into_iter().collect();
            let quantas = lista.iter().flatten().count();
            // As de outro programa, que já estavam lá, podem não ter código escrito: já se conferiram acima.
            let nossa = |a: &Achada| !(a.anotacao.comum().de_fora && a.objeto.is_some_and(|o| self.doc.objeto(o).is_some()));
            let faltou = self.achadas.iter().filter(|a| a.indice == indice && nossa(a) && a.objeto.is_some_and(|o| self.mudados.contains_key(&o)));
            if pagina.codigos().len() != quantas || !faltou.into_iter().all(|a| vistos.contains(a.anotacao.comum().id)) {
                return errado("o PDFium vê outras anotações");
            }
        }
        Ok(())
    }

    /// Cada campo tem o valor que se pediu, para os dois motores, e nada mais mudou nele nem nos outros.
    fn conferir_os_campos(&self, depois: &Documento, pdf: &Pdf) -> Result<(), Falha> {
        let errado = |o_que: String| Err(Falha::nova(Motivo::Estrutura, format!("ao conferir: {o_que}")));
        let Some(f) = self.formulario.as_ref().filter(|_| !self.preenchidos.is_empty()) else { return Ok(()) };
        let lidos = formulario::ler(depois);
        if lidos.achados.len() != f.achados.len() {
            return errado("os campos do formulário são outros".into());
        }
        if let Some((a, _)) = f.achados.iter().zip(&lidos.achados).find(|(a, l)| a.campo != l.campo) {
            return errado(format!("o campo {} não ficou como se pediu", a.campo.id));
        }
        let paginas: BTreeSet<ObjectId> = self.doc.paginas().iter().copied().collect();
        for (id, objeto) in self.mudados.iter().filter(|(id, _)| !paginas.contains(id)) {
            let Some(antes @ Object::Dictionary(d)) = self.doc.objeto(*id) else { continue };
            // As anotações têm a conferência delas.
            let e_anotacao = d.has(b"Rect") && !matches!(self.doc.campo(d, "Subtype"), Some(Object::Name(n)) if n == b"Widget");
            if !e_anotacao && !so_preencheu(antes, objeto) {
                return errado(format!("o objeto {} mudou mais do que devia", id.0));
            }
        }
        let mut por_pagina: BTreeMap<usize, Vec<(usize, CampoVisto)>> = BTreeMap::new();
        for a in self.preenchidos.iter().map(|i| &f.achados[*i]) {
            for (w, lugar) in a.widgets.iter().zip(&a.campo.lugares) {
                // Apagar uma anotação muda a posição das que vinham depois dela.
                let posicao = self.listas.get(&w.indice).map_or(w.posicao, |l| l[..w.posicao].iter().flatten().count());
                let valor = a.campo.valor.first();
                let certo = match &lugar.estado {
                    Some(estado) => CampoVisto::Marca(Some(estado) == valor),
                    None => CampoVisto::Texto(valor.cloned().unwrap_or_default()),
                };
                por_pagina.entry(w.indice).or_default().push((posicao, certo));
            }
        }
        for (indice, certos) in por_pagina {
            let posicoes: Vec<usize> = certos.iter().map(|(p, _)| *p).collect();
            let vistos = pdf.campos(indice, &posicoes);
            // Um campo solto, fora da árvore do formulário, o PDFium não conhece.
            let outro = vistos.iter().zip(&certos).find(|(v, (_, certo))| v.as_ref().is_some_and(|v| v != certo));
            if vistos.len() != certos.len() || outro.is_some() {
                return errado(format!("o PDFium vê outro valor num campo da página {}: {outro:?}", indice + 1));
            }
        }
        Ok(())
    }
}

/// O campo, o lugar dele ou o formulário só mudaram no que preencher muda.
fn so_preencheu(antes: &Object, depois: &Object) -> bool {
    let (Object::Dictionary(antes), Object::Dictionary(depois)) = (antes, depois) else { return antes == depois };
    let resto = |d: &Dictionary| {
        let mut d = d.clone();
        formulario::SO_MUDA.iter().for_each(|c| {
            d.remove(c);
        });
        d
    };
    // Quando o formulário está escrito dentro do catálogo, o resto dele também tem de ser o mesmo.
    let dentro = match (antes.get(b"AcroForm"), depois.get(b"AcroForm")) {
        (Ok(a), Ok(b)) => so_preencheu(a, b),
        (a, b) => a.is_err() == b.is_err(),
    };
    dentro && resto(antes) == resto(depois)
}

/// O balãozinho fica onde está, se o que ele comenta não saiu do lugar. A pessoa pode tê-lo arrastado em outro programa.
fn lugar_do_balao(doc: &Documento, velha: &Achada, nova: &Anotacao, campos: &Dictionary) -> Option<Quadro> {
    let era_balao = matches!(doc.campo(campos, "Subtype"), Some(Object::Name(n)) if n == b"Text");
    let mesmo_lugar = match (&velha.anotacao, nova) {
        (Anotacao::Grifo { quadros: a, pagina: p, .. }, Anotacao::Grifo { quadros: b, pagina: q, .. }) => a == b && p == q,
        (Anotacao::Area { quadro: a, pagina: p, .. }, Anotacao::Area { quadro: b, pagina: q, .. }) => a == b && p == q,
        (Anotacao::Nota { pagina: p, .. }, Anotacao::Nota { pagina: q, .. }) => p == q,
        _ => false,
    };
    (era_balao && mesmo_lugar).then(|| ler::um_quadro(doc, doc.campo(campos, "Rect"))).flatten()
}

fn texto_do_pdf(t: &str) -> Object {
    text_string(&t.replace('\n', "\r"))
}

fn em_volta(quadros: &[Quadro]) -> Quadro {
    let maior = |a: Quadro, b: &Quadro| Quadro { x1: a.x1.min(b.x1), y1: a.y1.min(b.y1), x2: a.x2.max(b.x2), y2: a.y2.max(b.y2) };
    quadros[1..].iter().fold(quadros[0], maior)
}

fn em_lista(cantos: &[[(f64, f64); 4]]) -> Vec<Object> {
    cantos.iter().flatten().flat_map(|(x, y)| [Object::Real(*x), Object::Real(*y)]).collect()
}

fn com_a_pagina(a: &Anotacao, indice: usize) -> Anotacao {
    let mut a = a.clone();
    match &mut a {
        Anotacao::Grifo { pagina, .. } | Anotacao::Sublinhado { pagina, .. } | Anotacao::Area { pagina, .. } | Anotacao::Texto { pagina, .. } => {
            *pagina = indice as u32 + 1;
        }
        Anotacao::Nota { pagina, .. } => *pagina = pagina.map(|_| indice as u32 + 1),
    }
    a
}

/// A mesma anotação, do jeito que ela volta do PDF. Recusa a que o PDF não consegue guardar.
fn arrumada(a: &Anotacao) -> Result<Anotacao, Falha> {
    let errado = |o_que: &str| Falha::nova(Motivo::PedidoErrado, o_que.to_string());
    let mut a = a.clone();
    let c = a.comum();
    if c.id.is_empty() || arrumar(c.id) != c.id || c.id.contains('\n') {
        return Err(errado("a anotação não tem um id que sirva"));
    }
    for data in [c.criada_em, c.mudada_em] {
        // Só a de fora pode não ter data.
        if datas::para_pdf(data).is_none() && !(c.de_fora && data.is_empty()) {
            return Err(errado("a data não está em ISO 8601"));
        }
    }
    let quadro_certo = |q: &mut Quadro| {
        *q = Quadro { x1: arredondar(q.x1), y1: arredondar(q.y1), x2: arredondar(q.x2), y2: arredondar(q.y2) };
        let serve = [q.x1, q.y1, q.x2, q.y2].iter().all(|n| n.is_finite() && n.abs() < 1e6) && q.x1 < q.x2 && q.y1 < q.y2;
        serve.then_some(()).ok_or_else(|| errado("o quadro não tem tamanho"))
    };
    match &mut a {
        Anotacao::Grifo { quadros, trecho, comentario, .. } | Anotacao::Sublinhado { quadros, trecho, comentario, .. } => {
            if quadros.is_empty() {
                return Err(errado("o trecho não tem nenhum quadro"));
            }
            quadros.iter_mut().try_for_each(quadro_certo)?;
            (*trecho, *comentario) = (arrumar(trecho), arrumar(comentario));
        }
        Anotacao::Area { quadro, comentario, .. } => {
            quadro_certo(quadro)?;
            *comentario = arrumar(comentario);
        }
        Anotacao::Texto { quadro, texto, giro, .. } => {
            if giro.is_some_and(|g| ![0, 90, 180, 270].contains(&g)) {
                return Err(errado("o giro do texto não é de um quarto de volta"));
            }
            quadro_certo(quadro)?;
            *texto = arrumar(texto);
        }
        Anotacao::Nota { texto, .. } => *texto = arrumar(texto),
    }
    match &mut a {
        Anotacao::Grifo { autor, criada_em, mudada_em, .. }
        | Anotacao::Sublinhado { autor, criada_em, mudada_em, .. }
        | Anotacao::Area { autor, criada_em, mudada_em, .. }
        | Anotacao::Texto { autor, criada_em, mudada_em, .. }
        | Anotacao::Nota { autor, criada_em, mudada_em, .. } => {
            *autor = arrumar(autor);
            for data in [criada_em, mudada_em] {
                *data = datas::para_iso(&datas::para_pdf(data).unwrap_or_default());
            }
        }
    }
    Ok(a)
}

/// Sem olhar o id (quem chama já o conferiu), o trecho das de fora, que não está escrito nelas, nem a quem ela responde: o
/// código da outra pode ter mudado, e isso se confere pelo número dela no arquivo.
pub fn iguais(a: &Anotacao, b: &Anotacao) -> bool {
    let sem = |a: &Anotacao| {
        let mut a = a.clone();
        match &mut a {
            Anotacao::Grifo { id, trecho, de_fora, .. } | Anotacao::Sublinhado { id, trecho, de_fora, .. } => {
                id.clear();
                if *de_fora {
                    trecho.clear();
                }
            }
            Anotacao::Area { id, .. } | Anotacao::Texto { id, .. } => id.clear(),
            Anotacao::Nota { id, responde_a, .. } => {
                id.clear();
                *responde_a = None;
            }
        }
        a
    };
    sem(a) == sem(b)
}
