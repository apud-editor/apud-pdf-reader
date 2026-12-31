//! O que há num PDF, número por número, sem o índice: a versão mais nova de cada objeto, já decifrada, e o que se sabe que
//! existia e não está mais lá.

use super::abrir::{a_pular, abrir, abrir_ate_o_buraco, filtros, Estado, ABERTO_DEMAIS};
use super::achar::{separa, Achado, Leitor, Lugar, Varrido, MAIOR_NUMERO};
use super::quebras::{self, Quebras};
use crate::falha::{Falha, Motivo};
use lopdf::encryption::{decrypt_object, encrypt_object};
use lopdf::{Dictionary, Document, EncryptionState, Object, ObjectId, Stream};
use std::borrow::Cow;
use std::collections::{BTreeMap, HashSet};
use std::ops::Range;

#[derive(Debug)]
pub struct Coisa<'a> {
    /// De um fluxo, só o dicionário.
    pub objeto: Object,
    pub dados: Option<Cow<'a, [u8]>>,
    pub estrago: bool,
    /// Onde o número aparece pela primeira vez no arquivo. As páginas costumam estar na ordem.
    pub primeiro: usize,
    /// O fluxo diz que tem mais bytes do que há.
    pub curto: bool,
    /// Tem mais bytes do que diz, e não são só quebras de linha.
    pub comprido: bool,
    /// O fluxo tem os bytes que diz ter, nem mais nem menos. Se as quebras mudaram, a do fim dele não pode completar a conta.
    pub exato: bool,
}

#[derive(Default)]
pub struct Mapa<'a> {
    pub coisas: BTreeMap<u32, Coisa<'a>>,
    /// Do mais velho para o mais novo.
    pub finais: Vec<Dictionary>,
    /// Os números que um índice, ou um pacote cortado, diz que existiam.
    pub existiam: HashSet<u32>,
    pub tem_indice: bool,
    /// Depois do último final ainda há objetos: o arquivo mudou outra vez, e o que o dizia se perdeu.
    pub sem_final: bool,
    pub cifra: Option<EncryptionState>,
    pub identidade: Option<Object>,
    pub parou: bool,
    /// De algum objeto sobrou só o começo, ou só o fim.
    pub sumiram: bool,
    /// O índice está certo quase todo, e numa linha não.
    pub indice_erra: bool,
    /// De quantos bytes é o arquivo.
    pub tamanho: usize,
    /// O que os pacotes de objetos ainda podem abrir, em bytes.
    folga: usize,
}

impl<'a> Mapa<'a> {
    /// `parte`: de onde até onde vai este PDF, num arquivo que tem dois colados.
    pub fn novo(b: &'a [u8], varrido: &Varrido, parte: Range<usize>, senha: &str, quebras: Option<Quebras>) -> Result<Self, Falha> {
        let mut m = Self { parou: varrido.parou, tamanho: parte.len(), folga: ABERTO_DEMAIS, ..Self::default() };
        let mut indices: Vec<_> = varrido.indices.iter().filter(|(l, _)| parte.contains(l)).cloned().collect();
        let achados: Vec<&Achado> = varrido.achados.iter().filter(|a| parte.contains(&a.lugar)).collect();
        let mut finais: Vec<(usize, Dictionary)> = varrido.finais.iter().filter(|(i, _)| parte.contains(i)).cloned().collect();
        for a in achados.iter().filter(|a| e_do_tipo(&a.objeto, b"XRef")) {
            let Object::Dictionary(d) = &a.objeto else { continue };
            finais.push((a.lugar, d.clone()));
            if let Some(f) = &a.fluxo {
                let (ditos, certo) = indice_moderno(d, &b[f.onde.clone()]);
                m.indice_erra |= !certo;
                indices.push((a.lugar, ditos));
            }
        }
        finais.sort_by_key(|(i, _)| *i);
        m.sem_final = finais.last().is_some_and(|(i, _)| achados.iter().any(|a| a.lugar > *i));
        indices.sort_by_key(|(i, _)| *i);
        let mut ditos: BTreeMap<u32, Lugar> = BTreeMap::new();
        indices.into_iter().for_each(|(_, v)| ditos.extend(v));
        m.tem_indice = !ditos.is_empty();
        m.existiam = ditos.iter().filter(|(_, l)| **l != Lugar::Apagado).map(|(n, _)| *n).collect();
        // O primeiro de todos não continua outro. Se ele se perdeu, os que há são de mudanças, menos num PDF feito para a internet.
        let para_a_web = || achados.iter().take(3).any(|a| a.objeto.as_dict().is_ok_and(|d| d.has(b"Linearized")));
        let primeiro_indice = finais.iter().find(|(_, d)| !d.has(b"Prev")).map(|(i, _)| *i).or_else(|| (!finais.is_empty() && !para_a_web()).then_some(parte.start));
        m.finais = finais.into_iter().map(|(_, d)| d).collect();
        m.identidade = m.finais.iter().rev().find_map(|d| d.get(b"ID").ok()).cloned();
        let trava = m.destravar(&achados, senha)?;
        let mut paciencia = quebras::PACIENCIA;

        let mut pacotes = Vec::new();
        // De onde veio cada um, para um pacote antigo não passar na frente de um objeto novo.
        let mut lugares: BTreeMap<u32, usize> = BTreeMap::new();
        for a in &achados {
            if e_do_tipo(&a.objeto, b"XRef") {
                continue;
            }
            let id = (a.numero, a.geracao);
            let bruto = a.fluxo.as_ref().map(|f| &b[f.onde.clone()]);
            let (objeto, mut dados) = m.decifrar(id, &a.objeto, bruto, trava == Some(a.numero));
            if let (Some(q), Some(bruto), Some(f), Object::Dictionary(d)) = (quebras, bruto, &a.fluxo, &a.objeto) {
                let abre = |bruto: &[u8]| m.decifrar(id, &a.objeto, Some(bruto), false).1.unwrap_or_default().into_owned();
                if let Some(b) = quebras::refazer(q, bruto, f.dito, d, abre, &mut paciencia) {
                    dados = Some(Cow::Owned(b));
                }
            }
            if let (Some(tudo), Object::Dictionary(d)) = (&mut dados, &objeto) {
                let pula = if matches!(filtros(d, Some).first(), Some((b"FlateDecode" | b"Fl", _))) { a_pular(tudo) } else { 0 };
                if pula > 0 {
                    *tudo = Cow::Owned(tudo[pula..].to_vec());
                }
            }
            let sem_fim = a.fluxo.as_ref().is_some_and(|f| f.onde.end == b.len());
            let (tem, dito) = a.fluxo.as_ref().map_or((0, None), |f| (f.onde.len(), f.dito));
            let coisa = Coisa {
                objeto,
                dados,
                estrago: a.estrago || sem_fim,
                primeiro: a.lugar,
                curto: dito.is_some_and(|n| n > tem + 2),
                comprido: dito.is_some_and(|n| tem > n + 2 && tem - n > bruto.map_or(0, |b| memchr::memmem::find_iter(b, b"\r\n").count())),
                exato: a.fluxo.as_ref().is_some_and(|f| dito == Some(tem) && (quebras.is_none() || b.get(f.onde.end).is_some_and(|c| separa(*c)))),
            };
            if e_do_tipo(&coisa.objeto, b"ObjStm") {
                pacotes.push((a.numero, a.lugar));
            }
            m.por(a.numero, a.lugar, coisa, &mut lugares);
        }
        for (numero, lugar) in pacotes {
            m.abrir_pacote(numero, lugar, &mut lugares);
        }
        for (numero, lugar) in varrido.sumidos.iter().filter(|(_, l)| parte.contains(l)) {
            m.existiam.insert(*numero);
            if let Some(velha) = m.coisas.get_mut(numero).filter(|_| lugares[numero] < *lugar) {
                velha.estrago = true;
            }
        }
        let sem_cabeca = || varrido.sem_cabeca.iter().filter(|l| parte.contains(l));
        m.sumiram = varrido.sumidos.iter().any(|(_, l)| parte.contains(l)) || sem_cabeca().next().is_some();
        // O que vem depois do primeiro índice de todos é uma mudança.
        m.sem_final |= primeiro_indice.is_some_and(|i| sem_cabeca().any(|l| *l > i));
        m.versoes_velhas(&ditos, &lugares, &achados.iter().map(|a| a.lugar).collect::<Vec<_>>(), parte.start + varrido.comecos.iter().find(|c| parte.contains(c)).map_or(0, |c| c - parte.start));
        Ok(m)
    }

    fn por(&mut self, numero: u32, lugar: usize, mut nova: Coisa<'a>, lugares: &mut BTreeMap<u32, usize>) {
        if let Some(velha) = self.coisas.get_mut(&numero) {
            nova.primeiro = velha.primeiro.min(nova.primeiro);
            // Da versão nova sobrou um pedaço, e a de antes está inteira: vale ela, e fica dito que não é a última.
            if nova.estrago && !velha.estrago || lugares[&numero] > lugar {
                velha.primeiro = nova.primeiro;
                velha.estrago |= nova.estrago && lugares[&numero] < lugar;
                return;
            }
        }
        lugares.insert(numero, lugar);
        self.coisas.insert(numero, nova);
    }

    /// De um objeto que mudou, pode ter ficado só a versão antiga. Um índice em que se confia diz onde estava a nova.
    fn versoes_velhas(&mut self, ditos: &BTreeMap<u32, Lugar>, lugares: &BTreeMap<u32, usize>, achados: &[usize], comeco: usize) {
        let certo = |n: &u32, l: &Lugar| match (l, lugares.get(n)) {
            (Lugar::Em(i), Some(a)) => i.saturating_add(comeco) == *a,
            _ => false,
        };
        let certos = ditos.iter().filter(|(n, l)| certo(n, l)).count();
        let soltos = ditos.iter().filter(|(n, l)| matches!(l, Lugar::Em(_)) && lugares.contains_key(n)).count();
        // Além do objeto que vem depois do que se achou: um índice que erra por pouco não prova nada.
        let alem = |i: usize, a: usize| achados.get(achados.partition_point(|l| *l <= a)).is_none_or(|depois| i >= *depois);
        self.indice_erra |= certos < soltos && certos >= 4 && certos * 10 >= soltos * 9;
        let adiante = |i: usize, a: usize| i > a && alem(i, a);
        let sem_erro = certos >= 2 && ditos.iter().all(|(n, l)| certo(n, l) || !matches!((l, lugares.get(n)), (Lugar::Em(i), Some(a)) if !adiante(i.saturating_add(comeco), *a)));
        for (n, l) in ditos {
            let mais_nova = match l {
                Lugar::Apagado => false,
                Lugar::Em(i) => (certos * 2 > soltos || sem_erro) && lugares.get(n).is_some_and(|a| adiante(i.saturating_add(comeco), *a)),
                Lugar::NoPacote(p) => lugares.get(p).is_none_or(|p| lugares.get(n).is_some_and(|a| p > a)),
            };
            if let Some(velha) = self.coisas.get_mut(n).filter(|_| mais_nova) {
                velha.estrago = true;
            }
        }
    }

    /// A chave de um PDF com senha, e o número do objeto que a descreve, que nunca se cifra.
    fn destravar(&mut self, achados: &[&Achado], senha: &str) -> Result<Option<u32>, Falha> {
        let com_trava = self.finais.iter().rev().find_map(|d| d.get(b"Encrypt").ok());
        let completa = |o: &Object| o.as_dict().is_ok_and(|d| [&b"O"[..], b"U", b"P", b"R", b"V"].iter().all(|c| d.has(c)));
        let parece = |o: &Object| completa(o) && o.as_dict().is_ok_and(|d| d.get(b"Filter").and_then(Object::as_name).is_ok_and(|n| n == b"Standard"));
        let achado = match com_trava {
            Some(Object::Reference((n, _))) => achados.iter().rev().find(|a| a.numero == *n && a.objeto.as_dict().is_ok_and(|d| d.has(b"O"))),
            Some(Object::Dictionary(_)) => None,
            // O final se perdeu: a trava se reconhece pelo jeito.
            _ => achados.iter().rev().find(|a| parece(&a.objeto)),
        };
        let trava = match (com_trava, achado) {
            (Some(o @ Object::Dictionary(_)), _) => o.clone(),
            (_, Some(a)) => a.objeto.clone(),
            (Some(_), None) => return Err(Falha::nova(Motivo::Estragado, "a trava da senha se perdeu")),
            (None, None) => return Ok(None),
        };
        // Até a cifra de 128 bits, a chave sai também do número do documento, que está no final do arquivo.
        let sem_numero = self.identidade.is_none() && trava.as_dict().is_ok_and(|d| d.get(b"R").and_then(Object::as_i64).is_ok_and(|r| r < 5));
        let furada = achado.is_some_and(|a| a.estrago) || !completa(&trava) || sem_numero;
        let mut doc = Document::new();
        doc.objects.insert((1, 0), trava);
        doc.trailer.set("Encrypt", (1, 0));
        doc.trailer.set("ID", self.identidade.clone().unwrap_or_else(|| Object::Array(vec![Object::string_literal(""), Object::string_literal("")])));
        let abre = |senha: &str| EncryptionState::decode(&doc, senha);
        self.cifra = Some(abre(senha).or_else(|e| if senha.is_empty() { Err(e) } else { abre("") }).map_err(|_| {
            let motivo = if furada { Motivo::Estragado } else if senha.is_empty() { Motivo::PedeSenha } else { Motivo::SenhaErrada };
            Falha::nova(motivo, "a senha não abre")
        })?);
        Ok(achado.map(|a| a.numero))
    }

    fn decifrar<'b>(&self, id: ObjectId, objeto: &Object, bruto: Option<&'b [u8]>, e_a_trava: bool) -> (Object, Option<Cow<'b, [u8]>>) {
        let Some(cifra) = self.cifra.as_ref().filter(|_| !e_a_trava) else {
            return (objeto.clone(), bruto.map(Cow::Borrowed));
        };
        match (objeto, bruto) {
            (Object::Dictionary(d), Some(b)) => {
                let (d, dados) = decifrar_fluxo(cifra, id, d, b);
                (Object::Dictionary(d), Some(Cow::Owned(dados)))
            }
            _ => {
                let mut o = objeto.clone();
                // Um texto que não se decifra fica como está: não é por ele que a página deixa de sair.
                let _ = decrypt_object(cifra, id, &mut o);
                (o, None)
            }
        }
    }

    /// Um pacote guarda muitos objetos juntos. Cortado, ainda se aproveitam os do começo.
    fn abrir_pacote(&mut self, numero: u32, lugar: usize, lugares: &mut BTreeMap<u32, usize>) {
        let Some(Coisa { objeto: Object::Dictionary(d), dados: Some(dados), estrago, exato, .. }) = self.coisas.get(&numero) else { return };
        // Uma versão mais nova do pacote tomou o lugar desta.
        if lugares.get(&numero) != Some(&lugar) {
            return;
        }
        let aberto = abrir_ate_o_buraco(dados, &filtros(d, |o| self.seguir(o)), self.folga);
        self.folga = self.folga.saturating_sub(aberto.bytes.len());
        let b = aberto.bytes;
        let n = |c: &[u8]| usize::try_from(self.seguir(d.get(c).ok()?)?.as_i64().ok()?).ok();
        let certo = (aberto.estado == Estado::Inteiro || aberto.estado == Estado::SemFim && *exato) && !estrago;
        // Algum byte mudou, e não se sabe em qual deles.
        let duvida = aberto.estado == Estado::ContaErrada && !exato;
        // Sem o tamanho do começo, ele acaba onde deixam de vir números.
        let primeiro = n(b"First").unwrap_or_else(|| b.iter().position(|c| !c.is_ascii_digit() && !separa(*c)).unwrap_or(b.len()));
        let quantos = n(b"N").unwrap_or(usize::MAX);
        let cabeca = &b[..primeiro.min(b.len())];
        let ditos: Vec<usize> = cabeca.split(|c| separa(*c)).filter(|p| !p.is_empty()).map_while(|p| std::str::from_utf8(p).ok()?.parse().ok()).take(quantos.saturating_mul(2)).collect();
        let pares: Vec<(u32, usize)> = ditos.chunks_exact(2).filter(|p| (1..=MAIOR_NUMERO as usize).contains(&p[0])).map(|p| (p[0] as u32, primeiro.saturating_add(p[1]))).collect();
        let mut novas = Vec::new();
        for (i, &(numero, de)) in pares.iter().enumerate() {
            let ate = pares.get(i + 1).map_or(b.len(), |p| p.1);
            // Num pacote cortado, o último pode ter ficado pela metade.
            if de >= b.len() || (!certo && ate >= b.len()) || ate < de {
                self.existiam.insert(numero);
                continue;
            }
            let mut l = Leitor::novo(&b[..ate.min(b.len())], de, 1_000_000);
            if let Some(objeto) = l.inteiro() {
                novas.push((numero, Coisa { objeto, dados: None, estrago: l.estrago || duvida, primeiro: lugar.saturating_add(i), curto: false, comprido: false, exato: false }));
            }
        }
        for (numero, coisa) in novas {
            if !lugares.get(&numero).is_some_and(|l| *l > lugar) {
                self.por(numero, lugar, coisa, lugares);
            }
        }
    }

    pub fn seguir<'o>(&'o self, mut o: &'o Object) -> Option<&'o Object> {
        for _ in 0..32 {
            match o {
                Object::Reference((n, _)) => o = &self.coisas.get(n)?.objeto,
                Object::Null => return None,
                _ => return Some(o),
            }
        }
        None
    }

    pub fn dicionario(&self, numero: u32) -> Option<&Dictionary> {
        self.coisas.get(&numero)?.objeto.as_dict().ok()
    }

    pub fn campo<'o>(&'o self, d: &'o Dictionary, chave: &[u8]) -> Option<&'o Object> {
        d.get(chave).ok().and_then(|o| self.seguir(o))
    }

    /// O conteúdo de um fluxo, até onde ele se lê.
    pub fn aberto(&self, numero: u32) -> Option<Vec<u8>> {
        let c = self.coisas.get(&numero)?;
        Some(abrir(c.dados.as_deref()?, &filtros(c.objeto.as_dict().ok()?, |o| self.seguir(o)), ABERTO_DEMAIS).bytes)
    }

    /// Quantos conteúdos têm o tamanho que dizem, ou se abrem até o fim com a conta certa.
    pub fn inteiros(&self) -> usize {
        let sem_filtro = |c: &&Coisa| c.exato && c.objeto.as_dict().is_ok_and(|d| filtros(d, |o| self.seguir(o)).is_empty());
        self.coisas.values().filter(sem_filtro).count() + self.com_conta_certa().count()
    }

    fn com_conta_certa(&self) -> impl Iterator<Item = &[u8]> {
        self.coisas.values().filter_map(|c| {
            let (d, dados) = (c.objeto.as_dict().ok()?, c.dados.as_deref()?);
            let f = filtros(d, |o| self.seguir(o));
            (matches!(f.first(), Some((b"FlateDecode" | b"Fl", _))) && abrir(dados, &f[..1], 0).estado == Estado::Inteiro).then_some(dados)
        })
    }

    /// Algum conteúdo certo tem tantas quebras que, se elas fossem trocadas, ele não estaria certo.
    pub fn quebras_certas(&self) -> bool {
        let mut ha = 0;
        self.com_conta_certa().any(|dados| {
            ha += memchr::memchr_iter(b'\n', dados).count();
            ha >= 6
        })
    }

    /// Existia e não está mais lá. O que nenhum índice conhece nunca existiu, se há um índice em que se confia.
    pub fn perdido(&self, numero: u32, indice_inteiro: bool) -> bool {
        !self.coisas.contains_key(&numero) && (self.existiam.contains(&numero) || !indice_inteiro || !self.tem_indice)
    }

    /// Um número que ninguém usa, nem para apontar o que se perdeu.
    pub fn numero_livre(&self) -> u32 {
        fn maior(o: &Object) -> u32 {
            match o {
                Object::Reference((n, _)) => *n,
                Object::Array(v) => v.iter().map(maior).max().unwrap_or(0),
                Object::Dictionary(d) => d.iter().map(|(_, o)| maior(o)).max().unwrap_or(0),
                _ => 0,
            }
        }
        let apontado = self.coisas.values().map(|c| maior(&c.objeto)).filter(|n| *n <= MAIOR_NUMERO).max();
        self.coisas.keys().next_back().copied().max(self.existiam.iter().max().copied()).max(apontado).map_or(1, |n| n + 1)
    }

    pub fn por_nova(&mut self, numero: u32, objeto: Object, dados: Option<Vec<u8>>) {
        let primeiro = self.coisas.get(&numero).map_or(usize::MAX, |c| c.primeiro);
        self.coisas.insert(numero, Coisa { objeto, dados: dados.map(Cow::Owned), estrago: false, primeiro, curto: false, comprido: false, exato: false });
    }
}

/// O índice dos PDFs novos é ele mesmo um conteúdo apertado.
fn indice_moderno(d: &Dictionary, dados: &[u8]) -> (Vec<(u32, Lugar)>, bool) {
    let mut v = Vec::new();
    let inteiros = |c: &[u8]| -> Option<Vec<usize>> { d.get(c).ok()?.as_array().ok()?.iter().map(|o| o.as_i64().ok()?.try_into().ok()).collect() };
    let Some([a, b, c]) = inteiros(b"W").and_then(|w| <[usize; 3]>::try_from(w).ok()).filter(|w| w.iter().all(|n| *n <= 8)) else { return (v, false) };
    let aberto = abrir(dados, &filtros(d, Some), 64 << 20);
    let certo = matches!(aberto.estado, Estado::Inteiro | Estado::SemFim);
    let tamanho = d.get(b"Size").and_then(Object::as_i64).ok().and_then(|n| usize::try_from(n).ok()).unwrap_or(0);
    let trechos = inteiros(b"Index").filter(|v| v.len() % 2 == 0).unwrap_or_else(|| vec![0, tamanho]);
    let mut linhas = aberto.bytes.chunks_exact((a + b + c).max(1));
    for t in trechos.chunks_exact(2) {
        for n in 0..t[1].min(MAIOR_NUMERO as usize) {
            let Some(linha) = linhas.next() else { return (v, certo) };
            let campo = linha[a..a + b].iter().fold(0usize, |n, c| n << 8 | usize::from(*c));
            let lugar = match if a == 0 { 1 } else { linha[a - 1] } {
                1 => Lugar::Em(campo),
                2 => Lugar::NoPacote(campo.min(MAIOR_NUMERO as usize) as u32),
                _ => Lugar::Apagado,
            };
            v.push(((t[0].saturating_add(n)).min(MAIOR_NUMERO as usize) as u32, lugar));
        }
    }
    (v, certo)
}

pub fn e_do_tipo(o: &Object, tipo: &[u8]) -> bool {
    o.as_dict().is_ok_and(|d| d.get(b"Type").and_then(Object::as_name).is_ok_and(|n| n == tipo))
}

fn decifrar_fluxo(cifra: &EncryptionState, id: ObjectId, d: &Dictionary, bruto: &[u8]) -> (Dictionary, Vec<u8>) {
    let decifrar = |conteudo: Vec<u8>| {
        let mut o = Object::Stream(Stream { dict: d.clone(), content: conteudo, allows_compression: false, start_position: None });
        let certo = decrypt_object(cifra, id, &mut o).is_ok();
        let Object::Stream(s) = o else { unreachable!() };
        (certo, s)
    };
    let (certo, s) = decifrar(bruto.to_vec());
    if certo {
        return (s.dict, s.content);
    }
    // Cortado: na cifra de blocos, o fim não fecha mais. Com um fim emprestado, o que veio antes se decifra.
    let blocos = bruto.len() / 16 * 16;
    let mut fim = Object::Stream(Stream { dict: d.clone(), content: Vec::new(), allows_compression: false, start_position: None });
    let emprestou = encrypt_object(cifra, id, &mut fim).is_ok();
    let Object::Stream(fim) = fim else { unreachable!() };
    if !emprestou || blocos <= 16 {
        return (s.dict, Vec::new());
    }
    let (certo, mut s) = decifrar([&bruto[..blocos], &fim.content].concat());
    s.content.truncate(if certo { blocos - 16 } else { 0 });
    (s.dict, s.content)
}
