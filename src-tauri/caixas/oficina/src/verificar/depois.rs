//! O que veio depois de uma assinatura. Um PDF cresce sem apagar o que tinha: a conta da primeira assinatura continua
//! certa mesmo que alguém troque a página inteira no fim do arquivo e assine por cima. Por isso não basta a conta.
//!
//! Aqui se compara o PDF de agora com o que a pessoa assinou, objeto por objeto. Só se aceita o que outra assinatura
//! precisa mudar. Qualquer outra coisa, até uma anotação inocente, é "mudou": o leitor não julga se é importante.
//!
//! Quem fez o PDF pode tê-lo preparado para o golpe antes de pedir a assinatura. Por isso nada se aceita pelo que o objeto
//! diz ser ("isto é só a ficha do arquivo"), e sim por não ser alcançado por página nenhuma.

use crate::documento::Documento;
use lopdf::{Dictionary, Object, ObjectId};
use std::collections::HashSet;

/// `boas`: os campos das assinaturas que vieram depois desta. `fim`: até onde esta cobre.
pub fn so_assinaturas(bytes: &[u8], senha: &str, fim: usize, agora: &Documento, boas: &[ObjectId]) -> bool {
    if fim == bytes.len() {
        return true;
    }
    if anuncia_o_tamanho(bytes) {
        return false;
    }
    if bytes[fim..].iter().all(|b| b.is_ascii_whitespace() || *b == 0) {
        return true;
    }
    let Ok(antes) = Documento::abrir(&bytes[..fim], senha, false) else { return false };
    let mostra = alcanca(&antes);
    let c = Comparar { antes: &antes, agora, boas, mostra: &mostra };
    c.igual() && nada_escondido(bytes, fim, agora, &mostra)
}

/// Um PDF feito para a internet diz no começo o tamanho que tem. Enquanto o tamanho não confere, os leitores leem o
/// índice do fim; quando passa a conferir, leem o do começo, que pode mostrar outra coisa. Bastaria um espaço a mais.
fn anuncia_o_tamanho(bytes: &[u8]) -> bool {
    let comeco = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]);
    // Uma letra de um nome pode vir em número ("/#4C" é "/L"), e um comentário pode estar no meio.
    let sem_notas: String = comeco.split(['\r', '\n']).map(|l| l.split('%').next().unwrap_or_default()).collect::<Vec<_>>().join(" ");
    let mut partes = sem_notas.split('#');
    let mut limpo = partes.next().unwrap_or_default().to_string();
    for p in partes {
        match p.get(..2).and_then(|n| u8::from_str_radix(n, 16).ok()) {
            Some(letra) => limpo.extend([&(letra as char).to_string(), &p[2..]]),
            None => limpo.extend(["#", p]),
        }
    }
    let tamanho = |p: &str| p.trim_start().trim_start_matches(['+', '0']).split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse().ok());
    limpo.contains("/Linearized") && limpo.split("/L").skip(1).any(|p| tamanho(p) == Some(bytes.len()))
}

/// Um leitor que não entende o índice procura os objetos um a um, e fica com o último que acha. O que se acha no fim novo
/// tem de ser o que o índice diz, senão ele mostraria outra página.
fn nada_escondido(bytes: &[u8], fim: usize, agora: &Documento, mostra: &HashSet<ObjectId>) -> bool {
    let numero = |ate: usize| -> Option<(u64, usize)> {
        let com_branco = bytes[..ate].iter().rposition(|b| !b.is_ascii_whitespace())? + 1;
        let de = bytes[..com_branco].iter().rposition(|b| !b.is_ascii_digit()).map_or(0, |i| i + 1);
        let n = (com_branco < ate && com_branco - de <= 10).then(|| std::str::from_utf8(&bytes[de..com_branco]).ok()?.parse().ok())??;
        Some((n, de))
    };
    let achado = |i: usize| -> Option<(ObjectId, usize)> {
        let (geracao, i) = numero(i)?;
        let (n, onde) = numero(i)?;
        Some(((u32::try_from(n).ok()?, u16::try_from(geracao).ok()?), onde))
    };
    (fim..bytes.len()).filter(|i| bytes[*i..].starts_with(b"obj")).filter_map(achado).all(|(id, onde)| match agora.onde(id) {
        Some(certo) => certo >= onde,
        // O índice moderno é ele mesmo um objeto, e nem sempre se anuncia.
        None => !mostra.contains(&id) && bytes[onde..bytes.len().min(onde + 1024)].windows(5).any(|j| j == b"/XRef"),
    })
}

/// Tudo a que se chega a partir das páginas e do resto que o leitor mostra. Ficam de fora a ficha do arquivo e os
/// certificados que outros programas guardam para o futuro, que qualquer um atualiza, e que ninguém vê.
fn alcanca(doc: &Documento) -> HashSet<ObjectId> {
    let mut vistos: HashSet<ObjectId> = doc.raiz().into_iter().collect();
    let mut faltam = Vec::new();
    for (chave, o) in doc.catalogo().into_iter().flat_map(|c| c.iter()) {
        if !matches!(&chave[..], b"DSS" | b"Metadata") {
            citar(o, &mut faltam);
        }
    }
    while let Some(id) = faltam.pop() {
        if vistos.insert(id) {
            doc.objeto(id).into_iter().for_each(|o| citar(o, &mut faltam));
        }
    }
    vistos
}

struct Comparar<'a, 'b> {
    antes: &'a Documento<'b>,
    agora: &'a Documento<'b>,
    boas: &'a [ObjectId],
    mostra: &'a HashSet<ObjectId>,
}

impl Comparar<'_, '_> {
    fn igual(&self) -> bool {
        let (antes, agora) = (self.antes, self.agora);
        let refeito = antes.indice_foi_refeito() || agora.indice_foi_refeito();
        if refeito || antes.raiz() != agora.raiz() || antes.paginas() != agora.paginas() || antes.cifra() != agora.cifra() {
            return false;
        }
        let refs = |d: &Dictionary, chave: &str| d.get(chave.as_bytes()).ok().and_then(|o| o.as_reference().ok());
        let ficha = antes.catalogo().and_then(|c| refs(c, "AcroForm"));
        let campos = antes.catalogo().and_then(|c| antes.campo(c, "AcroForm")).and_then(|f| antes.dicionario(f)).and_then(|f| refs(f, "Fields"));
        let listas: HashSet<_> = antes.paginas().iter().filter_map(|p| refs(antes.dicionario(antes.objeto(*p)?)?, "Annots")).collect();

        self.mostra.iter().all(|&id| {
            // O PDF já o citava e ele não existia: passar a existir é um jeito de esconder a troca.
            let Some(velho) = antes.objeto(id) else { return agora.objeto(id).is_none() };
            match (antes.lugar(id), agora.lugar(id)) {
                (Some(a), Some(b)) if a == b => return true,
                // No mesmo pacote, mas outro: há leitores que mostrariam a diferença.
                (Some((a, Some(_))), Some((b, Some(_)))) if a == b => return false,
                _ => {}
            }
            let Some(novo) = agora.objeto(id) else { return false };
            match (velho, novo) {
                // O conteúdo não se guarda (`documento.rs`), e por isso não se compara.
                (Object::Stream(_), _) | (_, Object::Stream(_)) => false,
                (Object::Array(_), Object::Array(_)) if Some(id) == campos || listas.contains(&id) => self.so_cresceu(velho, novo),
                (Object::Dictionary(v), Object::Dictionary(n)) if Some(id) == antes.raiz() => {
                    menos(v, n, &["AcroForm", "DSS", "Extensions", "Metadata", "Perms", "Version"]) && self.ficha(v.get(b"AcroForm").ok(), n.get(b"AcroForm").ok())
                }
                (Object::Dictionary(_), Object::Dictionary(_)) if Some(id) == ficha => self.ficha(Some(velho), Some(novo)),
                (Object::Dictionary(v), Object::Dictionary(n)) if antes.paginas().contains(&id) => {
                    menos(v, n, &["Annots"]) && self.lista(v.get(b"Annots").ok(), n.get(b"Annots").ok())
                }
                // O lugar de assinar que esperava, e que alguém assinou. O desenho pode estar num objeto à parte.
                (Object::Dictionary(v), Object::Dictionary(n)) if self.boas.contains(&id) => !v.has(b"V") && menos(v, n, &["AP", "F", "M", "MK", "V"]),
                (Object::Dictionary(v), Object::Dictionary(n)) if self.desenha_uma_boa(id) => menos(v, n, &["AP", "F", "M", "MK"]),
                _ => iguais(velho, novo),
            }
        })
    }

    fn ficha(&self, velha: Option<&Object>, nova: Option<&Object>) -> bool {
        let vazia = Dictionary::new();
        let (Some(v), Some(n)) = (velha.map_or(Some(&vazia), |o| self.antes.dicionario(o)), nova.and_then(|o| self.agora.dicionario(o))) else {
            return velha.is_none() && nova.is_none();
        };
        let refazer = |d: &Dictionary| matches!(d.get(b"NeedAppearances"), Ok(Object::Boolean(true)));
        menos(v, n, &["DA", "DR", "Fields", "NeedAppearances", "SigFlags"])
            && self.lista(v.get(b"Fields").ok(), n.get(b"Fields").ok())
            // O que muda a cara dos campos que já existiam.
            && (refazer(v) || !refazer(n))
            && v.get(b"DA").map_or(true, |v| n.get(b"DA").is_ok_and(|n| iguais(v, n)))
            && v.get(b"DR").map_or(true, |v| n.get(b"DR").is_ok_and(|n| self.so_ganhou(v, n, 3)))
    }

    /// As letras e os desenhos comuns aos campos: entram os da assinatura, e os outros ficam.
    fn so_ganhou(&self, velho: &Object, novo: &Object, fundo: u8) -> bool {
        if iguais(velho, novo) {
            return true;
        }
        match (self.antes.seguir(velho), self.agora.seguir(novo)) {
            (Some(Object::Dictionary(v)), Some(Object::Dictionary(n))) if fundo > 0 => v.iter().all(|(k, v)| n.get(k).is_ok_and(|n| self.so_ganhou(v, n, fundo - 1))),
            (Some(Object::Array(v)), Some(Object::Array(n))) => v.iter().all(|o| n.iter().any(|n| iguais(o, n))),
            _ => false,
        }
    }

    fn lista(&self, velha: Option<&Object>, nova: Option<&Object>) -> bool {
        match (velha, nova) {
            (None, None) => true,
            (v, Some(n)) => {
                let nada = Object::Array(Vec::new());
                let v = v.and_then(|o| self.antes.seguir(o)).unwrap_or(&nada);
                self.agora.seguir(n).is_some_and(|n| self.so_cresceu(v, n))
            }
            (Some(_), None) => false,
        }
    }

    /// Tem tudo o que tinha, na mesma ordem, e o que entrou são assinaturas.
    fn so_cresceu(&self, velha: &Object, nova: &Object) -> bool {
        let (Object::Array(velha), Object::Array(nova)) = (velha, nova) else { return false };
        let mut faltam = velha.iter().peekable();
        nova.iter().all(|o| faltam.next_if(|v| iguais(v, o)).is_some() || self.e_assinatura(o)) && faltam.next().is_none()
    }

    fn e_assinatura(&self, o: &Object) -> bool {
        let Ok(id) = o.as_reference() else { return false };
        matches!(self.agora.objeto(id), Some(Object::Dictionary(_))) && (self.boas.contains(&id) || self.desenha_uma_boa(id))
    }

    fn desenha_uma_boa(&self, id: ObjectId) -> bool {
        self.boas.iter().any(|b| desenhos(self.agora, *b).contains(&id))
    }
}

/// Os lugares da página em que uma assinatura se desenha: o próprio campo, ou os que ele diz que são dele.
fn desenhos(doc: &Documento, campo: ObjectId) -> Vec<ObjectId> {
    let Some(d) = doc.objeto(campo).and_then(|o| doc.dicionario(o)) else { return Vec::new() };
    let dele = |o: &Object| o.as_reference().ok().filter(|id| matches!(doc.objeto(*id), Some(Object::Dictionary(k)) if k.get(b"Parent").is_ok_and(|p| *p == Object::Reference(campo))));
    match doc.campo(d, "Kids") {
        Some(Object::Array(k)) => k.iter().filter_map(dele).chain([campo]).collect(),
        _ => vec![campo],
    }
}

/// Que parte da página o desenho desta assinatura tapa: 0 é nada, 1 é a página toda.
pub fn quanto_tapa(doc: &Documento, campo: ObjectId) -> f64 {
    let onde = desenhos(doc, campo);
    let tapa = |p: &ObjectId| {
        let pagina = doc.dicionario(doc.objeto(*p)?)?;
        let Some(Object::Array(lista)) = doc.campo(pagina, "Annots") else { return None };
        let folha = caixa(doc, doc.herdado(pagina, "CropBox").or_else(|| doc.herdado(pagina, "MediaBox"))?)?;
        let area = |[a, b, c, d]: [f64; 4]| (c - a).max(0.0) * (d - b).max(0.0);
        let uma = |id: &ObjectId| {
            let r = caixa(doc, doc.campo(doc.dicionario(doc.objeto(*id)?)?, "Rect")?)?;
            Some(area([r[0].max(folha[0]), r[1].max(folha[1]), r[2].min(folha[2]), r[3].min(folha[3])]))
        };
        Some(onde.iter().filter(|id| lista.contains(&Object::Reference(**id))).filter_map(uma).sum::<f64>() / area(folha).max(1.0))
    };
    doc.paginas().iter().filter_map(tapa).fold(0.0, f64::max)
}

/// Os cantos podem vir em qualquer ordem.
fn caixa(doc: &Documento, o: &Object) -> Option<[f64; 4]> {
    let Object::Array(v) = o else { return None };
    let v = v.iter().map(|o| doc.seguir(o).and_then(numero)).collect::<Option<Vec<_>>>()?;
    let [a, b, c, d] = v[..] else { return None };
    Some([a.min(c), b.min(d), a.max(c), b.max(d)])
}

fn numero(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(n) => Some(*n as f64),
        Object::Real(n) => Some(*n),
        _ => None,
    }
}

/// O mesmo valor, ainda que outro programa o tenha escrito de outro jeito ("612" e "612.0", as letras em números).
fn iguais(a: &Object, b: &Object) -> bool {
    match (a, b) {
        (Object::String(a, _), Object::String(b, _)) => a == b,
        (Object::Array(a), Object::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| iguais(a, b)),
        (Object::Dictionary(a), Object::Dictionary(b)) => menos(a, b, &[]),
        _ => a == b || matches!((numero(a), numero(b)), (Some(a), Some(b)) if (a - b).abs() < 1e-3),
    }
}

/// Iguais, sem contar estas chaves.
fn menos(a: &Dictionary, b: &Dictionary, fora: &[&str]) -> bool {
    let conta = |d: &Dictionary| d.iter().filter(|(k, _)| !fora.iter().any(|f| f.as_bytes() == *k)).count();
    conta(a) == conta(b) && a.iter().all(|(k, v)| fora.iter().any(|f| f.as_bytes() == k) || b.get(k).is_ok_and(|o| iguais(o, v)))
}

fn citar(o: &Object, em: &mut Vec<ObjectId>) {
    match o {
        Object::Reference(id) => em.push(*id),
        Object::Array(v) => v.iter().for_each(|o| citar(o, em)),
        Object::Dictionary(d) => d.iter().for_each(|(_, o)| citar(o, em)),
        Object::Stream(s) => s.dict.iter().for_each(|(_, o)| citar(o, em)),
        _ => {}
    }
}
