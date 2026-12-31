//! Achar os objetos de um PDF sem confiar no índice dele: o arquivo se lê do começo ao fim, e se entende o que ainda está
//! lá. Um objeto lido pela metade fica marcado, para a página que o usa não passar por inteira.

use lopdf::{Dictionary, Object, StringFormat};
use memchr::memmem::{self, Finder};
use std::collections::BTreeMap;
use std::ops::Range;

/// Um arquivo feito de colchetes e zeros viraria uma montanha na memória.
const PEDACOS_DEMAIS: usize = 12_000_000;
const FUNDO: usize = 48;
const TEXTO_COMPRIDO: usize = 1 << 20;
const COMECOS_DEMAIS: usize = 1000;
/// Zeros seguidos que ninguém escreve de propósito no meio de um objeto: ali o disco falhou.
const BURACO: usize = 2;
/// O maior número de objeto que o formato permite.
pub const MAIOR_NUMERO: u32 = 8_388_607;

/// Um objeto, no lugar do arquivo em que ele estava.
#[derive(Debug)]
pub struct Achado {
    pub numero: u32,
    pub geracao: u16,
    pub lugar: usize,
    pub objeto: Object,
    /// Onde estão os bytes, se ele é um fluxo.
    pub fluxo: Option<Fluxo>,
    /// Faltou um pedaço dele.
    pub estrago: bool,
    /// O começo dele ("12 0 obj") tem um defeito. Se nem o número se lê, ele é zero.
    pub emendado: bool,
}

#[derive(Debug, Clone)]
pub struct Fluxo {
    pub onde: Range<usize>,
    /// Quantos bytes ele diz que tem.
    pub dito: Option<usize>,
}

/// Onde um índice diz que um objeto está.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lugar {
    Apagado,
    Em(usize),
    NoPacote(u32),
}

#[derive(Debug, Default)]
pub struct Varrido {
    pub achados: Vec<Achado>,
    /// Os que têm o começo ("12 0 obj") e mais nada que se leia, e onde.
    pub sumidos: Vec<(u32, usize)>,
    /// Os finais do arquivo ("trailer"), na ordem.
    pub finais: Vec<(usize, Dictionary)>,
    /// Onde há um "%PDF-" fora do conteúdo dos objetos.
    pub comecos: Vec<usize>,
    /// O que dizem os índices antigos ainda legíveis: onde está cada um deles, e o lugar de cada objeto.
    pub indices: Vec<(usize, Vec<(u32, Lugar)>)>,
    /// Onde acaba um objeto que não se sabe qual é: o começo dele se perdeu.
    pub sem_cabeca: Vec<usize>,
    /// Os índices com uma linha que não se lê.
    pub tortos: Vec<usize>,
    /// O arquivo é grande ou retorcido demais, e não se leu até o fim.
    pub parou: bool,
}

pub const fn separa(b: u8) -> bool {
    matches!(b, 0 | b'\t' | b'\n' | 12 | b'\r' | b' ')
}

const fn delimita(b: u8) -> bool {
    matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

pub fn varrer(b: &[u8]) -> Varrido {
    let mut v = Varrido::default();
    let obj = Finder::new(b"obj");
    let numeros = numeros_soltos(b, &obj);
    // Onde começa outro PDF: o que um corte deixou aberto acaba ali, e não o engole.
    let algarismo = |i: usize| b.get(i).is_some_and(u8::is_ascii_digit);
    let capas: Vec<usize> = memmem::find_iter(b, b"%PDF-").filter(|p| algarismo(p + 5) && b.get(p + 6) == Some(&b'.') && algarismo(p + 7)).collect();
    let (mut i, mut gasto) = (0, 0);
    let mut fim_marcado = 0;
    let mut no_ultimo = false;
    // Onde acabou o último objeto.
    let mut vao = 0;
    while let Some(p) = b.get(i..).and_then(|b| obj.find(b)).map(|p| p + i) {
        let fecha = p >= i + 3 && b[..p].ends_with(b"end");
        let sobra = || b[i..p - 3].iter().find(|c| !separa(**c)).is_some_and(|c| *c != b'%');
        let certa = cabeca(b, p).map(|c| (c, p + 3));
        let emendado = certa.is_none();
        let Some((cabeca, corpo)) = certa.or_else(|| if fecha && !no_ultimo { cabeca_ruim(b, vao..p - 3) } else { None }) else {
            if fecha {
                match v.achados.last_mut().filter(|_| no_ultimo) {
                    Some(a) => a.estrago |= sobra(),
                    None if sobra() => v.sem_cabeca.push(p),
                    None => {}
                }
                (no_ultimo, vao) = (false, p + 3);
            }
            gasto += entre_objetos(b, i..p + 3, &mut v);
            i = p + 3;
            continue;
        };
        if cabeca.furada {
            // O "obj" depois do buraco já é o de outro, que perdeu o número.
            v.sumidos.push((cabeca.numero, cabeca.lugar));
            i = p + 3;
            continue;
        }
        // Um objeto que é só um número pode ter lido como dele o número do seguinte.
        gasto += entre_objetos(b, i.min(cabeca.lugar)..cabeca.lugar, &mut v);
        let ate_a_capa = &b[..capas.get(capas.partition_point(|c| *c <= p)).copied().unwrap_or(b.len())];
        let mut l = Leitor::novo(ate_a_capa, corpo, PEDACOS_DEMAIS.saturating_sub(gasto));
        let objeto = l.inteiro();
        gasto += l.gasto;
        if gasto >= PEDACOS_DEMAIS || v.achados.len() > MAIOR_NUMERO as usize {
            v.parou = true;
            return v;
        }
        i = l.i.max(corpo);
        (no_ultimo, vao) = (false, i);
        let Some(objeto) = objeto else {
            if cabeca.numero > 0 { v.sumidos.push((cabeca.numero, cabeca.lugar)) } else { v.sem_cabeca.push(cabeca.lugar) }
            continue;
        };
        let mut achado = Achado { numero: cabeca.numero, geracao: cabeca.geracao, lugar: cabeca.lugar, objeto, fluxo: None, estrago: l.estrago, emendado };
        if let Object::Dictionary(d) = &achado.objeto {
            if let Some(onde) = comeco_do_fluxo(ate_a_capa, i) {
                let dito = match d.get(b"Length") {
                    Ok(Object::Integer(n)) => usize::try_from(*n).ok(),
                    Ok(Object::Reference((n, _))) => numeros.get(n).copied(),
                    _ => None,
                };
                let (fluxo, depois) = fluxo(b, ate_a_capa.len(), onde, dito, &mut fim_marcado);
                (achado.fluxo, i, vao) = (Some(fluxo), depois, depois);
            } else {
                // Tinha conteúdo, e o começo dele se perdeu.
                achado.estrago |= d.has(b"Length") && !segue(b, i, b"endobj");
            }
        }
        achado.estrago |= matches!(achado.objeto, Object::Integer(_) | Object::Real(_)) && b[i.min(b.len())..].starts_with(&[0; BURACO]);
        // O número que encosta num buraco pode ter perdido o primeiro algarismo.
        if !cabeca.encosta_no_buraco {
            v.achados.push(achado);
            no_ultimo = true;
        }
    }
    entre_objetos(b, i.min(b.len())..b.len(), &mut v);
    v
}

struct Cabeca {
    numero: u32,
    geracao: u16,
    lugar: usize,
    encosta_no_buraco: bool,
    /// Há um buraco no meio dela.
    furada: bool,
}

/// "12 0 obj": os dois números antes da palavra que está em `p`.
fn cabeca(b: &[u8], p: usize) -> Option<Cabeca> {
    let numero_antes = |fim: usize, maximo: usize| {
        let sem_espaco = b[..fim].iter().rposition(|c| !separa(*c))? + 1;
        let quantos = b[..sem_espaco].iter().rev().take(maximo + 1).take_while(|c| c.is_ascii_digit()).count();
        let de = sem_espaco - quantos;
        let n = (1..=maximo).contains(&quantos).then(|| std::str::from_utf8(&b[de..sem_espaco]).ok()?.parse::<u32>().ok())??;
        Some((n, de, sem_espaco < fim))
    };
    let (geracao, de, _) = numero_antes(p, 5)?;
    let (numero, lugar, separado) = numero_antes(de, 10)?;
    // Sem o número, o que está antes pode ser o fim de "%PDF-1.7".
    let certo = separado && numero > 0 && numero <= MAIOR_NUMERO && !b[..lugar].ends_with(b".");
    let furada = b[lugar..p].windows(BURACO).any(|z| z.iter().all(|c| *c == 0));
    certo.then(|| Cabeca { furada, numero, geracao: geracao.min(65_535) as u16, lugar, encosta_no_buraco: lugar >= BURACO && b[lugar - BURACO..lugar].iter().all(|c| *c == 0) })
}

/// Quase "12 0 obj": uma letra se trocou, ou se perdeu, no começo de um objeto que tem o fim. E onde está o que vem depois.
fn cabeca_ruim(b: &[u8], onde: Range<usize>) -> Option<(Cabeca, usize)> {
    let corpo = onde.start + b.get(onde.clone())?.windows(2).position(|c| c == b"<<" || c[0] == b'[')?;
    let de = onde.start.max(corpo.saturating_sub(32));
    let palavras: Vec<&[u8]> = b[de..corpo].split(|c| separa(*c)).filter(|p| !p.is_empty()).collect();
    let (ultima, antes) = palavras.split_last()?;
    let numeros = &antes[antes.len().saturating_sub(2)..];
    let lugar = numeros.first().unwrap_or(ultima).as_ptr() as usize - b.as_ptr() as usize;
    let letras = ultima.iter().filter(|c| b"obj".contains(c)).count();
    if letras < 2 || ultima.len() > 4 {
        return None;
    }
    let numero = |p: &[u8]| std::str::from_utf8(p).ok()?.parse::<u32>().ok();
    let (n, g) = match numeros[..] {
        [n, g] => (numero(n).filter(|n| *n <= MAIOR_NUMERO).unwrap_or(0), numero(g).unwrap_or(0)),
        _ => (0, 0),
    };
    // Sem o número, também não se sabe onde ele começava.
    let lugar = if n == 0 { de } else { lugar };
    Some((Cabeca { numero: n, geracao: g.min(65_535) as u16, lugar, encosta_no_buraco: false, furada: false }, corpo))
}

/// Os objetos que são só um número: há fluxos que dizem ali o tamanho deles.
fn numeros_soltos(b: &[u8], obj: &Finder) -> BTreeMap<u32, usize> {
    let mut v = BTreeMap::new();
    for p in obj.find_iter(b) {
        let resto = &b[p + 3..(p + 40).min(b.len())];
        let Some(de) = resto.iter().position(|c| !separa(*c)) else { continue };
        let quantos = resto[de..].iter().take_while(|c| c.is_ascii_digit()).count();
        let depois = resto[de + quantos..].iter().position(|c| !separa(*c)).map_or(&[][..], |i| &resto[de + quantos + i..]);
        if quantos == 0 || !depois.starts_with(b"endo") {
            continue;
        }
        if let (Some(c), Some(n)) = (cabeca(b, p), std::str::from_utf8(&resto[de..de + quantos]).ok().and_then(|n| n.parse().ok())) {
            v.insert(c.numero, n);
        }
    }
    v
}

fn segue(b: &[u8], i: usize, que: &[u8]) -> bool {
    b[i.min(b.len())..].iter().position(|c| !separa(*c)).is_some_and(|p| b[i + p..].starts_with(que))
}

/// Depois de um dicionário, se vem "stream", onde começam os bytes.
fn comeco_do_fluxo(b: &[u8], mut i: usize) -> Option<usize> {
    i += b.get(i..)?.iter().position(|c| !separa(*c))?;
    if b[i] == b'%' {
        i = Leitor::novo(b, i, 0).depois_do_vazio();
    }
    if !b[i..].starts_with(b"stream") {
        return None;
    }
    i += 6;
    // Há quem deixe um espaço antes da quebra de linha.
    let espacos = b[i..].iter().take_while(|c| **c == b' ').count();
    if matches!(b.get(i + espacos), Some(b'\r' | b'\n')) {
        i += espacos;
    }
    match (b.get(i), b.get(i + 1)) {
        (Some(b'\r'), Some(b'\n')) => i += 2,
        (Some(b'\r' | b'\n'), _) => i += 1,
        _ => {}
    }
    Some(i)
}

/// O fluxo que começa em `de`, e onde o arquivo continua depois dele. `capa`: onde começa outro PDF, ou o fim do arquivo. Um
/// PDF anexado sem apertar também tem uma, e aí vale o tamanho dito. `marcado`: o último "endstream" que se procurou.
fn fluxo(b: &[u8], capa: usize, de: usize, dito: Option<usize>, marcado: &mut usize) -> (Fluxo, usize) {
    let fecha = |i: usize| {
        let resto = b.get(i..)?;
        let anda = resto.iter().take(4).take_while(|c| separa(**c)).count();
        resto[anda..].starts_with(b"endstream").then_some(i + anda + 9)
    };
    if let Some((ate, depois)) = dito.and_then(|n| de.checked_add(n)).and_then(|ate| Some((ate, fecha(ate)?))) {
        return (Fluxo { onde: de..ate, dito }, depois);
    }
    // O tamanho não bate: vai até o fim marcado, ou até o próximo objeto, se o fim se perdeu.
    if *marcado < de {
        *marcado = memmem::find(&b[de..], b"endstream").map_or(b.len(), |p| p + de);
    }
    let b = &b[..capa];
    let marcado = (*marcado).min(capa);
    let mut proximo = None;
    for p in memmem::find_iter(&b[de..marcado], b"obj") {
        let p = p + de;
        if let Some(c) = cabeca(b, p).filter(|c| c.lugar > de && separa(b[c.lugar - 1])) {
            proximo = Some(c.lugar);
            break;
        }
        // O fim do objeto ficou, e o do fluxo não.
        if p >= de + 3 && b[..p].ends_with(b"end") && b.get(p + 3).is_none_or(|c| separa(*c)) && separa(b[p - 4]) {
            proximo = Some(p - 3);
            break;
        }
    }
    if marcado == b.len() {
        // O fluxo não acaba, e o índice que vem depois dele não é conteúdo.
        let ate = proximo.unwrap_or(marcado);
        let e_indice = |p: &usize| separa(b[p - 1]) && b.get(p + 4).is_some_and(|c| separa(*c)) || b[..*p].ends_with(b"start");
        let indice = memmem::find_iter(&b[de..ate], b"xref").map(|p| p + de).filter(|p| *p > de).find(e_indice);
        proximo = indice.map(|p| if b[..p].ends_with(b"start") { p - 5 } else { p }).or(proximo);
    }
    let (mut ate, depois) = match proximo {
        Some(p) => (p, p),
        None => (marcado, (marcado + 9).min(b.len())),
    };
    if ate < b.len() {
        // A quebra de linha antes do fim não é do conteúdo.
        ate -= usize::from(ate > de && b[ate - 1] == b'\n');
        ate -= usize::from(ate > de && b[ate - 1] == b'\r');
    }
    (Fluxo { onde: de..ate, dito }, depois)
}

/// O que há fora dos objetos: começos, finais e índices. Devolve quanto isso custou.
fn entre_objetos(b: &[u8], onde: Range<usize>, v: &mut Varrido) -> usize {
    let trecho = &b[onde.clone()];
    let mut gasto = 0;
    if trecho.len() < 5 {
        return gasto;
    }
    v.comecos.extend(memmem::find_iter(trecho, b"%PDF-").map(|p| p + onde.start).take(COMECOS_DEMAIS.saturating_sub(v.comecos.len())));
    for p in memmem::find_iter(trecho, b"trailer") {
        let mut l = Leitor::novo(b, onde.start + p + 7, 100_000);
        gasto += 100;
        if let Some(Object::Dictionary(d)) = l.inteiro() {
            v.finais.push((onde.start + p, d));
        }
        gasto += l.gasto;
        if gasto > PEDACOS_DEMAIS {
            return gasto;
        }
    }
    for p in memmem::find_iter(trecho, b"xref") {
        if p < 5 || !trecho[..p].ends_with(b"start") {
            let (ditos, torto) = indice_antigo(&trecho[p + 4..]);
            if torto {
                v.tortos.push(onde.start + p);
            }
            if !ditos.is_empty() {
                v.indices.push((onde.start + p, ditos));
            }
        }
    }
    gasto
}

/// "0 5" e depois uma linha para cada número: "0000000016 00000 n". E se alguma delas não se lê.
fn indice_antigo(b: &[u8]) -> (Vec<(u32, Lugar)>, bool) {
    let mut v = Vec::new();
    let mut palavras = b.split(|c| separa(*c)).filter(|p| !p.is_empty()).map(|p| std::str::from_utf8(p).unwrap_or("?"));
    let mut proxima = palavras.next();
    while let Some(Ok(primeiro)) = proxima.map(str::parse::<u32>) {
        let Some(Ok(quantos)) = palavras.next().map(str::parse::<u32>) else { break };
        for n in 0..quantos.min(MAIOR_NUMERO) {
            let (Some(onde), Some(_), Some(tipo)) = (palavras.next(), palavras.next(), palavras.next()) else { return (v, false) };
            let lugar = match (tipo, onde.parse()) {
                ("n", Ok(onde)) => Lugar::Em(onde),
                ("f", Ok(_)) => Lugar::Apagado,
                _ => return (v, onde != "trailer"),
            };
            v.push((primeiro.saturating_add(n).min(MAIOR_NUMERO), lugar));
        }
        proxima = palavras.next();
    }
    (v, false)
}

/// Lê um objeto do jeito que ele estiver.
pub struct Leitor<'a> {
    b: &'a [u8],
    pub i: usize,
    pub estrago: bool,
    pub gasto: usize,
    pode: usize,
    /// Onde acabou o último buraco.
    buraco: usize,
    buracos: usize,
}

impl<'a> Leitor<'a> {
    pub fn novo(b: &'a [u8], i: usize, pode: usize) -> Self {
        Self { b, i, estrago: false, gasto: 0, pode, buraco: usize::MAX, buracos: 0 }
    }

    /// O objeto que começa aqui, até o fim dele.
    pub fn inteiro(&mut self) -> Option<Object> {
        let mut o = self.valor(0)?;
        // Um dicionário que fechou cedo demais, porque o começo do de dentro se perdeu, continua aqui.
        while self.estrago {
            self.pular();
            let Object::Dictionary(d) = &mut o else { break };
            if self.b.get(self.i) != Some(&b'/') {
                break;
            }
            let mais = self.dicionario(0);
            mais.into_iter().for_each(|(c, v)| if !d.has(&c) { d.set(c, v) });
        }
        Some(o)
    }

    fn depois_do_vazio(mut self) -> usize {
        self.pular();
        self.i
    }

    fn pular(&mut self) {
        loop {
            let de = self.i;
            let mut zeros = 0;
            while let Some(&c) = self.b.get(self.i).filter(|c| separa(**c)) {
                zeros = if c == 0 { zeros + 1 } else { 0 };
                self.i += 1;
                if zeros == BURACO {
                    self.estrago = true;
                    self.buracos += 1;
                }
                if zeros >= BURACO {
                    self.buraco = self.i;
                }
            }
            if self.b.get(self.i) == Some(&b'%') {
                self.i = memchr::memchr2(b'\n', b'\r', &self.b[self.i..]).map_or(self.b.len(), |p| p + self.i);
            }
            if self.i == de {
                return;
            }
        }
    }

    fn fim_da_palavra(&self) -> usize {
        self.i + self.b[self.i..].iter().position(|c| separa(*c) || delimita(*c)).unwrap_or(self.b.len() - self.i)
    }

    /// O objeto acabou, mesmo sem ter fechado tudo.
    fn acabou(&self) -> bool {
        let resto = &self.b[self.i.min(self.b.len())..];
        resto.is_empty() || resto.starts_with(b"endobj") || resto.starts_with(b"stream") || resto.starts_with(b"endstream") || self.outro_objeto()
    }

    fn outro_objeto(&self) -> bool {
        let resto = &self.b[self.i.min(self.b.len())..];
        let n = resto.iter().take(11).take_while(|c| c.is_ascii_digit()).count();
        if n == 0 || resto.get(n) != Some(&b' ') {
            return false;
        }
        let g = resto[n + 1..].iter().take(6).take_while(|c| c.is_ascii_digit()).count();
        g > 0 && resto[n + 1 + g..].starts_with(b" obj")
    }

    /// `None`: aqui não há valor nenhum.
    fn valor(&mut self, fundo: usize) -> Option<Object> {
        self.gasto += 1;
        if fundo > FUNDO || self.gasto > self.pode {
            self.estrago = true;
            return None;
        }
        self.pular();
        match *self.b.get(self.i)? {
            b'/' => Some(Object::Name(self.nome())),
            b'(' => Some(Object::String(self.texto(), StringFormat::Literal)),
            b'<' if self.b.get(self.i + 1) == Some(&b'<') => {
                self.i += 2;
                Some(Object::Dictionary(self.dicionario(fundo)))
            }
            b'<' => Some(Object::String(self.hexadecimal(), StringFormat::Hexadecimal)),
            b'[' => {
                self.i += 1;
                Some(Object::Array(self.lista(fundo)))
            }
            b'+' | b'-' | b'.' | b'0'..=b'9' => self.numero(),
            _ => {
                let fim = self.fim_da_palavra();
                let o = match &self.b[self.i..fim] {
                    b"true" => Object::Boolean(true),
                    b"false" => Object::Boolean(false),
                    b"null" => Object::Null,
                    _ => return None,
                };
                self.i = fim;
                Some(o)
            }
        }
    }

    /// Passa pelo que não se entende.
    fn largar_um(&mut self) {
        self.estrago = true;
        let fim = self.fim_da_palavra();
        self.i = if fim > self.i { fim } else { self.i + 1 };
    }

    fn dicionario(&mut self, fundo: usize) -> Dictionary {
        let mut d = Dictionary::new();
        // Um buraco pode ter levado o fim deste e o começo de outro: quando as chaves se repetem, já é o outro.
        let (buracos_antes, mut e_outro) = (self.buracos, false);
        let (mut depois_de_nome, mut fechos, mut ultima) = (false, 0, Vec::new());
        loop {
            self.pular();
            if self.b[self.i.min(self.b.len())..].starts_with(b">>") {
                self.i += 2;
                return d;
            }
            if self.acabou() || self.gasto > self.pode {
                self.estrago = true;
                return d;
            }
            if self.b[self.i] != b'/' {
                let antes = self.estrago;
                let letra = |i: usize| self.b.get(i).is_some_and(u8::is_ascii_alphanumeric);
                let fecho = matches!(self.b[self.i], b')' | b']' | b'}') && !(self.i > 0 && letra(self.i - 1) && letra(self.i + 1));
                let resto = &self.b[self.i..self.fim_da_palavra()];
                let palavra = depois_de_nome && !self.b[self.i].is_ascii_digit() && resto.iter().all(u8::is_ascii_alphanumeric);
                let de_letra = palavra && [&b"BaseFont"[..], b"FontName", b"FontFamily", b"Name"].contains(&&ultima[..]);
                if let Some(Object::Name(n)) = d.get_mut(&ultima).ok().filter(|_| palavra && !de_letra) {
                    // Uma quebra de linha entrou no meio dele.
                    n.extend_from_slice(resto);
                }
                self.largar_um();
                // Um fecho a mais, ou um nome de letra escrito com espaço: há programas que fazem assim.
                if de_letra || fecho && fechos < 2 {
                    self.estrago = antes;
                }
                fechos += usize::from(fecho);
                continue;
            }
            // Logo depois de um buraco, um nome pode ser o valor de uma chave que se perdeu.
            let duvida = self.buraco == self.i || self.estrago && d.is_empty();
            let (de, buracos) = (self.i, self.buracos);
            let chave = self.nome();
            if duvida && self.era_valor() {
                continue;
            }
            self.pular();
            if self.b[self.i.min(self.b.len())..].starts_with(b">>") || self.acabou() {
                self.estrago = true;
                continue;
            }
            match self.valor(fundo + 1) {
                Some(v) => {
                    depois_de_nome = matches!(v, Object::Name(_));
                    // O buraco no meio do par, ou encostado nele, levou um pedaço.
                    let encosta = self.buracos != buracos || self.b[self.i.min(self.b.len())..].starts_with(&[0; BURACO]);
                    if encosta {
                        self.estrago = true;
                    }
                    e_outro |= self.buracos > buracos_antes && d.has(&chave);
                    ultima.clone_from(&chave);
                    if !e_outro && (!encosta || matches!(v, Object::Dictionary(_) | Object::Array(_))) {
                        d.set(chave, v);
                    }
                }
                None => {
                    self.i = self.i.max(de + 1);
                    self.largar_um();
                }
            }
        }
    }

    /// O nome que se acabou de ler, no começo de um pedaço, era um valor: depois dele vem outro nome, e aí sim um valor.
    fn era_valor(&self) -> bool {
        let mut l = Leitor::novo(self.b, self.i, 64);
        l.pular();
        if l.b.get(l.i) != Some(&b'/') {
            return false;
        }
        l.nome();
        l.pular();
        !matches!(l.b.get(l.i), None | Some(b'/' | b'>'))
    }

    fn lista(&mut self, fundo: usize) -> Vec<Object> {
        let mut v = Vec::new();
        let buracos_antes = self.buracos;
        loop {
            let (antes, buracos) = (self.i, self.buracos);
            self.pular();
            let depois_do_buraco = self.buracos != buracos;
            if depois_do_buraco && self.b[antes.min(self.b.len())..].starts_with(&[0; BURACO]) {
                // O último encostava no buraco. Os números soltos de uma referência cortada também vão.
                v.pop();
                if v.iter().any(|o| matches!(o, Object::Reference(_))) {
                    while matches!(v.last(), Some(Object::Integer(_))) {
                        v.pop();
                    }
                }
            }
            if self.b.get(self.i) == Some(&b']') {
                self.i += 1;
                return v;
            }
            // Uma lista de números e de objetos não tem nomes: ela acabou dentro do buraco.
            if self.buracos > buracos_antes && self.b.get(self.i) == Some(&b'/') && v.iter().all(|o| matches!(o, Object::Reference(_) | Object::Integer(_) | Object::Real(_))) {
                return v;
            }
            // Um ">>" fecha o dicionário de fora, e o fim da lista se perdeu.
            if self.acabou() || self.gasto > self.pode || self.b[self.i..].starts_with(b">>") {
                self.estrago = true;
                return v;
            }
            let encosta = depois_do_buraco && self.buraco == self.i;
            match self.valor(fundo + 1) {
                Some(o) if !encosta => v.push(o),
                Some(_) => {}
                None => self.largar_um(),
            }
        }
    }

    fn nome(&mut self) -> Vec<u8> {
        self.i += 1;
        let fim = self.fim_da_palavra();
        let escrito = &self.b[self.i..fim];
        self.i = fim;
        // Ninguém escreve assim um nome: é lixo por cima dele.
        self.estrago |= escrito.iter().any(|c| *c < b' ' || *c == 127);
        let (mut saida, mut i) = (Vec::with_capacity(escrito.len()), 0);
        while i < escrito.len() {
            let codigo = (escrito[i] == b'#').then(|| escrito.get(i + 1..i + 3)).flatten();
            match codigo.and_then(|c| Some(hexa(c[0])? << 4 | hexa(c[1])?)) {
                Some(c) => {
                    saida.push(c);
                    i += 3;
                }
                None => {
                    saida.push(escrito[i]);
                    i += 1;
                }
            }
        }
        saida
    }

    /// Um número, ou uma referência ("12 0 R").
    fn numero(&mut self) -> Option<Object> {
        let fim = self.fim_da_palavra();
        let escrito = &self.b[self.i..fim];
        let so_algarismos = escrito.iter().all(u8::is_ascii_digit);
        self.i = fim;
        if so_algarismos && escrito.len() <= 10 {
            if let Some((n, depois)) = self.referencia(escrito) {
                self.i = depois;
                return Some(Object::Reference((n, 0)));
            }
        }
        let texto = std::str::from_utf8(escrito).ok()?;
        if let Ok(n) = texto.parse::<i64>() {
            return Some(Object::Integer(n));
        }
        if let Some(n) = texto.parse::<f64>().ok().filter(|n| n.is_finite() && !texto.contains(['e', 'E'])) {
            return Some(Object::Real(n));
        }
        // "--5", "1.2.3", "12abc": o que os leitores fazem é ficar com o começo.
        self.estrago |= escrito.iter().any(|c| !matches!(c, b'0'..=b'9' | b'.' | b'-' | b'+' | b'e' | b'E')) || escrito.iter().filter(|c| **c == b'.').count() > 1;
        let negativo = escrito[0] == b'-';
        let resto = texto.trim_start_matches(['-', '+']);
        let mut ponto = false;
        let ate = resto.find(|c: char| !(c.is_ascii_digit() || c == '.' && !std::mem::replace(&mut ponto, true))).unwrap_or(resto.len());
        let n = resto[..ate].parse::<f64>().unwrap_or(0.0);
        Some(Object::Real(if negativo { -n } else { n }))
    }

    fn referencia(&self, primeiro: &[u8]) -> Option<(u32, usize)> {
        let pula = |i: usize| Some(i + self.b.get(i..)?.iter().take(32).position(|c| !separa(*c))?);
        let g = pula(self.i)?;
        let algarismos = self.b[g..].iter().take(6).take_while(|c| c.is_ascii_digit()).count();
        if algarismos == 0 || algarismos > 5 || g == self.i {
            return None;
        }
        let r = pula(g + algarismos)?;
        let certo = r > g + algarismos && self.b[r] == b'R' && self.b.get(r + 1).is_none_or(|c| separa(*c) || delimita(*c));
        // Um buraco no meio: não se sabe o que havia ali.
        let limpo = !self.b[self.i..r].windows(BURACO).any(|j| j == [0; BURACO]);
        let n: u32 = std::str::from_utf8(primeiro).ok()?.parse().ok()?;
        // Um número que o formato não permite aponta para nada.
        (certo && limpo).then_some((n.min(MAIOR_NUMERO + 1), r + 1))
    }

    fn texto(&mut self) -> Vec<u8> {
        let (b, de) = (self.b, self.i);
        let (mut i, mut fundo, mut saida) = (self.i + 1, 1usize, Vec::new());
        loop {
            let Some(&c) = b.get(i).filter(|_| i - de < TEXTO_COMPRIDO) else {
                return self.texto_cortado(de);
            };
            i += 1;
            match c {
                b'(' => {
                    fundo += 1;
                    saida.push(c);
                }
                b')' => {
                    fundo -= 1;
                    if fundo == 0 {
                        break;
                    }
                    saida.push(c);
                }
                b'\\' => {
                    let Some(&e) = b.get(i) else { return self.texto_cortado(de) };
                    i += 1;
                    match e {
                        b'n' => saida.push(b'\n'),
                        b'r' => saida.push(b'\r'),
                        b't' => saida.push(b'\t'),
                        b'b' => saida.push(8),
                        b'f' => saida.push(12),
                        b'\r' => i += usize::from(b.get(i) == Some(&b'\n')),
                        b'\n' => {}
                        b'0'..=b'7' => {
                            let mais = b[i..].iter().take(2).take_while(|c| matches!(c, b'0'..=b'7')).count();
                            let n = b[i - 1..i + mais].iter().fold(0u32, |n, c| n * 8 + u32::from(c - b'0'));
                            i += mais;
                            saida.push(n as u8);
                        }
                        outro => saida.push(outro),
                    }
                }
                b'\r' => {
                    i += usize::from(b.get(i) == Some(&b'\n'));
                    saida.push(b'\n');
                }
                // Um texto não atravessa o fim do objeto: o parêntese que o fechava se perdeu.
                b'e' if b[i..].starts_with(b"ndobj") && separa(b[i - 2]) => return self.texto_cortado(de),
                _ => saida.push(c),
            }
        }
        self.i = i;
        saida
    }

    /// Sem fim, vale só a linha em que ele começa.
    fn texto_cortado(&mut self, de: usize) -> Vec<u8> {
        self.estrago = true;
        // Leu-se até longe para nada, e um arquivo pode ter muitos textos assim.
        self.gasto += self.b[de..].len().min(TEXTO_COMPRIDO) / 256;
        self.i = memchr::memchr3(b'\n', b'\r', 0, &self.b[de..]).map_or(self.b.len(), |p| p + de);
        Vec::new()
    }

    fn hexadecimal(&mut self) -> Vec<u8> {
        let de = self.i + 1;
        let ate = de + self.b[de..].iter().position(|c| hexa(*c).is_none() && !separa(*c)).unwrap_or(self.b.len() - de);
        let algarismos: Vec<u8> = self.b[de..ate].iter().filter_map(|c| hexa(*c)).collect();
        self.i = ate;
        if self.b.get(ate) == Some(&b'>') {
            self.i += 1;
        } else {
            self.estrago = true;
        }
        if self.b[de..ate].windows(BURACO).any(|j| j == [0; BURACO]) {
            self.estrago = true;
        }
        algarismos.chunks(2).map(|p| p[0] << 4 | p.get(1).unwrap_or(&0)).collect()
    }
}

pub fn hexa(c: u8) -> Option<u8> {
    (c as char).to_digit(16).map(|n| n as u8)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn lido(b: &[u8]) -> (String, bool) {
        let mut l = Leitor::novo(b, 0, 1000);
        (format!("{:?}", l.inteiro().unwrap()), l.estrago)
    }

    fn achados(b: &[u8]) -> Vec<(u32, Option<Vec<u8>>, bool)> {
        varrer(b).achados.into_iter().map(|a| (a.numero, a.fluxo.map(|f| b[f.onde].to_vec()), a.estrago)).collect()
    }

    #[test]
    fn le_um_objeto_inteiro() {
        assert_eq!(lido(b"<< /Type/Page /A#20B [1 -2.5 (a\\(b\\051\\n) <4a4B5> 12 0 R true null] % nota\n /C << /D 7 >> >> endobj"), ("<</Type /Page/A B [1 -2.5 (a(b)\n) <4a4b50> 12 0 R true Null]/C <</D 7>>>>".into(), false));
    }

    #[test]
    fn o_buraco_no_meio_leva_so_o_que_encosta_nele() {
        let zeros = "\0".repeat(64);
        let (o, estrago) = lido(format!("<< /Type /Page /Par{zeros}2 612 792] /Contents 5 0 R /MediaBox [0 0 612 792] >>").as_bytes());
        assert_eq!((o.as_str(), estrago), ("<</Type /Page/Contents 5 0 R/MediaBox [0 0 612 792]>>", true));
        // O nome que sobrou depois do buraco era um valor, e não uma chave.
        let (o, _) = lido(format!("<< /A 1 {zeros}/Page /Contents 5 0 R >>").as_bytes());
        assert_eq!(o, "<</A 1/Contents 5 0 R>>");
        // Numa lista de referências, as cortadas se vão; o resto fica.
        let (o, _) = lido(format!("[11 0 R 12 0 R 1{zeros}5 0 R 16 0 R 17 0 R]").as_bytes());
        assert_eq!(o, "[11 0 R 12 0 R 16 0 R 17 0 R]");
        let (o, _) = lido(format!("[11 0 R 12 0{zeros} R 16 0 R 17 0 R]").as_bytes());
        assert_eq!(o, "[11 0 R 16 0 R 17 0 R]");
    }

    #[test]
    fn acha_os_objetos_sem_indice_nem_linha_certa() {
        let b = b"lixo%PDF-1.4 1 0 obj<</A 1>>endobj 2 0 obj <</Length 5>>stream\r\nabcde\r\nendstream endobj\n3 0 obj <</Length 4 0 R>> stream\nendstream!\nendstream endobj 4 0 obj 10 endobj trailer <</Root 1 0 R>>";
        assert_eq!(achados(b), [(1, None, false), (2, Some(b"abcde".to_vec()), false), (3, Some(b"endstream!".to_vec()), false), (4, None, false)]);
        let v = varrer(b);
        assert_eq!((v.comecos, v.finais.len()), (vec![4], 1));
    }

    #[test]
    fn o_fluxo_sem_fim_para_no_objeto_seguinte() {
        let b = b"%PDF-1.4\n1 0 obj <</Length 900>> stream\nabc\0\0\0\n2 0 obj <</Length 2>> stream\nde\nendstream endobj\n3 0 obj <</Length 900>> stream\nabcdef";
        assert_eq!(achados(b), [(1, Some(b"abc\0\0\0".to_vec()), false), (2, Some(b"de".to_vec()), false), (3, Some(b"abcdef".to_vec()), false)]);
    }

    #[test]
    fn os_indices_antigos_dizem_quem_existe() {
        let v = varrer(b"%PDF-1.4\nxref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n0000000000 00001 f \n7 1\n0000000050 00000 n \ntrailer\n<</Size 8>>\nstartxref\n9\n%%EOF");
        assert_eq!(v.indices, [(9, vec![(0, Lugar::Apagado), (1, Lugar::Em(9)), (2, Lugar::Apagado), (7, Lugar::Em(50))])]);
    }

    #[test]
    fn a_linha_do_indice_que_nao_se_le_se_nota() {
        let com = |linha: &str| varrer(format!("%PDF-1.4\nxref\n0 2\n0000000000 65535 f \n{linha}\ntrailer\n<</Size 2>>").as_bytes()).tortos.len();
        // Há quem conte uma linha a mais do que escreve.
        assert_eq!(["0000000009 00000 n ", "", "0000*]y009 00000 n ", "0000000009 00000 q "].map(com), [0, 0, 1, 1]);
    }

    #[test]
    fn o_numero_antes_de_um_buraco_nao_e_o_do_objeto_depois_dele() {
        let v = varrer(format!("1 0 {}obj\n6 0 obj\n<</A 1>>\nendobj", "\0".repeat(40)).as_bytes());
        assert_eq!((v.achados.iter().map(|a| a.numero).collect::<Vec<_>>(), v.sumidos), (vec![6], vec![(1, 0)]));
    }

    #[test]
    fn o_arquivo_que_acaba_no_meio_de_um_sinal_nao_derruba() {
        for fim in ["(a\\", "<</A (\\", "<</A 1>>", "<</A 1>> %", "<</A 1>> stream", "/A#", "<4", "[1 0 R (\\"] {
            varrer(format!("1 0 obj {fim}").as_bytes());
        }
    }

    #[test]
    fn um_arquivo_feito_para_atrapalhar_nao_trava() {
        let fundo = [b"1 0 obj ".to_vec(), b"[".repeat(200_000)].concat();
        assert_eq!(varrer(&fundo).achados.len(), 1);
        let abre = [b"1 0 obj ".to_vec(), b"<</A ".repeat(100_000)].concat();
        assert_eq!(varrer(&abre).achados.len(), 1);
        let textos = b"1 0 obj (".repeat(20_000);
        varrer(&textos);
        for repetido in ["1 0 obj <<>> stream\n", "1 0 obj (\n", "trailer <</A (\n", "xref 0 9 ", "1 0 obj <</Length 9>> stream\nobj ", "%PDF-"] {
            varrer(repetido.repeat(4_000).as_bytes());
        }
    }
}
