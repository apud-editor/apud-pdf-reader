//! O arquivo que passou por um programa que mexe nas quebras de linha. No texto isso não faz falta; no conteúdo apertado,
//! cada byte a mais ou a menos estraga o resto. O que se trocou no arquivo inteiro se destroca, e o que sobra de dúvida se
//! tira com a conta que cada conteúdo traz no fim.

use super::abrir::{abrir, filtros, Estado};
use lopdf::{Dictionary, Object};

/// Quantos bytes se podem abrir, no arquivo todo, à procura das quebras que faltam.
pub const PACIENCIA: usize = 1 << 30;
const POR_FLUXO: usize = 64 << 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Quebras {
    /// Não há nenhum CR+LF no arquivo: onde havia um, pode ter ficado só o LF.
    FaltaCr,
    /// Não há nenhum CR: cada LF pode ter sido um.
    EraCr,
}

/// O que as quebras de um arquivo contam dele.
pub fn olhar(b: &[u8]) -> (Option<Quebras>, Option<Vec<u8>>) {
    let (mut soltas, mut juntas) = (0usize, 0usize);
    for p in memchr::memchr_iter(b'\n', b) {
        if p > 0 && b[p - 1] == b'\r' { juntas += 1 } else { soltas += 1 }
    }
    match (soltas, juntas) {
        // Em bytes ao acaso há sempre algum LF sozinho. Se não há nenhum, alguém pôs um CR antes de todos.
        (0, 1..) => {
            let mut v = Vec::with_capacity(b.len() - juntas);
            let mut de = 0;
            for p in memchr::memchr_iter(b'\n', b) {
                v.extend_from_slice(&b[de..p - 1]);
                de = p;
            }
            v.extend_from_slice(&b[de..]);
            (None, Some(v))
        }
        (1.., 0) if memchr::memchr(b'\r', b).is_none() => {
            // Num arquivo pequeno, ou quase só de texto, pode não haver nenhum por acaso: conta-se quantos há dos vizinhos dele.
            let ha_todos = [11, 12, 15, 16].iter().all(|v| memchr::memchr_iter(*v, b).take(6).count() == 6);
            (ha_todos.then_some(Quebras::EraCr), None)
        }
        (1.., 0) => (Some(Quebras::FaltaCr), None),
        _ => (None, None),
    }
}

/// O conteúdo com as quebras de volta, se a conta fechar. `decifrar`: do que está no arquivo para o conteúdo apertado.
pub fn refazer(q: Quebras, bruto: &[u8], dito: Option<usize>, d: &Dictionary, decifrar: impl Fn(&[u8]) -> Vec<u8>, paciencia: &mut usize) -> Option<Vec<u8>> {
    let filtros = filtros(d, |o| Some(o).filter(|o| !matches!(o, Object::Reference(_))));
    if !matches!(filtros.first(), Some((b"FlateDecode" | b"Fl", _))) {
        return None;
    }
    let faltam = match q {
        Quebras::FaltaCr => dito?.checked_sub(bruto.len()).filter(|n| (1..=4).contains(n))?,
        Quebras::EraCr => 24,
    };
    let mut procura = Procura { q, folga: POR_FLUXO.min(*paciencia), abre: |b: &[u8]| {
        let dados = decifrar(b);
        let a = abrir(&dados, &filtros[..1], 0);
        (a.estado == Estado::Inteiro, a.ate)
    } };
    let (inteiro, ate) = (procura.abre)(bruto);
    if inteiro {
        return None;
    }
    let antes = procura.folga;
    let achado = procura.tentar(bruto, faltam, ate);
    *paciencia -= (antes - procura.folga).min(*paciencia);
    achado.map(|b| decifrar(&b))
}

struct Procura<F> {
    q: Quebras,
    folga: usize,
    abre: F,
}

impl<F: Fn(&[u8]) -> (bool, usize)> Procura<F> {
    /// O defeito aparece logo depois da quebra errada: começa pela mais perta dele e vai voltando.
    fn tentar(&mut self, b: &[u8], faltam: usize, ate: usize) -> Option<Vec<u8>> {
        let mut melhores: Vec<(usize, Vec<u8>)> = Vec::new();
        // Quem lê anda alguns bytes na frente; numa cifra de blocos, mais dezesseis.
        let fim = (ate + 40).min(b.len());
        for p in memchr::memrchr_iter(b'\n', &b[..fim]) {
            let novo = match self.q {
                Quebras::FaltaCr => [&b[..p], b"\r", &b[p..]].concat(),
                Quebras::EraCr => [&b[..p], b"\r", &b[p + 1..]].concat(),
            };
            let (inteiro, chegou) = (self.abre)(&novo);
            if inteiro && (faltam == 1 || self.q == Quebras::EraCr) {
                return Some(novo);
            }
            self.folga = self.folga.checked_sub(chegou + 1024)?;
            if faltam > 1 && chegou > ate + 8 {
                melhores.push((chegou, novo));
            }
        }
        melhores.sort_by_key(|(chegou, _)| std::cmp::Reverse(*chegou));
        melhores.into_iter().take(4).find_map(|(chegou, novo)| self.tentar(&novo, faltam - 1, chegou))
    }
}
