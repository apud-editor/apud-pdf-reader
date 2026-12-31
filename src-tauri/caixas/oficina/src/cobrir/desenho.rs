//! O desenho de uma página do PDF, comando por comando. O que não se entende por inteiro não se adivinha: a página de que
//! não se tem certeza vira imagem (`mod.rs`).

/// Um pedaço do desenho que não se sabe ler.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NaoSeLe;

#[derive(Debug, Clone, PartialEq)]
pub enum Valor {
    Numero(f64),
    Nome(Vec<u8>),
    Texto(Vec<u8>),
    Lista(Vec<Valor>),
    Dicionario(Vec<(Vec<u8>, Valor)>),
    Logico(bool),
    Nada,
}

impl Valor {
    pub fn numero(&self) -> Option<f64> {
        match self {
            Self::Numero(n) => Some(*n),
            _ => None,
        }
    }

    pub fn nome(&self) -> Option<&[u8]> {
        match self {
            Self::Nome(n) => Some(n),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Comando<'a> {
    pub nome: &'a [u8],
    pub valores: Vec<Valor>,
    /// Como estava escrito, do primeiro valor ao fim do nome.
    pub escrito: &'a [u8],
    /// Havia no meio, ou colado no fim, algo que não é da ordem e não pode ir junto: quase sempre um comentário.
    pub comentado: bool,
    /// Os bytes de uma figura escrita ali mesmo ("BI").
    pub figura: Option<&'a [u8]>,
}

impl Comando<'_> {
    pub fn numeros<const N: usize>(&self) -> Option<[f64; N]> {
        // Com valores a mais, valem os últimos.
        let de = self.valores.len().checked_sub(N)?;
        let lidos: Vec<f64> = self.valores[de..].iter().map(Valor::numero).collect::<Option<_>>()?;
        lidos.try_into().ok()
    }

    /// Igual ao que estava, sem os comentários.
    pub fn escrever(&self, saida: &mut Vec<u8>) {
        if self.comentado && self.figura.is_none() {
            for v in &self.valores {
                escrever_valor(v, saida);
                saida.push(b' ');
            }
            saida.extend_from_slice(self.nome);
        } else {
            saida.extend_from_slice(self.escrito);
        }
        saida.push(b'\n');
    }

    /// O mesmo, com outro nome no lugar de um dos valores.
    pub fn escrever_com_nome(&self, qual: usize, nome: &[u8], saida: &mut Vec<u8>) {
        for (i, v) in self.valores.iter().enumerate() {
            if i == qual {
                escrever_nome(nome, saida);
            } else {
                escrever_valor(v, saida);
            }
            saida.push(b' ');
        }
        saida.extend_from_slice(self.nome);
        saida.push(b'\n');
    }
}

pub fn escrever_numero(n: f64, saida: &mut Vec<u8>) {
    // Seis casas passam da precisão de qualquer leitor, e não há expoente no PDF.
    let escrito = format!("{n:.6}");
    let curto = if escrito.contains('.') { escrito.trim_end_matches('0').trim_end_matches('.') } else { &escrito };
    saida.extend_from_slice(if matches!(curto, "-0" | "") { b"0" } else { curto.as_bytes() });
}

pub fn escrever_nome(nome: &[u8], saida: &mut Vec<u8>) {
    saida.push(b'/');
    for &b in nome {
        if b == b'#' || separa(b) || delimita(b) || !(0x21..=0x7e).contains(&b) {
            saida.extend_from_slice(format!("#{b:02x}").as_bytes());
        } else {
            saida.push(b);
        }
    }
}

pub fn escrever_texto(texto: &[u8], saida: &mut Vec<u8>) {
    saida.push(b'<');
    texto.iter().for_each(|b| saida.extend_from_slice(format!("{b:02x}").as_bytes()));
    saida.push(b'>');
}

pub fn escrever_valor(v: &Valor, saida: &mut Vec<u8>) {
    match v {
        Valor::Numero(n) => escrever_numero(*n, saida),
        Valor::Nome(n) => escrever_nome(n, saida),
        Valor::Texto(t) => escrever_texto(t, saida),
        Valor::Lista(v) => {
            saida.push(b'[');
            for v in v {
                escrever_valor(v, saida);
                saida.push(b' ');
            }
            saida.push(b']');
        }
        Valor::Dicionario(d) => {
            saida.extend_from_slice(b"<<");
            for (chave, v) in d {
                escrever_nome(chave, saida);
                saida.push(b' ');
                escrever_valor(v, saida);
            }
            saida.extend_from_slice(b">>");
        }
        Valor::Logico(l) => saida.extend_from_slice(if *l { b"true" } else { b"false" }),
        Valor::Nada => saida.extend_from_slice(b"null"),
    }
}

pub const fn separa(b: u8) -> bool {
    matches!(b, 0 | b'\t' | b'\n' | 12 | b'\r' | b' ')
}

const fn delimita(b: u8) -> bool {
    matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

/// Com mais valores que isto antes de um comando, não é um desenho.
const VALORES_DEMAIS: usize = 512;
const FUNDO: usize = 24;

pub struct Comandos<'a> {
    b: &'a [u8],
    i: usize,
    comentado: bool,
    valores_demais: usize,
}

pub fn comandos(b: &[u8]) -> Comandos<'_> {
    Comandos { b, i: 0, comentado: false, valores_demais: VALORES_DEMAIS }
}

/// As tabelas das letras se escrevem na mesma língua, com listas compridas antes de cada comando.
pub fn comandos_de_tabela(b: &[u8]) -> Comandos<'_> {
    Comandos { valores_demais: 1 << 18, ..comandos(b) }
}

impl<'a> Iterator for Comandos<'a> {
    type Item = Result<Comando<'a>, NaoSeLe>;

    fn next(&mut self) -> Option<Self::Item> {
        self.pular();
        self.comentado = false;
        let comeco = self.i;
        let mut valores = Vec::new();
        loop {
            self.pular();
            let Some(&b) = self.b.get(self.i) else {
                // Valores sem comando, no fim, não desenham nada.
                return None;
            };
            if comeca_valor(b) || self.e_palavra_de_valor() {
                match self.valor(0) {
                    Ok(v) if valores.len() < self.valores_demais => valores.push(v),
                    _ => return self.parar(),
                }
                continue;
            }
            if delimita(b) {
                return self.parar();
            }
            let de = self.i;
            self.i = self.fim_da_palavra(de);
            let nome = &self.b[de..self.i];
            if nome == b"BI" {
                return Some(self.figura(comeco, !valores.is_empty()).ok_or(NaoSeLe).or_else(|e| self.parar().unwrap_or(Err(e))));
            }
            let comentado = self.comentado || self.colado();
            return Some(Ok(Comando { nome, valores, escrito: &self.b[comeco..self.i], comentado, figura: None }));
        }
    }
}

fn comeca_valor(b: u8) -> bool {
    matches!(b, b'/' | b'(' | b'<' | b'[' | b'+' | b'-' | b'.' | b'0'..=b'9')
}

impl<'a> Comandos<'a> {
    /// Até onde já se leu.
    pub fn onde(&self) -> usize {
        self.i
    }

    /// Daqui em diante não se lê mais nada.
    fn parar<T>(&mut self) -> Option<Result<T, NaoSeLe>> {
        self.i = self.b.len();
        Some(Err(NaoSeLe))
    }

    /// Um comentário logo depois da ordem, sem nada entre os dois.
    fn colado(&self) -> bool {
        self.b.get(self.i) == Some(&b'%')
    }

    fn pular(&mut self) {
        while let Some(&b) = self.b.get(self.i) {
            if separa(b) {
                self.i += 1;
            } else if b == b'%' {
                self.comentado = true;
                self.i += self.b[self.i..].iter().position(|c| matches!(c, b'\n' | b'\r')).unwrap_or(self.b.len() - self.i);
            } else {
                break;
            }
        }
    }

    fn fim_da_palavra(&self, de: usize) -> usize {
        de + self.b[de..].iter().position(|c| separa(*c) || delimita(*c)).unwrap_or(self.b.len() - de)
    }

    fn e_palavra_de_valor(&self) -> bool {
        matches!(&self.b[self.i..self.fim_da_palavra(self.i)], b"true" | b"false" | b"null")
    }

    fn valor(&mut self, fundo: usize) -> Result<Valor, NaoSeLe> {
        if fundo > FUNDO {
            return Err(NaoSeLe);
        }
        self.pular();
        match *self.b.get(self.i).ok_or(NaoSeLe)? {
            b'/' => {
                let de = self.i + 1;
                self.i = self.fim_da_palavra(de);
                Ok(Valor::Nome(sem_escape(&self.b[de..self.i])))
            }
            b'(' => self.texto(),
            b'<' if self.b.get(self.i + 1) == Some(&b'<') => {
                self.i += 2;
                let mut d = Vec::new();
                loop {
                    self.pular();
                    if self.b[self.i..].starts_with(b">>") {
                        self.i += 2;
                        return Ok(Valor::Dicionario(d));
                    }
                    let Valor::Nome(chave) = self.valor(fundo + 1)? else { return Err(NaoSeLe) };
                    d.push((chave, self.valor(fundo + 1)?));
                }
            }
            b'<' => self.hexadecimal(),
            b'[' => {
                self.i += 1;
                let mut v = Vec::new();
                loop {
                    self.pular();
                    if self.b.get(self.i) == Some(&b']') {
                        self.i += 1;
                        return Ok(Valor::Lista(v));
                    }
                    v.push(self.valor(fundo + 1)?);
                }
            }
            b'+' | b'-' | b'.' | b'0'..=b'9' => self.numero(),
            _ => {
                let de = self.i;
                self.i = self.fim_da_palavra(de);
                match &self.b[de..self.i] {
                    b"true" => Ok(Valor::Logico(true)),
                    b"false" => Ok(Valor::Logico(false)),
                    b"null" => Ok(Valor::Nada),
                    _ => Err(NaoSeLe),
                }
            }
        }
    }

    /// Só os números que todo leitor lê do mesmo jeito.
    fn numero(&mut self) -> Result<Valor, NaoSeLe> {
        let de = self.i;
        let mut i = de + usize::from(matches!(self.b[de], b'+' | b'-'));
        let (mut ponto, mut algarismos) = (false, 0);
        while let Some(&b) = self.b.get(i) {
            match b {
                b'0'..=b'9' => algarismos += 1,
                b'.' if !ponto => ponto = true,
                _ => break,
            }
            i += 1;
        }
        let acaba = self.b.get(i).is_none_or(|b| separa(*b) || delimita(*b) || b.is_ascii_alphabetic() || matches!(b, b'\'' | b'"'));
        if algarismos == 0 || !acaba || algarismos > 40 {
            return Err(NaoSeLe);
        }
        self.i = i;
        let escrito = std::str::from_utf8(&self.b[de..i]).map_err(|_| NaoSeLe)?;
        let n: f64 = escrito.parse().map_err(|_| NaoSeLe)?;
        // O PDFium guarda em 32 bits; um número deste tamanho ninguém desenha direito.
        if n.abs() > 1e9 { Err(NaoSeLe) } else { Ok(Valor::Numero(n)) }
    }

    fn texto(&mut self) -> Result<Valor, NaoSeLe> {
        let b = self.b;
        let (mut i, mut fundo, mut saida) = (self.i + 1, 1usize, Vec::new());
        loop {
            let c = *b.get(i).ok_or(NaoSeLe)?;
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
                    let e = *b.get(i).ok_or(NaoSeLe)?;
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
                            let mut n = u32::from(e - b'0');
                            for _ in 0..2 {
                                match b.get(i) {
                                    Some(&o @ b'0'..=b'7') => {
                                        n = n * 8 + u32::from(o - b'0');
                                        i += 1;
                                    }
                                    _ => break,
                                }
                            }
                            saida.push(n as u8);
                        }
                        outro => saida.push(outro),
                    }
                }
                b'\r' => {
                    i += usize::from(b.get(i) == Some(&b'\n'));
                    saida.push(b'\n');
                }
                _ => saida.push(c),
            }
        }
        self.i = i;
        Ok(Valor::Texto(saida))
    }

    fn hexadecimal(&mut self) -> Result<Valor, NaoSeLe> {
        let fim = self.i + self.b[self.i..].iter().position(|c| *c == b'>').ok_or(NaoSeLe)?;
        let mut algarismos = Vec::new();
        for &c in &self.b[self.i + 1..fim] {
            match (c as char).to_digit(16) {
                Some(n) => algarismos.push(n as u8),
                None if separa(c) => {}
                None => return Err(NaoSeLe),
            }
        }
        if algarismos.len() % 2 == 1 {
            algarismos.push(0);
        }
        self.i = fim + 1;
        Ok(Valor::Texto(algarismos.chunks_exact(2).map(|p| p[0] << 4 | p[1]).collect()))
    }

    /// Depois de "BI": a ficha da figura, "ID", os bytes dela e "EI".
    /// `sobra`: havia valores antes do "BI", que não são de ninguém.
    fn figura(&mut self, comeco: usize, mut sobra: bool) -> Option<Comando<'a>> {
        let mut ficha = Vec::new();
        loop {
            self.pular();
            if self.b[self.i..].starts_with(b"ID") {
                self.i += 2;
                break;
            }
            let Valor::Nome(chave) = self.valor(1).ok()? else { return None };
            let (chave, valor) = (por_extenso(&chave).to_vec(), self.valor(1).ok()?);
            // Dito duas vezes, vale o último.
            let antes = ficha.len();
            ficha.retain(|(c, _)| *c != chave);
            sobra |= ficha.len() < antes;
            ficha.push((chave, valor));
        }
        // Um separador, e os bytes começam.
        self.i += usize::from(self.b.get(self.i).is_some_and(|b| separa(*b)));
        let de = self.i;
        let ate = de + tamanho_da_figura(&self.b[de..], &ficha)?;
        let ei = ate + self.b[ate..].iter().position(|b| !separa(*b))?;
        if !self.b[ei..].starts_with(b"EI") || !self.b.get(ei + 2).is_none_or(|b| separa(*b) || delimita(*b)) {
            return None;
        }
        self.i = ei + 2;
        let valores = vec![Valor::Dicionario(ficha)];
        Some(Comando { nome: b"BI", valores, escrito: &self.b[comeco..self.i], comentado: self.comentado || self.colado() || sobra, figura: Some(&self.b[de..ate]) })
    }
}

/// Os nomes curtos que só valem numa figura escrita no meio do desenho.
pub fn por_extenso(chave: &[u8]) -> &[u8] {
    match chave {
        b"BPC" => b"BitsPerComponent",
        b"CS" => b"ColorSpace",
        b"D" => b"Decode",
        b"DP" => b"DecodeParms",
        b"F" => b"Filter",
        b"H" => b"Height",
        b"IM" => b"ImageMask",
        b"I" => b"Interpolate",
        b"W" => b"Width",
        b"L" => b"Length",
        outra => outra,
    }
}

/// Onde acabam os bytes de uma figura. Pela conta, quando dá para fazer; senão, pelo primeiro "EI" que parece mesmo o fim.
fn tamanho_da_figura(b: &[u8], ficha: &[(Vec<u8>, Valor)]) -> Option<usize> {
    let campo = |nome: &[u8]| ficha.iter().find(|(c, _)| c == nome).map(|(_, v)| v);
    let filtro = match campo(b"Filter") {
        Some(Valor::Lista(v)) => v.first().and_then(Valor::nome),
        Some(Valor::Nome(n)) => Some(&n[..]),
        _ => None,
    };
    let acaba = |i: usize| {
        let ei = i + b.get(i..)?.iter().position(|b| !separa(*b))?;
        (b[ei..].starts_with(b"EI") && b.get(ei + 2).is_none_or(|c| separa(*c) || delimita(*c))).then_some(i)
    };
    match filtro {
        None => {
            let n = |nome: &[u8]| campo(nome).and_then(Valor::numero).filter(|n| (0.0..=65_535.0).contains(n)).map(|n| n as usize);
            let mascara = matches!(campo(b"ImageMask"), Some(Valor::Logico(true)));
            let bits = if mascara { 1 } else { n(b"BitsPerComponent")? };
            let cores = match campo(b"ColorSpace") {
                _ if mascara => Some(1),
                Some(Valor::Nome(c)) => match &c[..] {
                    b"G" | b"DeviceGray" => Some(1),
                    b"RGB" | b"DeviceRGB" => Some(3),
                    b"CMYK" | b"DeviceCMYK" => Some(4),
                    _ => None,
                },
                Some(Valor::Lista(v)) if v.first().and_then(Valor::nome).is_some_and(|c| matches!(c, b"I" | b"Indexed")) => Some(1),
                _ => None,
            };
            if let Some(cores) = cores {
                return acaba((n(b"Width")? * bits * cores).div_ceil(8) * n(b"Height")?);
            }
        }
        Some(b"Fl" | b"FlateDecode") => {
            let mut z = flate2::Decompress::new(true);
            let mut lixo = vec![0; 1 << 16];
            loop {
                let antes = (z.total_in(), z.total_out());
                match z.decompress(&b[z.total_in() as usize..], &mut lixo, flate2::FlushDecompress::None) {
                    Ok(flate2::Status::StreamEnd) => return acaba(z.total_in() as usize),
                    Ok(_) if (z.total_in(), z.total_out()) != antes => {}
                    _ => return None,
                }
            }
        }
        Some(b"AHx" | b"ASCIIHexDecode") => return acaba(b.iter().position(|c| *c == b'>')? + 1),
        Some(b"A85" | b"ASCII85Decode") => return acaba(b.windows(2).position(|c| c == b"~>")? + 2),
        _ => {}
    }
    // Sem conta: o "EI" cercado de espaços, seguido de algo que é desenho, e não de mais bytes da figura.
    (1..b.len().saturating_sub(1)).find(|&i| {
        let resto = &b[(i + 2).min(b.len())..];
        b[i..].starts_with(b"EI") && separa(b[i - 1]) && resto.first().is_none_or(|c| separa(*c))
            && resto.iter().take(24).all(|c| matches!(c, b'\t' | b'\n' | b'\r' | 0x20..=0x7e))
    }).map(|i| i - 1)
}

fn sem_escape(nome: &[u8]) -> Vec<u8> {
    let (mut saida, mut i) = (Vec::with_capacity(nome.len()), 0);
    while i < nome.len() {
        let codigo = (nome[i] == b'#').then(|| nome.get(i + 1..i + 3)).flatten();
        match codigo.and_then(|c| std::str::from_utf8(c).ok()).and_then(|c| u8::from_str_radix(c, 16).ok()) {
            Some(c) => {
                saida.push(c);
                i += 3;
            }
            None => {
                saida.push(nome[i]);
                i += 1;
            }
        }
    }
    saida
}

#[cfg(test)]
mod testes {
    use super::*;

    fn lidos(b: &[u8]) -> Vec<Result<(String, usize), NaoSeLe>> {
        comandos(b).map(|c| c.map(|c| (String::from_utf8_lossy(c.nome).into_owned(), c.valores.len()))).collect()
    }

    #[test]
    fn le_os_comandos_e_os_valores() {
        let desenho = b"q 1 0 0 1 -.5 +7. cm/F1 12 Tf[(a\\)b)-20<4142>]TJ (um\\nd\\\nois\\101)' BT ET f* T*";
        let nomes: Vec<_> = lidos(desenho).into_iter().map(|c| c.unwrap()).collect();
        assert_eq!(nomes, [("q", 0), ("cm", 6), ("Tf", 2), ("TJ", 1), ("'", 1), ("BT", 0), ("ET", 0), ("f*", 0), ("T*", 0)].map(|(n, q)| (n.to_string(), q)));
        let todos: Vec<_> = comandos(desenho).map(Result::unwrap).collect();
        assert_eq!(todos[1].numeros(), Some([1.0, 0.0, 0.0, 1.0, -0.5, 7.0]));
        assert_eq!(todos[3].valores[0], Valor::Lista(vec![Valor::Texto(b"a)b".to_vec()), Valor::Numero(-20.0), Valor::Texto(b"AB".to_vec())]));
        assert_eq!(todos[4].valores[0], Valor::Texto(b"um\ndoisA".to_vec()));
    }

    #[test]
    fn o_que_nao_se_entende_para_tudo() {
        for ruim in [&b"1 2 --3 m 4 5 l"[..], b"(sem fim Tj", b"[1 2 Tj", b"1.2.3 w", b"<< /A >> BDC", b"{ 1 } f", b"BI /W 9 /H 9 /BPC 8 /CS /G ID abc EI"] {
            assert_eq!(lidos(ruim).last(), Some(&Err(NaoSeLe)), "{}", String::from_utf8_lossy(ruim));
        }
        // Valores soltos no fim, ou nada, não são erro.
        assert_eq!(lidos(b"q 1 2"), [Ok(("q".into(), 0))]);
        assert_eq!(lidos(b" % so um comentario"), []);
    }

    #[test]
    fn os_comentarios_nao_vao_junto() {
        let mut saida = Vec::new();
        comandos(b"% segredo\n1 % segredo\n 0 0 rg /A#20B gs").for_each(|c| c.unwrap().escrever(&mut saida));
        assert_eq!(String::from_utf8_lossy(&saida), "1 0 0 rg\n/A#20B gs\n");
    }

    #[test]
    fn acha_o_fim_de_uma_figura() {
        let crua = b"BI /W 2 /H 2 /BPC 8 /CS /G ID EI E EI Q";
        let c = comandos(crua).next().unwrap().unwrap();
        assert_eq!(c.figura, Some(&b"EI E"[..]));
        let apertada = [b"BI /W 1 /H 4 /BPC 8 /CS /G /F /Fl ID ".as_slice(), &crate::inteiro::apertar(b" EI "), b"\nEI Q"].concat();
        let todos: Vec<_> = comandos(&apertada).map(Result::unwrap).collect();
        assert_eq!((todos.len(), todos[1].nome), (2, &b"Q"[..]));
        let jpeg = comandos(b"BI /W 1 /H 4 /F /DCT ID \xff\xd8 EI\x01\xff\xd9\nEI\nq").map(Result::unwrap).collect::<Vec<_>>();
        assert_eq!((jpeg.len(), jpeg[0].figura), (2, Some(&b"\xff\xd8 EI\x01\xff\xd9"[..])));
    }

    #[test]
    fn os_numeros_se_escrevem_sem_expoente() {
        let escrito = |n| {
            let mut v = Vec::new();
            escrever_numero(n, &mut v);
            String::from_utf8(v).unwrap()
        };
        assert_eq!([0.0, -0.0000001, 12.5, -3.0, 100.0, 0.1234567].map(escrito), ["0", "0", "12.5", "-3", "100", "0.123457"]);
    }
}
