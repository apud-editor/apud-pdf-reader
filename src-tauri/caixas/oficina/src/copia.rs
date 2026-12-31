//! "Salvar uma cópia…": um PDF novo, com todas as anotações, com algumas ou com nenhuma.
//!
//! Levar todas, num PDF que aceita mudanças, é o arquivo como ele é e, no fim, o que faltava gravar. Nos outros casos o
//! PDF se escreve inteiro de novo: só acrescentar deixaria as anotações que saíram escondidas dentro da cópia, e uma
//! assinatura ou uma proibição continuariam valendo.

use crate::anotar::{self, iguais, Mudanca};
use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::ler::{self, Achada};
use crate::pdf_a::marca;
use crate::pdfium::{Motor, Pdf};
use crate::pedidos::estrutura;
use crate::recusa::{assinaturas, recusa, recusa_a, recusa_ao_preencher};
use lopdf::encryption::crypt_filters::{Aes256CryptFilter, CryptFilter};
use lopdf::encryption::{EncryptionState, EncryptionVersion, Permissions};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

/// Na interface: "todas", "nenhuma" ou a lista dos ids.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Levar {
    Todas,
    /// Sai tudo o que a lista da tela mostra, e também o que outro programa pendurou nisso.
    Nenhuma,
    #[serde(untagged)]
    Estas(Vec<String>),
}

pub struct Copia {
    pub pdf: Vec<u8>,
    pub paginas: u32,
    /// Os ids das que não couberam: a página delas, ou o campo, não existe neste PDF.
    pub ficaram: Vec<String>,
}

/// O que quem fez o PDF proibiu continua proibido na cópia, menos anotar.
const ANOTAR: Permissions = Permissions::ANNOTABLE;

pub fn copiar(motor: &Motor, bytes: &[u8], senha: &str, levar: &Levar, faltam: &[Mudanca]) -> Result<Copia, Falha> {
    let original = motor.abrir(bytes, Some(senha))?;
    let paginas = original.paginas() as u32;
    let doc = estrutura(bytes, senha, &original);
    if *levar == Levar::Todas {
        if faltam.is_empty() {
            return Ok(Copia { pdf: bytes.to_vec(), paginas, ficaram: Vec::new() });
        }
        if let Some(doc) = doc.as_ref().ok().filter(|doc| recusa_a(doc, &original, faltam).is_none()) {
            let (pdf, ficaram) = por(motor, &original, doc, senha, faltam)?;
            return Ok(Copia { pdf, paginas, ficaram });
        }
    }

    // Uma base em que se pode escrever. Aberta, quando o PDF não deixa anotar ou não se entende por dentro.
    let abrir = !original.deixa_anotar() || doc.is_err();
    drop(doc);
    let (base, chave) = if abrir { (original.refazer_sem_cifra()?, "") } else { (bytes.to_vec(), senha) };
    let vao: Vec<Mudanca> = faltam.iter().filter(|m| vai(m, levar)).cloned().collect();
    let (base, ficaram) = {
        let pdf = motor.abrir(&base, Some(chave))?;
        por(motor, &pdf, &estrutura(&base, chave, &pdf)?, chave, &vao)?
    };
    let (limpa, esperadas, saiu) = {
        let pdf = motor.abrir(&base, Some(chave))?;
        let doc = estrutura(&base, chave, &pdf)?;
        let mut obra = Obra::nova(&doc)?;
        obra.tirar_as_anotacoes(levar);
        obra.tirar_as_assinaturas();
        let saiu: Vec<ObjectId> = obra.mudados.iter().filter(|(_, o)| matches!(o, Object::Null)).map(|(id, _)| *id).collect();
        let fim = doc.final_novo(&obra.mudados)?;
        ([&base[..], &fim].concat(), obra.ficam, saiu)
    };
    drop(base);
    let refeita = motor.abrir(&limpa, Some(chave))?.refazer()?;
    drop(limpa);
    let pdf = if abrir && original.cifrado() { cifrar(motor, &original, &marca::sem(refeita), senha)? } else { marca::certa(refeita, false) };
    conferir(motor, &original, &pdf, senha, &esperadas, &saiu)?;
    Ok(Copia { pdf, paginas, ficaram })
}

/// Uma que não vai para a cópia nem chega a ser escrita nela.
fn vai(m: &Mudanca, levar: &Levar) -> bool {
    match (m, levar) {
        // O que se preencheu é do formulário, e não uma anotação: vai sempre.
        (Mudanca::Apagar { .. } | Mudanca::Preencher { .. }, _) | (_, Levar::Todas) => true,
        (_, Levar::Nenhuma) => false,
        // A resposta vai com o comentário, ou fica com ele.
        (Mudanca::Por { anotacao }, Levar::Estas(ids)) => ids.iter().any(|id| id == anotacao.responde_a().unwrap_or(anotacao.comum().id)),
    }
}

/// Põe na base o que faltava gravar, e diz quais não couberam.
fn por(motor: &Motor, pdf: &Pdf, doc: &Documento, senha: &str, mudancas: &[Mudanca]) -> Result<(Vec<u8>, Vec<String>), Falha> {
    let tentar = |estas: &[Mudanca]| anotar::anotar(motor, pdf, doc, senha, estas).map(|fim| [pdf.bytes, &fim].concat());
    match tentar(mudancas) {
        // Uma com defeito não pode levar as outras junto.
        Err(f) if f.motivo == Motivo::PedidoErrado => {
            let (cabem, nao): (Vec<_>, Vec<_>) = mudancas.iter().cloned().partition(|m| tentar(std::slice::from_ref(m)).is_ok());
            Ok((tentar(&cabem)?, nao.iter().map(|m| m.de_quem().to_string()).collect()))
        }
        pronto => Ok((pronto?, Vec::new())),
    }
}

/// O que muda na base antes de ela se escrever de novo.
struct Obra<'d, 'b> {
    doc: &'d Documento<'b>,
    /// `Null` no que sai: se outro lugar do PDF ainda apontar para lá, não acha nada.
    mudados: BTreeMap<ObjectId, Object>,
    ficam: Vec<Achada>,
    proximo: u32,
}

/// As marcas de quem lê, como em `pdfium::MARCAS`.
const MARCAS: [&[u8]; 18] = [
    b"Text", b"FreeText", b"Line", b"Square", b"Circle", b"Polygon", b"PolyLine", b"Highlight", b"Underline", b"Squiggly",
    b"StrikeOut", b"Stamp", b"Caret", b"Ink", b"Popup", b"FileAttachment", b"Sound", b"Redact",
];
const ESCONDIDA: i64 = 2 + 32; // Hidden e NoView

impl<'d, 'b> Obra<'d, 'b> {
    fn nova(doc: &'d Documento<'b>) -> Result<Self, Falha> {
        Ok(Self { doc, mudados: BTreeMap::new(), ficam: ler::ler(doc), proximo: doc.proximo_numero()? })
    }

    fn numero_novo(&mut self) -> ObjectId {
        self.proximo += 1;
        (self.proximo - 1, 0)
    }

    fn pagina(&self, indice: usize) -> Option<Dictionary> {
        match self.mudados.get(&self.doc.paginas()[indice]) {
            Some(Object::Dictionary(d)) => Some(d.clone()),
            _ => self.doc.pagina(indice).cloned(),
        }
    }

    fn anotacoes(&self, pagina: &Dictionary) -> Vec<Object> {
        match self.doc.campo(pagina, "Annots") {
            Some(Object::Array(v)) => v.clone(),
            _ => Vec::new(),
        }
    }

    fn tirar_as_anotacoes(&mut self, levar: &Levar) {
        if *levar == Levar::Todas {
            return;
        }
        let doc = self.doc;
        let todas = std::mem::take(&mut self.ficam);
        let escolhida = |a: &Achada| matches!(levar, Levar::Estas(ids) if ids.iter().any(|id| a.atende_por(id)));
        let escolhidas: HashSet<String> = todas.iter().filter(|a| escolhida(a)).map(|a| a.anotacao.comum().id.to_string()).collect();
        // A resposta vai com o comentário, ou fica com ele.
        let fica = |a: &Achada| escolhidas.contains(a.anotacao.responde_a().unwrap_or(a.anotacao.comum().id));
        let (ficam, saem): (Vec<_>, Vec<_>) = todas.into_iter().partition(fica);
        self.ficam = ficam;
        let lugares: HashSet<(usize, usize)> = saem.iter().map(|a| (a.indice, a.posicao)).collect();
        let mut numeros: BTreeSet<ObjectId> = saem.iter().filter_map(|a| a.objeto).collect();

        let marca = |d: &Dictionary| matches!(doc.campo(d, "Subtype"), Some(Object::Name(n)) if MARCAS.contains(&&n[..]));
        // A janelinha e as respostas escondidas ("Aceita") penduradas numa que sai. Uma resposta pode ter resposta.
        loop {
            let antes = numeros.len();
            for (id, d) in doc.objetos().filter_map(|(id, o)| Some((*id, o.as_dict().ok()?))).filter(|(_, d)| marca(d)) {
                let de = |chave: &[u8]| d.get(chave).and_then(Object::as_reference).is_ok_and(|r| numeros.contains(&r));
                let listada = self.ficam.iter().any(|a| a.objeto == Some(id));
                if *levar == Levar::Nenhuma || !listada && (de(b"Parent") || de(b"IRT")) {
                    numeros.insert(id);
                }
            }
            if numeros.len() == antes {
                break;
            }
        }

        self.nas_listas(|(indice, posicao), item| match item {
            Object::Reference(n) => !numeros.contains(n),
            outro => !lugares.contains(&(indice, posicao)) && !(*levar == Levar::Nenhuma && doc.dicionario(outro).is_some_and(marca)),
        });
        self.mudados.extend(numeros.into_iter().map(|n| (n, Object::Null)));
    }

    /// Deixa em cada página só as anotações que `fica` aprova.
    fn nas_listas(&mut self, fica: impl Fn((usize, usize), &Object) -> bool) {
        for indice in 0..self.doc.paginas().len() {
            let Some(mut pagina) = self.pagina(indice) else { continue };
            let lista = self.anotacoes(&pagina);
            let nova: Vec<Object> = lista.iter().enumerate().filter(|(i, o)| fica((indice, *i), o)).map(|(_, o)| o.clone()).collect();
            if nova.len() == lista.len() {
                continue;
            }
            if nova.is_empty() {
                pagina.remove(b"Annots");
            } else {
                pagina.set("Annots", nova);
            }
            self.mudados.insert(self.doc.paginas()[indice], Object::Dictionary(pagina));
        }
    }

    /// Uma assinatura diz que o arquivo não mudou desde que foi assinado, e a cópia é outro arquivo. O desenho dela
    /// (o carimbo com o nome) fica, como fica no papel.
    fn tirar_as_assinaturas(&mut self) {
        let doc = self.doc;
        let campos: HashSet<ObjectId> = assinaturas(doc).map(|(id, _)| id).collect();
        let catalogo = doc.raiz().zip(doc.catalogo());
        if let Some((id, mut c)) = catalogo.map(|(id, c)| (id, c.clone())).filter(|(_, c)| c.has(b"Perms") || c.has(b"DSS")) {
            c.remove(b"Perms");
            c.remove(b"DSS");
            self.mudados.insert(id, Object::Dictionary(c));
        }
        if campos.is_empty() {
            return;
        }
        let filho = |d: &Dictionary| d.get(b"Parent").and_then(Object::as_reference).is_ok_and(|p| campos.contains(&p));
        let saem: HashSet<ObjectId> =
            doc.objetos().filter(|(id, o)| campos.contains(id) || o.as_dict().is_ok_and(filho)).map(|(id, _)| *id).collect();
        for indice in 0..doc.paginas().len() {
            let Some(pagina) = self.pagina(indice) else { continue };
            for item in self.anotacoes(&pagina) {
                if item.as_reference().is_ok_and(|r| saem.contains(&r)) {
                    self.carimbar(indice, &item);
                }
            }
        }
        self.nas_listas(|_, item| !item.as_reference().is_ok_and(|r| saem.contains(&r)));
        // Quem as listava: o formulário, ou o campo que as reunia.
        for (id, objeto) in doc.objetos().filter(|(id, _)| !saem.contains(id)) {
            let mut objeto = self.mudados.get(id).unwrap_or(objeto).clone();
            if sem_eles(&mut objeto, &saem) {
                self.mudados.insert(*id, objeto);
            }
        }
        self.mudados.extend(saem.into_iter().map(|n| (n, Object::Null)));
    }

    /// Passa o desenho de um campo para a página, no mesmo lugar.
    fn carimbar(&mut self, indice: usize, campo: &Object) {
        let doc = self.doc;
        let Some((desenho, matriz)) = doc.dicionario(campo).and_then(|d| desenho_do_campo(doc, d)) else { return };
        let Some(mut pagina) = self.pagina(indice) else { return };
        let nome = format!("Carimbo{}", desenho.0);
        let mut recursos = doc.herdado(&pagina, "Resources").and_then(|r| doc.dicionario(r)).cloned().unwrap_or_default();
        let mut formas = doc.campo(&recursos, "XObject").and_then(|x| doc.dicionario(x)).cloned().unwrap_or_default();
        formas.set(nome.as_bytes(), desenho);
        recursos.set("XObject", formas);
        pagina.set("Resources", recursos);
        // O que a página já desenhava fica entre "q" e "Q", para não entortar o que vem depois.
        let mut conteudo = vec![self.trecho("q\n".into())];
        match pagina.get(b"Contents").map(|c| (c.clone(), doc.seguir(c))) {
            Ok((_, Some(Object::Array(v)))) => conteudo.extend(v.iter().cloned()),
            Ok((c, Some(Object::Stream(_)))) => conteudo.push(c),
            _ => {}
        }
        let [a, b, c, d, e, f] = matriz;
        conteudo.push(self.trecho(format!("\nQ\nq {a} {b} {c} {d} {e} {f} cm /{nome} Do Q\n")));
        pagina.set("Contents", conteudo);
        self.mudados.insert(doc.paginas()[indice], Object::Dictionary(pagina));
    }

    fn trecho(&mut self, texto: String) -> Object {
        let numero = self.numero_novo();
        self.mudados.insert(numero, Object::Stream(Stream::new(dictionary! {}, texto.into_bytes())));
        Object::Reference(numero)
    }
}

/// Tira de qualquer lista (e das listas dentro dela) as referências a estes objetos. Devolve se mudou algo.
fn sem_eles(o: &mut Object, saem: &HashSet<ObjectId>) -> bool {
    match o {
        Object::Array(v) => {
            let antes = v.len();
            v.retain(|x| !x.as_reference().is_ok_and(|r| saem.contains(&r)));
            v.len() != antes
        }
        Object::Dictionary(d) => {
            let mut mudou = false;
            // O formulário pode estar escrito dentro do próprio catálogo.
            for chave in [&b"Fields"[..], b"Kids", b"AcroForm"] {
                if let Ok(lista) = d.get_mut(chave) {
                    mudou |= sem_eles(lista, saem);
                }
            }
            // Diz que há assinatura e que o arquivo só pode crescer.
            mudou | d.remove(b"SigFlags").is_some()
        }
        _ => false,
    }
}

/// O desenho de um campo e como pô-lo na página (ISO 32000, 12.5.5).
fn desenho_do_campo(doc: &Documento, d: &Dictionary) -> Option<(ObjectId, [f64; 6])> {
    if doc.campo(d, "F").and_then(|f| f.as_i64().ok()).unwrap_or(0) & ESCONDIDA != 0 {
        return None;
    }
    let desenho = doc.campo(d, "AP").and_then(|ap| doc.dicionario(ap)?.get(b"N").ok()?.as_reference().ok())?;
    let Object::Stream(s) = doc.objeto(desenho)? else { return None };
    let numeros = |d: &Dictionary, chave: &str| -> Vec<f64> {
        let Some(Object::Array(v)) = doc.campo(d, chave) else { return Vec::new() };
        v.iter().filter_map(|n| doc.seguir(n)?.as_float_f64().ok()).filter(|n| n.is_finite()).collect()
    };
    let caixa: [f64; 4] = numeros(&s.dict, "BBox").try_into().ok()?;
    let lugar = ler::um_quadro(doc, doc.campo(d, "Rect"))?;
    let m: [f64; 6] = numeros(&s.dict, "Matrix").try_into().unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
    let cantos = [(0, 1), (2, 1), (0, 3), (2, 3)].map(|(x, y)| (caixa[x], caixa[y]));
    let cantos = cantos.map(|(x, y)| (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
    let ponta = |de: fn(&(f64, f64)) -> f64, f: fn(f64, f64) -> f64| cantos.iter().map(de).reduce(f).unwrap_or(0.0);
    let (x1, x2) = (ponta(|c| c.0, f64::min), ponta(|c| c.0, f64::max));
    let (y1, y2) = (ponta(|c| c.1, f64::min), ponta(|c| c.1, f64::max));
    if x2 - x1 <= 0.0 || y2 - y1 <= 0.0 {
        return None;
    }
    let (a, d) = ((lugar.x2 - lugar.x1) / (x2 - x1), (lugar.y2 - lugar.y1) / (y2 - y1));
    Some((desenho, [a, 0.0, 0.0, d, lugar.x1 - a * x1, lugar.y1 - d * y1]))
}

/// Fecha de novo o que se abriu para mexer: a mesma senha para abrir, e as mesmas proibições, menos a de anotar.
fn cifrar(motor: &Motor, original: &Pdf, pdf: &[u8], senha: &str) -> Result<Vec<u8>, Falha> {
    let erro = |e: String| Falha::nova(Motivo::Estrutura, format!("ao fechar a cópia: {e}"));
    let pede_senha = motor.abrir(original.bytes, None).is_err_and(|f| f.motivo == Motivo::PedeSenha);
    // A chave, e a senha do dono: a de quem fez o PDF não se sabe, e a pessoa não a tem.
    let mut sorte = [0u8; 64];
    getrandom::fill(&mut sorte).map_err(|e| erro(e.to_string()))?;
    let (chave, dono) = sorte.split_at(32);
    let dono: String = dono.iter().map(|b| format!("{b:02x}")).collect();
    let filtro: Arc<dyn CryptFilter> = Arc::new(Aes256CryptFilter);
    let como = EncryptionVersion::V5 {
        encrypt_metadata: true,
        crypt_filters: BTreeMap::from([(b"StdCF".to_vec(), filtro)]),
        file_encryption_key: chave,
        stream_filter: b"StdCF".to_vec(),
        string_filter: b"StdCF".to_vec(),
        owner_password: &dono,
        user_password: if pede_senha { senha } else { "" },
        permissions: Permissions::from_bits_truncate(original.permissoes() as u64) | ANOTAR,
    };
    let estado = EncryptionState::try_from(como).map_err(|e| erro(e.to_string()))?;
    let mut doc = Document::load_mem(pdf).map_err(|e| erro(e.to_string()))?;
    doc.encrypt(&estado).map_err(|e| erro(e.to_string()))?;
    let mut saida = Vec::with_capacity(pdf.len());
    doc.save_to(&mut saida).map_err(|e| erro(e.to_string()))?;
    Ok(saida)
}

/// Lê a cópia do começo, com os dois motores, antes de ela sair daqui.
fn conferir(motor: &Motor, original: &Pdf, copia: &[u8], senha: &str, esperadas: &[Achada], saiu: &[ObjectId]) -> Result<(), Falha> {
    let errado = |o_que: String| Err(Falha::nova(Motivo::Estrutura, format!("ao conferir a cópia: {o_que}")));
    let pdf = motor.abrir(copia, Some(senha))?;
    if pdf.paginas() != original.paginas() {
        return errado("o número de páginas mudou".into());
    }
    if motor.abrir(copia, None).is_ok() != motor.abrir(original.bytes, None).is_ok() {
        return errado("a senha mudou".into());
    }
    for i in 0..pdf.paginas() {
        if pdf.tamanho(i) != original.tamanho(i) || pdf.pagina(i).is_some() != original.pagina(i).is_some() {
            return errado(format!("a página {} mudou", i + 1));
        }
    }
    let doc = estrutura(copia, senha, &pdf)?;
    if let Some(motivo) = recusa(&doc, &pdf).or_else(|| recusa_ao_preencher(&doc, &pdf)) {
        return errado(format!("a cópia também não aceita mudanças ({motivo:?})"));
    }
    if saiu.iter().any(|id| !matches!(doc.objeto(*id), None | Some(Object::Null))) {
        return errado("sobrou algo que devia ter saído".into());
    }
    let lidas = ler::ler(&doc);
    let por_id = |v: &'_ [Achada]| v.iter().enumerate().map(|(i, a)| (a.anotacao.comum().id.to_string(), i)).collect::<HashMap<_, _>>();
    let (nas_esperadas, nas_lidas) = (por_id(esperadas), por_id(&lidas));
    let mesma_conversa = |a: &Achada, l: &Achada| {
        let a_quem = a.anotacao.responde_a().and_then(|q| nas_esperadas.get(q)).map(|i| &esperadas[*i].anotacao);
        let lida = l.anotacao.responde_a().and_then(|q| nas_lidas.get(q)).map(|i| &lidas[*i].anotacao);
        a_quem.is_some() == lida.is_some() && a_quem.zip(lida).is_none_or(|(a, l)| iguais(a, l))
    };
    let achou = |a: &Achada| lidas.iter().any(|l| l.indice == a.indice && iguais(&l.anotacao, &a.anotacao) && mesma_conversa(a, l));
    if lidas.len() != esperadas.len() || !esperadas.iter().all(achou) {
        return errado("as anotações não são as que se pediram".into());
    }
    Ok(())
}
