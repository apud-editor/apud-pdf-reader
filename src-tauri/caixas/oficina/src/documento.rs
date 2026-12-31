//! A estrutura do PDF: as páginas, os objetos e o jeito de acrescentar no fim sem tocar no que já existe.
//!
//! O PDF foi feito para isto: um arquivo pode ganhar, no fim, versões novas dos objetos que mudaram e um índice novo
//! que aponta para o anterior. O PDFium também sabe acrescentar, mas repete tudo o que leu: numa página escaneada, a
//! imagem inteira a cada nota. Aqui só entra o que mudou, e o PDFium confere o resultado (`anotar.rs`).

use crate::falha::{Falha, Motivo};
use crate::letra;
use crate::pedidos::MAIOR_PDF;
use lopdf::encryption::encrypt_object;
use lopdf::xref::XrefEntry;
use lopdf::{Dictionary, Document, LoadOptions, Object, ObjectId, StringFormat, Writer};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::Write;

pub struct Documento<'a> {
    bytes: &'a [u8],
    /// Alguns arquivos têm lixo antes do "%PDF-", e as posições contam a partir dele.
    comeco: usize,
    pdf: Document,
    paginas: Vec<ObjectId>,
}

impl<'a> Documento<'a> {
    /// `refazer_indice`: ignora o índice do arquivo e procura os objetos um a um, para arquivos estragados.
    pub fn abrir(bytes: &'a [u8], senha: &str, refazer_indice: bool) -> Result<Self, Falha> {
        // O índice novo guarda a posição de cada objeto em 32 bits; este limite fica bem abaixo.
        if bytes.len() > MAIOR_PDF {
            return Err(Falha::nova(Motivo::GrandeDemais, "o arquivo passa de 1 GB"));
        }
        let comeco = bytes.windows(5).take(1024).position(|j| j == b"%PDF-").unwrap_or(0);
        let (pdf, paginas) = carregar(bytes, senha, refazer_indice, Some(so_o_esqueleto))?;
        Ok(Self { bytes, comeco, pdf, paginas })
    }

    /// Com o desenho das páginas também, para copiá-las para outro PDF (`montar.rs`). Não depende mais dos `bytes`.
    pub fn inteiro(bytes: &[u8], senha: &str, refazer_indice: bool) -> Result<Documento<'static>, Falha> {
        let (pdf, paginas) = carregar(bytes, senha, refazer_indice, None)?;
        Ok(Documento { bytes: &[], comeco: 0, pdf, paginas })
    }

    /// Os objetos que o índice do arquivo anuncia e que não se conseguiu ler.
    pub fn perdidos(&self) -> Vec<ObjectId> {
        let entradas = self.pdf.reference_table.entries.iter();
        let anunciados = entradas.filter_map(|(&n, e)| match *e {
            XrefEntry::Normal { generation, .. } => Some((n, generation)),
            XrefEntry::Compressed { .. } => Some((n, 0)),
            XrefEntry::Free | XrefEntry::UnusableFree => None,
        });
        anunciados.filter(|id| id.0 > 0 && !self.pdf.objects.contains_key(id)).collect()
    }

    /// Põe no lugar os objetos que faltavam e que outra leitura do mesmo arquivo achou.
    pub fn completar(&mut self, outra: Documento, quais: &[ObjectId]) {
        let mut objetos = outra.pdf.objects;
        for id in quais {
            if let Some(o) = objetos.remove(id) {
                self.pdf.objects.insert(*id, o);
            }
        }
    }

    /// Em que ponto do arquivo está escrito. Se está guardado num pacote, o ponto do pacote e a ordem dentro dele.
    pub fn lugar(&self, id: ObjectId) -> Option<(usize, Option<u16>)> {
        let solto = |n: u32| match *self.pdf.reference_table.entries.get(&n)? {
            XrefEntry::Normal { offset, .. } => Some(self.comeco + offset as usize),
            _ => None,
        };
        match *self.pdf.reference_table.entries.get(&id.0)? {
            XrefEntry::Compressed { container, index } => Some((solto(container)?, Some(index))),
            _ => Some((solto(id.0)?, None)),
        }
    }

    pub fn onde(&self, id: ObjectId) -> Option<usize> {
        self.lugar(id).map(|(onde, _)| onde)
    }

    /// O número do que diz como o arquivo está cifrado.
    pub fn cifra(&self) -> Option<ObjectId> {
        self.pdf.encryption_state.as_ref()?.encrypt_object_id()
    }

    pub fn versao(&self) -> &str {
        &self.pdf.version
    }

    pub fn fim(&self) -> &Dictionary {
        &self.pdf.trailer
    }

    pub fn paginas(&self) -> &[ObjectId] {
        &self.paginas
    }

    pub fn objeto(&self, id: ObjectId) -> Option<&Object> {
        self.pdf.objects.get(&id)
    }

    pub fn objetos(&self) -> impl Iterator<Item = (&ObjectId, &Object)> {
        self.pdf.objects.iter()
    }

    /// Segue as referências até chegar a alguma coisa.
    pub fn seguir<'o>(&'o self, mut o: &'o Object) -> Option<&'o Object> {
        for _ in 0..32 {
            match o {
                Object::Reference(id) => o = self.objeto(*id)?,
                Object::Null => return None,
                _ => return Some(o),
            }
        }
        None
    }

    pub fn campo<'o>(&'o self, d: &'o Dictionary, chave: &str) -> Option<&'o Object> {
        d.get(chave.as_bytes()).ok().and_then(|o| self.seguir(o))
    }

    pub fn dicionario<'o>(&'o self, o: &'o Object) -> Option<&'o Dictionary> {
        match self.seguir(o)? {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&s.dict),
            _ => None,
        }
    }

    pub fn catalogo(&self) -> Option<&Dictionary> {
        self.pdf.catalog().ok()
    }

    /// O número do catálogo.
    pub fn raiz(&self) -> Option<ObjectId> {
        self.pdf.trailer.get(b"Root").ok()?.as_reference().ok()
    }

    /// O dicionário da página, ou `None` se ele se estragou.
    pub fn pagina(&self, indice: usize) -> Option<&Dictionary> {
        self.objeto(*self.paginas.get(indice)?).and_then(|o| self.dicionario(o))
    }

    /// Um campo que a página pode herdar de quem está acima dela.
    pub fn herdado<'o>(&'o self, pagina: &'o Dictionary, chave: &str) -> Option<&'o Object> {
        let mut d = pagina;
        for _ in 0..64 {
            if let Some(o) = self.campo(d, chave) {
                return Some(o);
            }
            d = self.dicionario(d.get(b"Parent").ok()?)?;
        }
        None
    }

    /// As letras que uma fonte simples (de um byte por letra) sabe escrever, cada uma com o número dela.
    pub fn letras_da_fonte(&self, fonte: &Dictionary) -> Vec<(u8, char)> {
        // Esse mapa serve para copiar texto, e dele aqui não se guarda o conteúdo.
        let mut fonte = fonte.clone();
        fonte.remove(b"ToUnicode");
        fonte.set("Type", "Font");
        let Ok(codigos) = fonte.get_font_encoding(&self.pdf) else { return Vec::new() };
        let uma = |n: u8| {
            let texto = codigos.bytes_to_string(&[n]).ok()?;
            let mut letras = texto.chars();
            letras.next().filter(|_| letras.next().is_none()).map(|c| (n, c))
        };
        (32..=255).filter_map(uma).collect()
    }

    pub fn proximo_numero(&self) -> Result<u32, Falha> {
        let maior = self.pdf.max_id.max(self.pdf.reference_table.max_id());
        // Um número perto do limite só aparece em arquivo forjado.
        if maior > 0x7fff_ff00 {
            return Err(Falha::nova(Motivo::Estrutura, "os números dos objetos estão fora do comum"));
        }
        Ok(maior + 1)
    }

    pub fn indice_foi_refeito(&self) -> bool {
        self.pdf.xref_recovery.is_some()
    }

    /// O que se põe no fim do arquivo para estes objetos passarem a valer. O arquivo novo é `bytes` seguido disto.
    pub fn final_novo(&self, mudados: &BTreeMap<ObjectId, Object>) -> Result<Vec<u8>, Falha> {
        let erro = |e: std::io::Error| Falha::nova(Motivo::Outro, e.to_string());
        let mut saida = Vec::new();
        if self.bytes.last() != Some(&b'\n') {
            saida.push(b'\n');
        }
        let posicao = |saida: &Vec<u8>| self.bytes.len() - self.comeco + saida.len();
        let mut entradas: BTreeMap<u32, Entrada> = BTreeMap::new();
        let mut ultimo = self.proximo_numero()? - 1;

        for (&id, objeto) in mudados {
            entradas.insert(id.0, Entrada::Solta { posicao: posicao(&saida), geracao: id.1 });
            ultimo = ultimo.max(id.0);
            let mut objeto = objeto.clone();
            if let Some(cifra) = &self.pdf.encryption_state {
                encrypt_object(cifra, id, &mut objeto).map_err(|e| Falha::nova(Motivo::Outro, e.to_string()))?;
            }
            writeln!(saida, "{} {} obj", id.0, id.1).map_err(erro)?;
            Writer::write_object(&mut saida, &objeto).map_err(erro)?;
            saida.extend_from_slice(b"\nendobj\n");
        }

        let mut fim = self.pdf.trailer.clone();
        for so_do_antigo in ["Prev", "XRefStm", "Type", "W", "Index", "Filter", "DecodeParms", "Length", "DL"] {
            fim.remove(so_do_antigo.as_bytes());
        }
        if let Some(cifra) = &self.pdf.encryption_state {
            let encrypt = cifra.encrypt_object_id().ok_or_else(|| Falha::nova(Motivo::Estrutura, "a cifra não tem número"))?;
            fim.set("Encrypt", encrypt);
        }
        // A primeira parte do ID é do documento e nunca muda (a senha depende dela); a segunda é desta versão.
        if let Some(Object::Array(id)) = fim.get(b"ID").ok().and_then(|o| self.seguir(o)) {
            if let Some(primeira @ Object::String(..)) = id.first() {
                let resumo = Sha256::new().chain_update(self.bytes).chain_update(&saida).finalize();
                let segunda = Object::String(resumo[..16].to_vec(), StringFormat::Hexadecimal);
                fim.set("ID", Object::Array(vec![primeira.clone(), segunda]));
            }
        }

        let inteiro = self.indice_foi_refeito();
        if inteiro {
            // O índice do arquivo não presta: este precisa valer sozinho.
            for (&numero, entrada) in &self.pdf.reference_table.entries {
                let velha = match *entrada {
                    XrefEntry::Normal { offset, generation } => Entrada::Solta { posicao: offset as usize, geracao: generation },
                    XrefEntry::Compressed { container, index } => Entrada::Dentro { de: container, ordem: index },
                    XrefEntry::Free | XrefEntry::UnusableFree => continue,
                };
                if numero > 0 {
                    entradas.entry(numero).or_insert(velha);
                }
            }
        } else {
            fim.set("Prev", self.pdf.xref_start as i64);
        }

        let em_tabela = if inteiro {
            !entradas.values().any(|e| matches!(e, Entrada::Dentro { .. }))
        } else {
            self.bytes[self.comeco..].get(self.pdf.xref_start..).is_some_and(|b| b.trim_ascii_start().starts_with(b"xref"))
        };
        let onde = if em_tabela {
            fim.set("Size", ultimo as i64 + 1);
            let onde = posicao(&saida);
            escrever_tabela(&mut saida, &entradas).map_err(erro)?;
            saida.extend_from_slice(b"trailer\n");
            Writer::write_object(&mut saida, &Object::Dictionary(fim)).map_err(erro)?;
            onde
        } else {
            let onde = posicao(&saida);
            entradas.insert(ultimo + 1, Entrada::Solta { posicao: onde, geracao: 0 });
            fim.set("Size", ultimo as i64 + 2);
            escrever_indice_moderno(&mut saida, ultimo + 1, fim, &entradas).map_err(erro)?;
            onde
        };
        write!(saida, "\nstartxref\n{onde}\n%%EOF\n").map_err(erro)?;
        Ok(saida)
    }
}

fn carregar(bytes: &[u8], senha: &str, refazer_indice: bool, filter: Option<lopdf::FilterFunc>) -> Result<(Document, Vec<ObjectId>), Falha> {
    let ler = |force_reconstruct| {
        let opcoes = LoadOptions { password: Some(senha.into()), filter, force_reconstruct, ..LoadOptions::default() };
        Document::load_mem_with_options(bytes, opcoes).map_err(|e| Falha::nova(Motivo::Estrutura, e.to_string()))
    };
    let mut pdf = ler(refazer_indice)?;
    if pdf.page_iter().next().is_none() && !refazer_indice {
        pdf = ler(true)?;
    }
    let paginas: Vec<_> = pdf.page_iter().collect();
    if paginas.is_empty() {
        return Err(Falha::nova(Motivo::Estrutura, "não achei nenhuma página"));
    }
    Ok((pdf, paginas))
}

/// O desenho das páginas não interessa aqui, e guardá-lo dobraria a memória de um PDF grande. A ficha fica: é ela que diz
/// se é um PDF/A.
fn so_o_esqueleto(id: ObjectId, objeto: &mut Object) -> Option<(ObjectId, Object)> {
    if let Object::Stream(s) = objeto {
        if !s.dict.has_type(b"ObjStm") && !s.dict.has_type(b"XRef") && !s.dict.has_type(b"Metadata") && !letra::parece_o_arquivo(s) {
            // Um byte, e não nenhum: a lopdf lê de novo os que parecem vazios.
            s.content = vec![b' '];
        }
    }
    Some((id, objeto.clone()))
}

enum Entrada {
    Solta { posicao: usize, geracao: u16 },
    /// Guardada dentro de um pacote de objetos.
    Dentro { de: u32, ordem: u16 },
}

/// Junta os números seguidos: o índice se escreve em trechos.
fn trechos(entradas: &BTreeMap<u32, Entrada>) -> Vec<(u32, Vec<&Entrada>)> {
    let mut v: Vec<(u32, Vec<&Entrada>)> = Vec::new();
    for (&n, e) in entradas {
        match v.last_mut() {
            Some((primeiro, seguidos)) if *primeiro + seguidos.len() as u32 == n => seguidos.push(e),
            _ => v.push((n, vec![e])),
        }
    }
    v
}

fn escrever_tabela(saida: &mut Vec<u8>, entradas: &BTreeMap<u32, Entrada>) -> std::io::Result<()> {
    saida.extend_from_slice(b"xref\n0 1\n0000000000 65535 f\r\n");
    for (primeiro, seguidos) in trechos(entradas) {
        writeln!(saida, "{primeiro} {}", seguidos.len())?;
        for e in seguidos {
            if let Entrada::Solta { posicao, geracao } = e {
                write!(saida, "{posicao:010} {geracao:05} n\r\n")?;
            }
        }
    }
    Ok(())
}

/// O índice dos PDFs mais novos, que é ele mesmo um objeto. Quem usa este tipo tem de continuar com ele.
fn escrever_indice_moderno(saida: &mut Vec<u8>, numero: u32, mut fim: Dictionary, entradas: &BTreeMap<u32, Entrada>) -> std::io::Result<()> {
    let (mut quais, mut linhas) = (Vec::new(), Vec::new());
    for (primeiro, seguidos) in trechos(entradas) {
        quais.extend([Object::Integer(primeiro as i64), Object::Integer(seguidos.len() as i64)]);
        for e in seguidos {
            let (tipo, a, b) = match *e {
                Entrada::Solta { posicao, geracao } => (1, posicao as u32, geracao),
                Entrada::Dentro { de, ordem } => (2, de, ordem),
            };
            linhas.push(tipo);
            linhas.extend(a.to_be_bytes());
            linhas.extend(b.to_be_bytes());
        }
    }
    fim.set("Type", Object::Name(b"XRef".to_vec()));
    fim.set("W", Object::Array(vec![1.into(), 4.into(), 2.into()]));
    fim.set("Index", Object::Array(quais));
    fim.set("Length", linhas.len() as i64);
    writeln!(saida, "{numero} 0 obj")?;
    Writer::write_object(saida, &Object::Dictionary(fim))?;
    saida.extend_from_slice(b"\nstream\n");
    saida.extend_from_slice(&linhas);
    saida.extend_from_slice(b"\nendstream\nendobj");
    Ok(())
}
