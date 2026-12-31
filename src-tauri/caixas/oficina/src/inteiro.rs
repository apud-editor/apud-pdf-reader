//! O PDF inteiro na memória, para escrever um arquivo novo a partir dele: sem o que ninguém usa, com os objetos miúdos
//! empacotados e com a cifra que se quiser. Quem só acrescenta no fim do arquivo da pessoa é o `documento.rs`.

use crate::falha::{Falha, Motivo};
use crate::pdfium::Pdf;
use flate2::{write::ZlibEncoder, Compression};
use lopdf::encryption::encrypt_object;
use lopdf::{Dictionary, Document, EncryptionState, LoadOptions, Object, ObjectId, Stream, StringFormat, Writer};
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;

/// Quantos objetos vão em cada pacote. O pacote só se abre inteiro, e um grande demais pesa em quem lê.
const POR_PACOTE: usize = 200;

pub struct Inteiro {
    pdf: Document,
    paginas: Vec<ObjectId>,
}

impl Inteiro {
    /// `pdf`: o mesmo arquivo, aberto no PDFium com a mesma senha. Os dois motores têm de ver as mesmas páginas.
    pub fn abrir(bytes: &[u8], senha: &str, pdf: &Pdf) -> Result<Self, Falha> {
        let inteiro = Self::mesmo_assinado(bytes, senha, pdf)?;
        if inteiro.assinado() {
            return Err(Falha::nova(Motivo::Assinado, "escrever de novo desfaz a assinatura"));
        }
        Ok(inteiro)
    }

    /// O mesmo, para quem avisa a pessoa de que a cópia sai sem a assinatura.
    pub fn mesmo_assinado(bytes: &[u8], senha: &str, pdf: &Pdf) -> Result<Self, Falha> {
        let ler = |force_reconstruct| -> Result<Self, Falha> {
            let opcoes = LoadOptions { password: Some(senha.into()), force_reconstruct, ..LoadOptions::default() };
            // O erro da biblioteca não vai adiante: ele poderia citar um pedaço do documento.
            let lido = Document::load_mem_with_options(bytes, opcoes).map_err(|_| nao_da("a estrutura não se leu"))?;
            let paginas: Vec<_> = lido.page_iter().collect();
            if paginas.is_empty() || paginas.len() != pdf.paginas() {
                return Err(nao_da("os dois motores veem números de páginas diferentes"));
            }
            Ok(Self { pdf: lido, paginas })
        };
        let mut inteiro = ler(false).or_else(|_| ler(true))?;
        inteiro.arrumar();
        Ok(inteiro)
    }

    /// O arquivo como se leu, com as sobras e tudo, para se conferir.
    pub fn como_esta(pdf: Document) -> Self {
        let paginas = pdf.page_iter().collect();
        Self { pdf, paginas }
    }

    /// Um PDF feito objeto por objeto, e não lido de um arquivo. `de`: aquele de que ele é a cópia, para a cifra e a
    /// versão continuarem as mesmas.
    pub fn feito(objetos: BTreeMap<ObjectId, Object>, raiz: ObjectId, paginas: Vec<ObjectId>, de: &Self) -> Self {
        let mut pdf = Document::new();
        pdf.version.clone_from(&de.pdf.version);
        pdf.max_id = objetos.keys().map(|id| id.0).max().unwrap_or(0);
        pdf.objects = objetos;
        pdf.trailer.set("Root", raiz);
        let mut novo = Self { pdf, paginas };
        novo.cifrar_como(de);
        novo
    }

    /// O mesmo, sem outro de que ele seja a cópia (`consertar.rs`).
    pub fn solto(objetos: BTreeMap<ObjectId, Object>, raiz: ObjectId, sobre: Option<ObjectId>, paginas: Vec<ObjectId>, cifra: Option<(EncryptionState, Object)>) -> Self {
        let mut pdf = Document::new();
        pdf.version = "1.7".into();
        pdf.max_id = objetos.keys().map(|id| id.0).max().unwrap_or(0);
        pdf.objects = objetos;
        pdf.trailer.set("Root", raiz);
        if let Some(sobre) = sobre {
            pdf.trailer.set("Info", sobre);
        }
        if let Some((cifra, identidade)) = cifra {
            pdf.encryption_state = Some(cifra);
            pdf.trailer.set("ID", identidade);
        }
        let mut novo = Self { pdf, paginas };
        novo.arrumar();
        novo
    }

    /// A cópia abre com as mesmas senhas que `de`.
    pub fn cifrar_como(&mut self, de: &Self) {
        self.pdf.encryption_state.clone_from(&de.pdf.encryption_state);
        // As senhas antigas dependem da primeira parte da identidade.
        match de.campo(&de.pdf.trailer, "ID").filter(|_| de.cifra().is_some()) {
            Some(id) => self.pdf.trailer.set("ID", id.clone()),
            None => drop(self.pdf.trailer.remove(b"ID")),
        }
    }

    /// O mesmo, com a trava de um arquivo que não está mais inteiro.
    pub fn cifrar_com(&mut self, cifra: &EncryptionState, identidade: &Object) {
        self.pdf.encryption_state = Some(cifra.clone());
        self.pdf.trailer.set("ID", identidade.clone());
    }

    pub fn raiz(&self) -> ObjectId {
        self.pdf.trailer.get(b"Root").and_then(Object::as_reference).unwrap_or_default()
    }

    pub fn catalogo(&self) -> Option<&Dictionary> {
        self.campo(&self.pdf.trailer, "Root")?.as_dict().ok()
    }

    /// O título, o autor e o mais que o arquivo diz de si.
    pub fn info(&self) -> Option<&Dictionary> {
        self.campo(&self.pdf.trailer, "Info")?.as_dict().ok()
    }

    pub fn por_info(&mut self, info: Dictionary) {
        let id = self.pdf.add_object(info);
        self.pdf.trailer.set("Info", id);
    }

    /// Um objeto novo.
    pub fn por(&mut self, o: impl Into<Object>) -> ObjectId {
        self.pdf.max_id = self.pdf.objects.keys().next_back().map_or(0, |id| id.0).max(self.pdf.max_id);
        self.pdf.add_object(o)
    }

    /// O PDF 2.0 é outra norma. O que ele tem a mais, os leitores de antes não veem.
    pub fn ate_o_1_7(&mut self) {
        if self.pdf.version.as_str() > "1.7" {
            self.pdf.version = "1.7".into();
        }
    }

    /// Uma assinatura vale para os bytes do arquivo, e num arquivo novo nenhuma sobrevive.
    pub fn assinado(&self) -> bool {
        let e_assinatura = |d: &Dictionary| d.has(b"ByteRange") && d.has(b"Contents");
        self.pdf.objects.values().filter_map(|o| o.as_dict().ok()).any(|d| {
            e_assinatura(d) || d.get(b"V").and_then(Object::as_dict).is_ok_and(e_assinatura)
        })
    }

    /// Tira o que não se alcança a partir do começo do documento: versões antigas, sobras e os índices velhos.
    pub fn arrumar(&mut self) {
        for o in self.pdf.objects.values_mut() {
            if let Object::Stream(s) = o {
                // O tamanho podia estar escrito num objeto à parte, que assim deixa de fazer falta.
                s.dict.set("Length", s.content.len() as i64);
            }
        }
        let mut usados = BTreeSet::new();
        let mut a_ver: Vec<&Object> = ["Root", "Info"].iter().filter_map(|c| self.pdf.trailer.get(c.as_bytes()).ok()).collect();
        while let Some(o) = a_ver.pop() {
            match o {
                Object::Reference(id) => {
                    if usados.insert(*id) {
                        a_ver.extend(self.pdf.objects.get(id));
                    }
                }
                Object::Array(v) => a_ver.extend(v),
                Object::Dictionary(d) => a_ver.extend(d.iter().map(|(_, v)| v)),
                Object::Stream(s) => a_ver.extend(s.dict.iter().map(|(_, v)| v)),
                _ => {}
            }
        }
        self.pdf.objects.retain(|id, _| usados.contains(id));
    }

    /// Onde se apontava para uma chave de `de_para`, aponta-se para o valor dela. O que ficou sem uso some.
    pub fn trocar_referencias(&mut self, de_para: &BTreeMap<ObjectId, ObjectId>) {
        fn trocar(o: &mut Object, de_para: &BTreeMap<ObjectId, ObjectId>) {
            match o {
                Object::Reference(id) => *id = *de_para.get(id).unwrap_or(id),
                Object::Array(v) => v.iter_mut().for_each(|o| trocar(o, de_para)),
                Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| trocar(o, de_para)),
                Object::Stream(s) => s.dict.iter_mut().for_each(|(_, o)| trocar(o, de_para)),
                _ => {}
            }
        }
        self.pdf.objects.values_mut().for_each(|o| trocar(o, de_para));
        self.arrumar();
    }

    pub fn paginas(&self) -> &[ObjectId] {
        &self.paginas
    }

    /// A mesma página em dois lugares passa a ser duas, iguais.
    pub fn separar_repetidas(&mut self) {
        let mut vistas = std::collections::HashSet::new();
        for i in 0..self.paginas.len() {
            if !vistas.insert(self.paginas[i]) {
                if let Some(p) = self.pagina(i).cloned() {
                    self.paginas[i] = self.por(p);
                }
            }
        }
    }

    /// Como o arquivo estava cifrado, para a cópia continuar igual.
    pub fn cifra(&self) -> Option<&EncryptionState> {
        self.pdf.encryption_state.as_ref()
    }

    pub fn objetos(&self) -> &BTreeMap<ObjectId, Object> {
        &self.pdf.objects
    }

    pub fn objetos_mut(&mut self) -> &mut BTreeMap<ObjectId, Object> {
        &mut self.pdf.objects
    }

    /// Segue as referências até chegar a alguma coisa.
    pub fn seguir<'o>(&'o self, mut o: &'o Object) -> Option<&'o Object> {
        for _ in 0..32 {
            match o {
                Object::Reference(id) => o = self.pdf.objects.get(id)?,
                Object::Null => return None,
                _ => return Some(o),
            }
        }
        None
    }

    pub fn campo<'o>(&'o self, d: &'o Dictionary, chave: &str) -> Option<&'o Object> {
        d.get(chave.as_bytes()).ok().and_then(|o| self.seguir(o))
    }

    pub fn dicionario<'o>(&'o self, d: &'o Dictionary, chave: &str) -> Option<&'o Dictionary> {
        match self.campo(d, chave)? {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&s.dict),
            _ => None,
        }
    }

    pub fn pagina(&self, indice: usize) -> Option<&Dictionary> {
        self.pdf.objects.get(self.paginas.get(indice)?)?.as_dict().ok()
    }

    /// Um campo que a página pode herdar de quem está acima dela.
    pub fn herdado<'o>(&'o self, pagina: &'o Dictionary, chave: &str) -> Option<&'o Object> {
        let mut d = pagina;
        for _ in 0..64 {
            if let Some(o) = self.campo(d, chave) {
                return Some(o);
            }
            d = self.dicionario(d, "Parent")?;
        }
        None
    }

    /// O arquivo novo. `trocas`: os objetos que saem diferentes. `cifra`: `None` escreve sem senha.
    pub fn escrever(&self, trocas: &BTreeMap<ObjectId, Object>, cifra: Option<&EncryptionState>) -> Result<Vec<u8>, Falha> {
        let erro = |_| Falha::nova(Motivo::Outro, "não coube na memória");
        let mais_nova = cifra.is_some_and(|c| c.version() >= 5);
        let versao = self.pdf.version.as_str().max(if mais_nova { "1.7" } else { "1.5" });
        // Reservar de uma vez: crescendo aos poucos, um PDF grande ocuparia o dobro.
        let peso = |(id, o): (&ObjectId, &Object)| trocas.get(id).unwrap_or(o).as_stream().map_or(64, |s| s.content.len() + 512);
        let mut saida = Vec::with_capacity(self.pdf.objects.iter().map(peso).sum());
        saida.extend_from_slice(format!("%PDF-{versao}\n%\u{e2}\u{e3}\u{cf}\u{d3}\n").as_bytes());
        let mut lugares: BTreeMap<u32, Lugar> = BTreeMap::new();
        let mut miudos: Vec<(u32, &Object)> = Vec::new();
        let raiz = self.pdf.trailer.get(b"Root").and_then(Object::as_reference).map_err(|_| nao_da("sem começo"))?;
        let mut raiz_nova = None;

        for (&id, velho) in &self.pdf.objects {
            let objeto = trocas.get(&id).unwrap_or(velho);
            match objeto {
                Object::Stream(s) => {
                    lugares.insert(id.0, Lugar::Solto { posicao: saida.len(), geracao: id.1 });
                    escrever_fluxo(&mut saida, id, s, cifra)?;
                }
                // Num arquivo cifrado há leitores que procuram o começo do documento antes de abrir os pacotes.
                _ if id == raiz && cifra.is_some() => {
                    let mut o = objeto.clone();
                    if let (true, Object::Dictionary(d)) = (mais_nova, &mut o) {
                        diz_que_e_aes_256(d);
                    }
                    raiz_nova = Some(o);
                }
                _ if id.1 == 0 => miudos.push((id.0, objeto)),
                _ => {
                    lugares.insert(id.0, Lugar::Solto { posicao: saida.len(), geracao: id.1 });
                    escrever_solto(&mut saida, id, objeto.clone(), cifra)?;
                }
            }
        }
        if let Some(o) = raiz_nova {
            lugares.insert(raiz.0, Lugar::Solto { posicao: saida.len(), geracao: raiz.1 });
            escrever_solto(&mut saida, raiz, o, cifra)?;
        }

        let mut ultimo = self.pdf.objects.keys().map(|id| id.0).max().unwrap_or(0);
        // Um número perto do limite só aparece em arquivo forjado.
        if ultimo > 0x7fff_ff00 {
            return Err(nao_da("os números dos objetos estão fora do comum"));
        }
        for grupo in miudos.chunks(POR_PACOTE) {
            ultimo += 1;
            let (mut indice, mut corpo) = (String::new(), Vec::new());
            for (ordem, (numero, objeto)) in grupo.iter().enumerate() {
                indice.push_str(&format!("{numero} {} ", corpo.len()));
                Writer::write_object(&mut corpo, objeto).map_err(erro)?;
                corpo.push(b'\n');
                lugares.insert(*numero, Lugar::Dentro { de: ultimo, ordem: ordem as u16 });
            }
            let mut d = Dictionary::new();
            d.set("Type", Object::Name(b"ObjStm".to_vec()));
            d.set("N", grupo.len() as i64);
            d.set("First", indice.len() as i64);
            d.set("Filter", Object::Name(b"FlateDecode".to_vec()));
            let conteudo = apertar(&[indice.as_bytes(), &corpo].concat());
            lugares.insert(ultimo, Lugar::Solto { posicao: saida.len(), geracao: 0 });
            escrever_fluxo(&mut saida, (ultimo, 0), &Stream::new(d, conteudo), cifra)?;
        }

        let mut fim = Dictionary::new();
        for chave in ["Root", "Info"] {
            if let Ok(o) = self.pdf.trailer.get(chave.as_bytes()) {
                fim.set(chave, o.clone());
            }
        }
        fim.set("ID", self.identidade()?);
        if let Some(cifra) = cifra {
            ultimo += 1;
            lugares.insert(ultimo, Lugar::Solto { posicao: saida.len(), geracao: 0 });
            let trava = cifra.encode().map_err(|_| Falha::nova(Motivo::Outro, "a cifra não se escreveu"))?;
            escrever_solto(&mut saida, (ultimo, 0), Object::Dictionary(trava), None)?;
            fim.set("Encrypt", (ultimo, 0));
        }
        escrever_indice(&mut saida, ultimo + 1, fim, lugares).map_err(erro)?;
        Ok(saida)
    }

    /// A primeira parte é do documento e nunca muda (as senhas antigas dependem dela); a segunda é desta cópia.
    fn identidade(&self) -> Result<Object, Falha> {
        let nova = Object::String(ao_acaso::<16>()?.to_vec(), StringFormat::Hexadecimal);
        let velha = self.campo(&self.pdf.trailer, "ID").and_then(|o| o.as_array().ok()).and_then(|v| v.first());
        // De uma vazia, só depende o arquivo que tem senha.
        let primeira = velha.filter(|o| matches!(o, Object::String(t, _) if !t.is_empty() || self.cifra().is_some())).unwrap_or(&nova).clone();
        Ok(Object::Array(vec![primeira, nova]))
    }
}

fn nao_da(detalhe: &str) -> Falha {
    Falha::nova(Motivo::Estrutura, detalhe)
}

pub fn ao_acaso<const N: usize>() -> Result<[u8; N], Falha> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| Falha::nova(Motivo::Outro, "o sistema não deu números ao acaso"))?;
    Ok(bytes)
}

pub fn apertar(bytes: &[u8]) -> Vec<u8> {
    let mut z = ZlibEncoder::new(Vec::with_capacity(bytes.len() / 2), Compression::best());
    z.write_all(bytes).and_then(|()| z.finish()).expect("na memória não falha")
}

/// A cifra de 256 bits veio depois do PDF 1.7, e é assim que se avisa, dentro de um 1.7, que ela está aí.
fn diz_que_e_aes_256(raiz: &mut Dictionary) {
    let mut adobe = Dictionary::new();
    adobe.set("BaseVersion", Object::Name(b"1.7".to_vec()));
    adobe.set("ExtensionLevel", 8);
    let mut extras = raiz.get(b"Extensions").and_then(Object::as_dict).cloned().unwrap_or_default();
    extras.set("ADBE", adobe);
    raiz.set("Extensions", extras);
}

enum Lugar {
    Solto { posicao: usize, geracao: u16 },
    Dentro { de: u32, ordem: u16 },
}

fn cifrar(objeto: &mut Object, id: ObjectId, cifra: Option<&EncryptionState>) -> Result<(), Falha> {
    match cifra {
        Some(c) => encrypt_object(c, id, objeto).map_err(|_| Falha::nova(Motivo::Outro, "um objeto não se cifrou")),
        None => Ok(()),
    }
}

fn escrever_solto(saida: &mut Vec<u8>, id: ObjectId, mut objeto: Object, cifra: Option<&EncryptionState>) -> Result<(), Falha> {
    cifrar(&mut objeto, id, cifra)?;
    let _ = writeln!(saida, "{} {} obj", id.0, id.1);
    Writer::write_object(saida, &objeto).map_err(|_| Falha::nova(Motivo::Outro, "um objeto não se escreveu"))?;
    saida.extend_from_slice(b"\nendobj\n");
    Ok(())
}

fn escrever_fluxo(saida: &mut Vec<u8>, id: ObjectId, fluxo: &Stream, cifra: Option<&EncryptionState>) -> Result<(), Falha> {
    if cifra.is_some() {
        return escrever_solto(saida, id, Object::Stream(fluxo.clone()), cifra);
    }
    // Sem cifra não é preciso copiar o conteúdo, que pode ser uma foto de muitos megabytes.
    let _ = writeln!(saida, "{} {} obj", id.0, id.1);
    let mut d = fluxo.dict.clone();
    d.set("Length", fluxo.content.len() as i64);
    Writer::write_object(saida, &Object::Dictionary(d)).map_err(|_| Falha::nova(Motivo::Outro, "um objeto não se escreveu"))?;
    saida.extend_from_slice(b"\nstream\n");
    saida.extend_from_slice(&fluxo.content);
    saida.extend_from_slice(b"\nendstream\nendobj\n");
    Ok(())
}

/// O índice, que nos PDFs desde 2003 é ele mesmo um objeto. Ele nunca se cifra.
fn escrever_indice(saida: &mut Vec<u8>, numero: u32, mut fim: Dictionary, mut lugares: BTreeMap<u32, Lugar>) -> std::io::Result<()> {
    let posicao = saida.len();
    lugares.insert(numero, Lugar::Solto { posicao, geracao: 0 });
    let mut trechos: Vec<(u32, i64)> = vec![(0, 1)];
    // A primeira linha é sempre a do número 0, que não se usa.
    let mut linhas = vec![0, 0, 0, 0, 0, 0xff, 0xff];
    for (&n, lugar) in &lugares {
        match trechos.last_mut() {
            Some((primeiro, quantos)) if i64::from(*primeiro) + *quantos == i64::from(n) => *quantos += 1,
            _ => trechos.push((n, 1)),
        }
        let (tipo, a, b) = match *lugar {
            Lugar::Solto { posicao, geracao } => (1, posicao as u32, geracao),
            Lugar::Dentro { de, ordem } => (2, de, ordem),
        };
        linhas.push(tipo);
        linhas.extend(a.to_be_bytes());
        linhas.extend(b.to_be_bytes());
    }
    // Cada linha vira a diferença para a de cima: quase tudo se repete, e aperta muito melhor.
    let mut diferencas = Vec::with_capacity(linhas.len() + linhas.len() / 7);
    let mut de_cima = [0u8; 7];
    for linha in linhas.chunks_exact(7) {
        diferencas.push(2);
        diferencas.extend(linha.iter().zip(de_cima).map(|(a, b)| a.wrapping_sub(b)));
        de_cima.copy_from_slice(linha);
    }
    let mut parametros = Dictionary::new();
    parametros.set("Predictor", 12);
    parametros.set("Columns", 7);
    fim.set("Type", Object::Name(b"XRef".to_vec()));
    fim.set("Size", i64::from(numero) + 1);
    fim.set("W", Object::Array(vec![1.into(), 4.into(), 2.into()]));
    fim.set("Index", Object::Array(trechos.iter().flat_map(|&(p, q)| [Object::Integer(p.into()), Object::Integer(q)]).collect()));
    fim.set("Filter", Object::Name(b"FlateDecode".to_vec()));
    fim.set("DecodeParms", parametros);
    let conteudo = apertar(&diferencas);
    fim.set("Length", conteudo.len() as i64);
    writeln!(saida, "{numero} 0 obj")?;
    Writer::write_object(saida, &Object::Dictionary(fim))?;
    saida.extend_from_slice(b"\nstream\n");
    saida.extend_from_slice(&conteudo);
    write!(saida, "\nendstream\nendobj\nstartxref\n{posicao}\n%%EOF\n")
}
