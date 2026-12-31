//! O que há num PDF, número por número, sem o índice: a versão mais nova de cada objeto, já decifrada, e o que se sabe que
//! existia e não está mais lá.

use super::abrir::{a_pular, abrir, abrir_ate_o_buraco, filtros, Estado, DESENHO_DEMAIS};
use super::achar::{separa, Achado, Leitor, Lugar, Varrido, MAIOR_NUMERO};
use super::colados::Parte;
use super::nomes;
use super::quebras::{self, Quebras};
use crate::falha::{Falha, Motivo};
use lopdf::encryption::{decrypt_object, encrypt_object};
use lopdf::{Dictionary, Document, EncryptionState, Object, ObjectId, Stream};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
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
    /// Houve uma versão mais nova, que se perdeu.
    pub antiga: bool,
}

#[derive(Default)]
pub struct Mapa<'a> {
    pub coisas: BTreeMap<u32, Coisa<'a>>,
    /// Do mais velho para o mais novo.
    pub finais: Vec<Dictionary>,
    /// Os números que um índice, ou um pacote cortado, diz que existiam.
    pub existiam: BTreeSet<u32>,
    pub tem_indice: bool,
    /// Depois do último final ainda há objetos: o arquivo mudou outra vez, e o que o dizia se perdeu.
    pub sem_final: bool,
    pub cifra: Option<EncryptionState>,
    pub identidade: Option<Object>,
    pub parou: bool,
    /// De algum objeto sobrou só o começo, ou só o fim.
    pub sumiram: bool,
    /// Um nome do que guarda a senha estava trocado, e voltou.
    pub trava_mudou: bool,
    /// O índice, ou o tamanho de um conteúdo, não diz o que há no arquivo. Aqui não falta nada, mas há leitores que confiam neles.
    pub desmentido: bool,
    /// Os objetos que o último índice diz que não existem mais.
    pub apagados: BTreeSet<u32>,
    /// O arquivo mudou depois de pronto.
    pub tem_mudanca: bool,
    /// De cada lista de páginas que mudou, as que a versão de antes tinha.
    pub listas_de_antes: BTreeMap<u32, Vec<u32>>,
    /// De quantos bytes é o arquivo.
    pub tamanho: usize,
    /// O que os pacotes de objetos ainda podem abrir, em bytes, e em pedaços.
    folga: usize,
    folga_de_pedacos: usize,
}

/// Quanto se abre, somados todos, dos índices e dos pacotes de objetos: um arquivo pequeno pode pedir muito mais do que cabe na
/// memória. Cada número de um pacote ocupa umas trinta vezes o que ocupava lá, por isso eles também se contam.
const INDICES_DEMAIS: usize = 32 << 20;
const PACOTES_DEMAIS: usize = 256 << 20;
const PEDACOS_DEMAIS: usize = 8_000_000;
const NUMEROS_DEMAIS: usize = 1_000_000;

impl<'a> Mapa<'a> {
    /// Os objetos da parte passam para cá: guardados duas vezes, os de um arquivo grande não cabem na memória.
    pub fn novo(b: &'a [u8], varrido: &mut Varrido, Parte { onde: parte, comeco }: Parte, senha: &str, quebras: Option<Quebras>) -> Result<Self, Falha> {
        let mut m = Self { parou: varrido.parou, tamanho: parte.len(), folga: PACOTES_DEMAIS, folga_de_pedacos: PEDACOS_DEMAIS, ..Self::default() };
        let emendado = dar_numeros(b, varrido, &parte, comeco);
        let mut indices: Vec<(usize, Indice)> = varrido.indices.iter().filter(|(l, _)| parte.contains(l)).map(|(l, v)| (*l, Indice::Antigo(v))).collect();
        let achados: Vec<&Achado> = varrido.achados.iter().filter(|a| parte.contains(&a.lugar)).collect();
        let mut finais: Vec<(usize, Dictionary)> = varrido.finais.iter().filter(|(i, _)| parte.contains(i)).cloned().collect();
        for a in achados.iter().filter(|a| e_do_tipo(&a.objeto, b"XRef")) {
            let Object::Dictionary(d) = &a.objeto else { continue };
            finais.push((a.lugar, d.clone()));
            if let Some(f) = &a.fluxo {
                indices.push((a.lugar, Indice::Moderno(d, &b[f.onde.clone()])));
            }
        }
        finais.sort_by_key(|(i, _)| *i);
        m.sem_final = finais.last().is_some_and(|(i, _)| achados.iter().any(|a| a.lugar > *i));
        indices.sort_by_key(|(i, _)| *i);
        let mut ditos: BTreeMap<u32, Lugar> = BTreeMap::new();
        let mut folga = INDICES_DEMAIS;
        for (_, i) in indices {
            match i {
                Indice::Antigo(v) => ditos.extend(v.iter().copied()),
                Indice::Moderno(d, dados) => m.desmentido |= !indice_moderno(d, dados, &mut ditos, &mut folga),
            }
        }
        m.desmentido |= emendado;
        m.tem_indice = !ditos.is_empty();
        m.existiam = ditos.iter().filter(|(_, l)| **l != Lugar::Apagado).map(|(n, _)| *n).collect();
        // O primeiro de todos não continua outro. Se ele se perdeu, os que há são de mudanças, menos num PDF feito para a internet.
        let para_a_web = || achados.iter().take(3).any(|a| a.objeto.as_dict().is_ok_and(|d| d.has(b"Linearized")));
        let primeiro_indice = finais.iter().find(|(_, d)| !d.has(b"Prev")).map(|(i, _)| *i).or_else(|| (!finais.is_empty() && !para_a_web()).then_some(parte.start));
        m.tem_mudanca = finais.iter().filter(|(_, d)| d.has(b"Prev")).count() > usize::from(para_a_web());
        m.finais = finais.into_iter().map(|(_, d)| d).collect();
        m.identidade = m.finais.iter().rev().find_map(|d| d.get(b"ID").ok()).cloned();
        let trava = m.destravar(&achados, senha)?;
        let mut paciencia = quebras::PACIENCIA;

        let mut pacotes = Vec::new();
        // De onde veio cada um, para um pacote antigo não passar na frente de um objeto novo.
        let mut lugares: BTreeMap<u32, usize> = BTreeMap::new();
        let achados: Vec<(u32, usize)> = achados.iter().map(|a| (a.numero, a.lugar)).collect();
        for a in varrido.achados.iter_mut().filter(|a| parte.contains(&a.lugar)) {
            if e_do_tipo(&a.objeto, b"XRef") {
                continue;
            }
            let id = (a.numero, a.geracao);
            let bruto = a.fluxo.as_ref().map(|f| &b[f.onde.clone()]);
            let (decifrado, mut dados) = m.decifrar(id, &a.objeto, bruto, trava == Some(a.numero));
            if let (Some(q), Some(bruto), Some(f), Object::Dictionary(d)) = (quebras, bruto, &a.fluxo, &a.objeto) {
                let abre = |bruto: &[u8]| m.decifrar(id, &a.objeto, Some(bruto), false).1.unwrap_or_default().into_owned();
                if let Some(b) = quebras::refazer(q, bruto, f.dito, d, abre, &mut paciencia) {
                    dados = Some(Cow::Owned(b));
                }
            }
            let objeto = decifrado.unwrap_or_else(|| std::mem::replace(&mut a.objeto, Object::Null));
            if let (Some(tudo), Object::Dictionary(d)) = (&mut dados, &objeto) {
                let pula = if matches!(filtros(d, Some).first(), Some((b"FlateDecode" | b"Fl", _))) { a_pular(tudo) } else { 0 };
                if pula > 0 {
                    *tudo = Cow::Owned(tudo[pula..].to_vec());
                }
            }
            let sem_fim = a.fluxo.as_ref().is_some_and(|f| f.onde.end == b.len() || f.onde.end == parte.end);
            let (tem, dito) = a.fluxo.as_ref().map_or((0, None), |f| (f.onde.len(), f.dito));
            let coisa = Coisa {
                objeto,
                dados,
                estrago: a.estrago || sem_fim,
                primeiro: a.lugar,
                curto: dito.is_some_and(|n| n > tem + 2),
                comprido: dito.is_some_and(|n| tem > n + 2 && tem - n > bruto.map_or(0, |b| memchr::memmem::find_iter(b, b"\r\n").count())),
                exato: a.fluxo.as_ref().is_some_and(|f| dito == Some(tem) && (quebras.is_none() || b.get(f.onde.end).is_some_and(|c| separa(*c)))),
                antiga: false,
            };
            m.desmentido |= coisa.curto || coisa.comprido;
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
                (velha.estrago, velha.antiga) = (true, true);
            }
        }
        let sem_cabeca = || varrido.sem_cabeca.iter().filter(|l| parte.contains(l));
        m.sumiram = varrido.sumidos.iter().any(|(_, l)| parte.contains(l)) || sem_cabeca().next().is_some();
        // O que vem depois do primeiro índice de todos é uma mudança.
        m.sem_final |= primeiro_indice.is_some_and(|i| sem_cabeca().any(|l| *l > i));
        m.versoes_velhas(b, &ditos, &lugares, &achados, comeco);
        Ok(m)
    }

    fn por(&mut self, numero: u32, lugar: usize, mut nova: Coisa<'a>, lugares: &mut BTreeMap<u32, usize>) {
        if let Some(velha) = self.coisas.get_mut(&numero) {
            nova.primeiro = velha.primeiro.min(nova.primeiro);
            // Da versão nova sobrou um pedaço, e a de antes está inteira: vale ela, e fica dito que não é a última.
            if nova.estrago && !velha.estrago || lugares[&numero] > lugar {
                velha.primeiro = nova.primeiro;
                let perdida = nova.estrago && lugares[&numero] < lugar;
                velha.estrago |= perdida;
                velha.antiga |= perdida;
                return;
            }
        }
        lugares.insert(numero, lugar);
        if let Some(velha) = self.coisas.insert(numero, nova) {
            self.lembrar(numero, &velha.objeto);
        }
    }

    /// `velha`: o que já não vale.
    fn lembrar(&mut self, numero: u32, velha: &Object) {
        if let Some(lista) = velha.as_dict().ok().filter(|_| e_do_tipo(velha, b"Pages")).and_then(|d| d.get(b"Kids").ok()?.as_array().ok()) {
            self.listas_de_antes.insert(numero, lista.iter().filter_map(|o| o.as_reference().ok()).map(|r| r.0).collect());
        }
    }

    /// De um objeto que mudou, pode ter ficado só a versão antiga. Um índice em que se confia diz onde estava a nova.
    fn versoes_velhas(&mut self, b: &[u8], ditos: &BTreeMap<u32, Lugar>, lugares: &BTreeMap<u32, usize>, achados: &[(u32, usize)], comeco: usize) {
        // Onde um índice pode apontar: o objeto, ou o espaço antes dele.
        let todos: BTreeSet<&(u32, usize)> = achados.iter().collect();
        let aponta = |n: u32, i: usize| {
            let i = i.saturating_add(comeco);
            todos.contains(&(n, i + b.get(i..).unwrap_or(&[]).iter().take(64).take_while(|c| separa(**c)).count()))
        };
        self.desmentido |= ditos.iter().any(|(n, l)| matches!(l, Lugar::Em(i) if lugares.contains_key(n) && !aponta(*n, *i)));
        self.apagados = ditos.iter().filter(|(_, l)| **l == Lugar::Apagado).map(|(n, _)| *n).collect();
        let certo = |n: &u32, l: &Lugar| match (l, lugares.get(n)) {
            (Lugar::Em(i), Some(a)) => i.saturating_add(comeco) == *a,
            _ => false,
        };
        let certos = ditos.iter().filter(|(n, l)| certo(n, l)).count();
        let soltos = ditos.iter().filter(|(n, l)| matches!(l, Lugar::Em(_)) && lugares.contains_key(n)).count();
        // Além do objeto que vem depois do que se achou: um índice que erra por pouco não prova nada.
        let alem = |i: usize, a: usize| achados.get(achados.partition_point(|l| l.1 <= a)).is_none_or(|depois| i >= depois.1);
        let adiante = |i: usize, a: usize| i > a && alem(i, a);
        let sem_erro = certos >= 2 && ditos.iter().all(|(n, l)| certo(n, l) || !matches!((l, lugares.get(n)), (Lugar::Em(i), Some(a)) if !adiante(i.saturating_add(comeco), *a)));
        for (n, l) in ditos {
            let mais_nova = match l {
                Lugar::Apagado => false,
                Lugar::Em(i) => (certos * 2 > soltos || sem_erro) && lugares.get(n).is_some_and(|a| adiante(i.saturating_add(comeco), *a)),
                Lugar::NoPacote(p) => lugares.get(p).is_none_or(|p| lugares.get(n).is_some_and(|a| p > a)),
            };
            if let Some(velha) = self.coisas.get_mut(n).filter(|_| mais_nova) {
                (velha.estrago, velha.antiga) = (true, true);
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
        let mut trava = match (com_trava, achado) {
            (Some(o @ Object::Dictionary(_)), _) => o.clone(),
            (_, Some(a)) => a.objeto.clone(),
            (Some(_), None) => return Err(Falha::nova(Motivo::Estragado, "a trava da senha se perdeu")),
            (None, None) => return Ok(None),
        };
        self.trava_mudou = trava.as_dict_mut().is_ok_and(|d| nomes::trava(self, d));
        // Até a cifra de 128 bits, a chave sai também do número do documento, que está no final do arquivo.
        let sem_numero = self.identidade.is_none() && trava.as_dict().is_ok_and(|d| d.get(b"R").and_then(Object::as_i64).is_ok_and(|r| r < 5));
        let torta = !completa(&trava) || trava.as_dict().is_ok_and(trava_torta);
        let furada = achado.is_some_and(|a| a.estrago) || torta || sem_numero;
        let mut doc = Document::new();
        doc.objects.insert((1, 0), trava);
        doc.trailer.set("Encrypt", (1, 0));
        doc.trailer.set("ID", self.identidade.clone().unwrap_or_else(|| Object::Array(vec![Object::string_literal(""), Object::string_literal("")])));
        let abre = |senha: &str| EncryptionState::decode(&doc, senha);
        self.cifra = Some(abre(senha).or_else(|e| if senha.is_empty() { Err(e) } else { abre("") }).map_err(|_| {
            let motivo = if furada { Motivo::Estragado } else if senha.is_empty() { Motivo::PedeSenha } else { Motivo::SenhaErrada };
            Falha::nova(motivo, if torta { TRAVA_TORTA } else { "a senha não abre" })
        })?);
        Ok(achado.map(|a| a.numero))
    }

    /// O objeto, quando ele muda, e o conteúdo dele.
    fn decifrar<'b>(&self, id: ObjectId, objeto: &Object, bruto: Option<&'b [u8]>, e_a_trava: bool) -> (Option<Object>, Option<Cow<'b, [u8]>>) {
        let Some(cifra) = self.cifra.as_ref().filter(|_| !e_a_trava) else {
            return (None, bruto.map(Cow::Borrowed));
        };
        match (objeto, bruto) {
            (Object::Dictionary(d), Some(b)) => {
                let (d, dados) = decifrar_fluxo(cifra, id, d, b);
                (Some(Object::Dictionary(d)), Some(Cow::Owned(dados)))
            }
            _ => {
                let mut o = objeto.clone();
                // Um texto que não se decifra fica como está: não é por ele que a página deixa de sair.
                let _ = decrypt_object(cifra, id, &mut o);
                (Some(o), None)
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
        let filtros = filtros(d, |o| self.seguir(o));
        let aberto = abrir_ate_o_buraco(dados, &filtros, self.folga);
        let estado = aberto.com_o_tamanho(*exato, dados.len(), &filtros);
        let coube = aberto.bytes.len() < self.folga;
        self.folga -= aberto.bytes.len();
        let b = aberto.bytes;
        let n = |c: &[u8]| usize::try_from(self.seguir(d.get(c).ok()?)?.as_i64().ok()?).ok();
        let certo = (estado == Estado::Inteiro || estado == Estado::SemFim && *exato) && !estrago && coube;
        // Algum byte mudou, e não se sabe em qual deles.
        let duvida = estado == Estado::ContaErrada && !exato;
        // Sem o tamanho do começo, ele acaba onde deixam de vir números.
        let primeiro = n(b"First").unwrap_or_else(|| b.iter().position(|c| !c.is_ascii_digit() && !separa(*c)).unwrap_or(b.len()));
        let quantos = n(b"N").unwrap_or(usize::MAX).min(NUMEROS_DEMAIS);
        let cabeca = &b[..primeiro.min(b.len())];
        let ditos: Vec<usize> = cabeca.split(|c| separa(*c)).filter(|p| !p.is_empty()).map_while(|p| std::str::from_utf8(p).ok()?.parse().ok()).take(quantos.saturating_mul(2)).collect();
        let pares: Vec<(u32, usize)> = ditos.chunks_exact(2).filter(|p| (1..=MAIOR_NUMERO as usize).contains(&p[0])).map(|p| (p[0] as u32, primeiro.saturating_add(p[1]))).collect();
        let mut novas = Vec::new();
        let mut folga = self.folga_de_pedacos;
        for (i, &(numero, de)) in pares.iter().enumerate() {
            let ate = pares.get(i + 1).map_or(b.len(), |p| p.1);
            // Num pacote cortado, o último pode ter ficado pela metade.
            if de >= b.len() || (!certo && ate >= b.len()) || ate < de || folga == 0 {
                self.existiam.insert(numero);
                continue;
            }
            let mut l = Leitor::novo(&b[..ate.min(b.len())], de, folga.min(1_000_000));
            let objeto = l.inteiro();
            folga = folga.saturating_sub(l.gasto.max(1));
            if let Some(objeto) = objeto {
                novas.push((numero, Coisa { objeto, dados: None, estrago: l.estrago || duvida, primeiro: lugar.saturating_add(i), curto: false, comprido: false, exato: false, antiga: false }));
            }
        }
        (self.folga_de_pedacos, self.parou) = (folga, self.parou || folga == 0 || !coube);
        for (numero, coisa) in novas {
            if lugares.get(&numero).is_some_and(|l| *l > lugar) {
                self.lembrar(numero, &coisa.objeto);
            } else {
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
        self.comeco(numero, DESENHO_DEMAIS)
    }

    pub fn comeco(&self, numero: u32, ate: usize) -> Option<Vec<u8>> {
        let c = self.coisas.get(&numero)?;
        Some(abrir(c.dados.as_deref()?, &filtros(c.objeto.as_dict().ok()?, |o| self.seguir(o)), ate).bytes)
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
        self.coisas.insert(numero, Coisa { objeto, dados: dados.map(Cow::Owned), estrago: false, primeiro, curto: false, comprido: false, exato: false, antiga: false });
    }
}

/// Num arquivo malfeito, os índices abertos podem não caber na memória. O PDFium os abre todos.
pub fn indices_cabem(b: &[u8], varrido: &Varrido) -> bool {
    let mut folga = INDICES_DEMAIS;
    varrido.achados.iter().filter(|a| e_do_tipo(&a.objeto, b"XRef")).all(|a| {
        if let (Object::Dictionary(d), Some(f)) = (&a.objeto, &a.fluxo) {
            folga -= abrir(&b[f.onde.clone()], &filtros(d, Some), folga).bytes.len();
        }
        folga > 0
    })
}

enum Indice<'o> {
    Antigo(&'o [(u32, Lugar)]),
    Moderno(&'o Dictionary, &'o [u8]),
}

/// Um objeto que perdeu o número, ou que está com o de outro: o índice diz de quem é aquele lugar. Devolve se havia algum com
/// o começo estragado.
fn dar_numeros(b: &[u8], varrido: &mut Varrido, parte: &Range<usize>, comeco: usize) -> bool {
    let mut donos: BTreeSet<(usize, u32)> = BTreeSet::new();
    let mut folga = INDICES_DEMAIS;
    let mut raiz = varrido.finais.iter().rev().filter(|(i, _)| parte.contains(i)).find_map(|(_, d)| d.get(b"Root").ok()?.as_reference().ok()).map(|r| r.0);
    let mut guarda = |ditos: &mut dyn Iterator<Item = (u32, Lugar)>| ditos.for_each(|(n, l)| if let Lugar::Em(i) = l { donos.insert((i.saturating_add(comeco), n)); });
    varrido.indices.iter().filter(|(l, _)| parte.contains(l)).for_each(|(_, v)| guarda(&mut v.iter().copied()));
    let daqui = |a: &Achado| parte.contains(&a.lugar);
    for a in varrido.achados.iter().filter(|a| daqui(a) && e_do_tipo(&a.objeto, b"XRef")) {
        if let (Object::Dictionary(d), Some(f)) = (&a.objeto, &a.fluxo) {
            let mut ditos = BTreeMap::new();
            raiz = d.get(b"Root").and_then(Object::as_reference).map_or(raiz, |r| Some(r.0));
            indice_moderno(d, &b[f.onde.clone()], &mut ditos, &mut folga);
            guarda(&mut ditos.into_iter());
        }
    }
    let achados = || varrido.achados.iter().filter(|a| daqui(a));
    let do_lugar = |de: usize, ate: usize| donos.range((de, 0)..=(ate, u32::MAX)).next().copied();
    let certos = achados().filter(|a| donos.contains(&(a.lugar, a.numero))).count();
    let errados = achados().filter(|a| !donos.contains(&(a.lugar, a.numero)) && do_lugar(a.lugar, a.lugar).is_some()).count();
    let mut ha: BTreeSet<u32> = achados().map(|a| a.numero).collect();
    let mut emendado = false;
    for i in 0..varrido.achados.len() {
        let a = &varrido.achados[i];
        if !daqui(a) {
            continue;
        }
        let perto = if a.numero > 0 { 0 } else { 32 };
        let certo = donos.contains(&(a.lugar, a.numero));
        let dono = do_lugar(a.lugar, a.lugar + perto).filter(|_| !certo && certos > errados.max(1));
        let (lugar, numero) = match dono {
            Some((onde, n)) if a.numero == 0 || !ha.contains(&n) => (onde, n),
            None if a.numero == 0 && e_do_tipo(&a.objeto, b"Catalog") => (a.lugar, raiz.filter(|n| !ha.contains(n)).unwrap_or(0)),
            _ => (a.lugar, a.numero),
        };
        emendado |= a.emendado || numero != a.numero;
        ha.insert(numero);
        (varrido.achados[i].lugar, varrido.achados[i].numero) = (lugar, numero);
        if numero == 0 {
            varrido.sem_cabeca.push(varrido.achados[i].lugar);
        }
    }
    varrido.achados.retain(|a| a.numero > 0 || !parte.contains(&a.lugar));
    emendado
}

/// O índice dos PDFs novos é ele mesmo um conteúdo apertado. Devolve se ele está certo. `folga`: quanto ainda se pode abrir.
pub fn indice_moderno(d: &Dictionary, dados: &[u8], ditos: &mut BTreeMap<u32, Lugar>, folga: &mut usize) -> bool {
    let inteiros = |c: &[u8]| -> Option<Vec<usize>> { d.get(c).ok()?.as_array().ok()?.iter().map(|o| o.as_i64().ok()?.try_into().ok()).collect() };
    let Some([a, b, c]) = inteiros(b"W").and_then(|w| <[usize; 3]>::try_from(w).ok()).filter(|w| w.iter().all(|n| *n <= 8) && *folga > 0) else { return false };
    let aberto = abrir(dados, &filtros(d, Some), *folga);
    *folga -= aberto.bytes.len();
    let certo = matches!(aberto.estado, Estado::Inteiro | Estado::SemFim) && *folga > 0;
    let tamanho = d.get(b"Size").and_then(Object::as_i64).ok().and_then(|n| usize::try_from(n).ok()).unwrap_or(0);
    let trechos = inteiros(b"Index").filter(|v| v.len() % 2 == 0).unwrap_or_else(|| vec![0, tamanho]);
    let mut linhas = aberto.bytes.chunks_exact((a + b + c).max(1));
    for t in trechos.chunks_exact(2) {
        for n in 0..t[1].min(MAIOR_NUMERO as usize) {
            let Some(linha) = linhas.next() else { return certo };
            let campo = linha[a..a + b].iter().fold(0usize, |n, c| n << 8 | usize::from(*c));
            let lugar = match if a == 0 { 1 } else { linha[a - 1] } {
                1 => Lugar::Em(campo),
                2 => Lugar::NoPacote(campo.min(MAIOR_NUMERO as usize) as u32),
                _ => Lugar::Apagado,
            };
            ditos.insert((t[0].saturating_add(n)).min(MAIOR_NUMERO as usize) as u32, lugar);
        }
    }
    certo
}

/// O que diz de um arquivo cuja senha não se pode conferir.
pub const TRAVA_TORTA: &str = "o que guarda a senha se estragou";

/// Cada versão da trava tem um jeito, e nenhuma cabe em menos que isto.
fn trava_torta(d: &Dictionary) -> bool {
    let numero = |chave: &[u8]| d.get(chave).and_then(Object::as_i64).unwrap_or(0);
    let tamanho = |chave: &[u8]| d.get(chave).and_then(Object::as_str).map_or(0, <[u8]>::len);
    let (v, r) = (numero(b"V"), numero(b"R"));
    let menor = if r >= 5 { 48 } else { 32 };
    !(1..=5).contains(&v) || !(2..=6).contains(&r) || (v == 5) != (r >= 5) || (v == 4) != (r == 4) || tamanho(b"O") < menor || tamanho(b"U") < menor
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
