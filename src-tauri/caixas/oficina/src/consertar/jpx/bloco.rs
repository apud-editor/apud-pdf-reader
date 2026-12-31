//! Um bloco de um JPEG 2000: um quadrado pequeno da figura, apertado sozinho. Ele se lê por passagens, da parte mais grossa
//! dos números à mais fina, e diz quantas são. Uma passagem gasta mais ou menos bytes conforme o que lê: se o bloco se
//! estragou, a leitura se perde e acaba longe do fim dele.

/// O que se sabe de cada ponto: que vizinhos já têm valor, o sinal dos quatro mais perto, e o que se fez com ele.
const NORTE: u16 = 1;
const SUL: u16 = 2;
const LESTE: u16 = 4;
const OESTE: u16 = 8;
const NORDESTE: u16 = 16;
const NOROESTE: u16 = 32;
const SUDESTE: u16 = 64;
const SUDOESTE: u16 = 128;
const VIZINHOS: u16 = 0xff;
/// O sinal do vizinho está oito casas adiante dele.
const NEGATIVO: u32 = 8;
const TEM_VALOR: u16 = 1 << 12;
const REFINADO: u16 = 1 << 13;
const VISTO: u16 = 1 << 14;
const DE_BAIXO: u16 = SUL | SUL << NEGATIVO | SUDESTE | SUDOESTE;

/// Os jeitos de escrever um bloco: com as passagens finas sem apertar, com a conta que recomeça em cada uma, com cada uma
/// fechada, sem olhar para a faixa de baixo, e com uma marca no fim de cada plano.
pub const SEM_APERTAR: u8 = 1;
pub const RECOMECA: u8 = 2;
pub const FECHA_TODAS: u8 = 4;
const SEM_VER_EMBAIXO: u8 = 8;
const COM_MARCA: u8 = 32;

/// Quanto a leitura de um bloco são pode passar do fim dele, e quanto pode deixar sem ler: o que tem todas as passagens, e o
/// que se cortou para a figura ocupar menos.
const INTEIRO: [usize; 2] = [3, 1];
const CORTADO: [usize; 2] = [2, 3];
const SOLTO_DEMAIS: usize = 4;
/// De um trecho muito curto não se tira nada.
const CURTO: usize = 8;
/// Há quem corte o bloco alguns bytes antes do que devia, e no fim a leitura se perde. Mas falta pouco: o resto, se viesse só o
/// que se espera, caberia nestes bits.
const RESTO: u32 = 20;
/// Apertado, um bloco são não tem muitos zeros seguidos. Sem apertar, um pedaço liso da figura tem.
const ZEROS: [usize; 2] = [64, 256];

#[derive(Debug, Clone, Copy)]
pub enum Faixa {
    Deitada,
    EmPe,
    Cruzada,
}

/// O que um bloco diz de si.
#[derive(Debug, Clone, Copy)]
pub struct Bloco {
    pub largura: usize,
    pub altura: usize,
    pub faixa: Faixa,
    pub estilo: u8,
    /// Quantos bits têm os números dele.
    pub planos: u32,
}

/// Que passagem é a de número `vez`: 0, a que acha os números novos; 1, a que refina os de antes; 2, a que arruma o resto.
const fn tipo(vez: u32) -> u32 {
    (vez + 2) % 3
}

pub const fn sem_apertar(estilo: u8, vez: u32) -> bool {
    estilo & SEM_APERTAR != 0 && vez >= 10 && tipo(vez) != 2
}

/// `trechos`: quantas passagens tem cada um, e quantos bytes. Diz se ele se lê até o fim, e só até o fim.
pub fn inteiro(e: &Bloco, dados: &[u8], trechos: &[(u32, usize)]) -> bool {
    let passagens: u32 = trechos.iter().map(|t| t.0).sum();
    if e.planos == 0 || passagens > 3 * e.planos - 2 {
        return passagens == 0;
    }
    let cortado = passagens < 3 * e.planos - 2;
    le(e, dados, trechos, usize::MAX) || cortado && (1..=2 + CORTADO[0]).any(|acaba| le(e, dados, trechos, acaba))
}

/// `acaba`: quantos bytes depois do fim o último trecho deixa de se ler, e passa a dizer só o que se espera.
fn le(e: &Bloco, dados: &[u8], trechos: &[(u32, usize)], acaba: usize) -> bool {
    let mut p = Pontos { e, passo: e.largura + 2, v: vec![0; (e.largura + 2) * (e.altura + 2)], pesos: &PESOS[e.faixa as usize] };
    let mut contextos = NO_COMECO;
    let (mut de, mut vez) = (0, 0);
    for (i, &(quantas, tamanho)) in trechos.iter().enumerate() {
        let acaba = if i + 1 == trechos.len() { acaba } else { usize::MAX };
        let trecho = &dados[de..de + tamanho];
        de += tamanho;
        let solto = sem_apertar(e.estilo, vez);
        // Nunca se escreve um FF antes de um byte acima de 8F.
        let marca = |p: usize| p + 2 < tamanho && trecho[p + 1] > 0x8f;
        if memchr::memchr_iter(0xff, trecho).any(marca) || memchr::memmem::find(trecho, &[0; ZEROS[1]][..ZEROS[usize::from(solto)]]).is_some() {
            return false;
        }
        let certo = if solto { p.trecho(Solta::nova(trecho), &mut contextos, &mut vez, quantas) } else { p.trecho(Contada::nova(trecho, acaba), &mut contextos, &mut vez, quantas) };
        if !certo {
            return false;
        }
    }
    true
}

type Contextos = [u8; 19];
/// O número de cada contexto, e a metade de baixo diz o que se espera dele.
const NO_COMECO: Contextos = [4 << 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3 << 1, 46 << 1];
const DO_SINAL: usize = 9;
const DE_REFINAR: usize = 14;
const DA_CORRIDA: usize = 17;
const SOLTO: usize = 18;

/// Que contexto cabe a um ponto, conforme os vizinhos que têm valor, em cada tipo de faixa.
static PESOS: [[u8; 256]; 3] = [pesos(0), pesos(1), pesos(2)];

const fn pesos(faixa: u8) -> [u8; 256] {
    let mut t = [0; 256];
    let mut i = 0;
    while i < 256 {
        let v = i as u16;
        let (lados, pilha, cantos) = ((v & (LESTE | OESTE)).count_ones(), (v & (NORTE | SUL)).count_ones(), (v >> 4).count_ones());
        let (h, v) = if faixa == 1 { (pilha, lados) } else { (lados, pilha) };
        t[i] = if faixa == 2 {
            match (cantos, h + v) {
                (0, n) => if n > 2 { 2 } else { n as u8 },
                (1, n) => 3 + if n > 2 { 2 } else { n as u8 },
                (2, 0) => 6,
                (2, _) => 7,
                _ => 8,
            }
        } else {
            match (h, v, cantos) {
                (2, ..) => 8,
                (1, 0, 0) => 5,
                (1, 0, _) => 6,
                (1, ..) => 7,
                (_, 2, _) => 4,
                (_, 1, _) => 3,
                (_, _, d) => if d > 2 { 2 } else { d as u8 },
            }
        };
        i += 1;
    }
    t
}

struct Pontos<'e> {
    e: &'e Bloco,
    passo: usize,
    /// Com uma beirada em volta.
    v: Vec<u16>,
    pesos: &'e [u8; 256],
}

impl Pontos<'_> {
    fn trecho<F: Fonte>(&mut self, mut f: F, c: &mut Contextos, vez: &mut u32, quantas: u32) -> bool {
        for falta in (0..quantas).rev() {
            if !f.cabe(INTEIRO) {
                return false;
            }
            match tipo(*vez) {
                0 => self.novos(&mut f, c),
                1 => self.refina(&mut f, c),
                _ => self.arruma(&mut f, c),
            }
            if tipo(*vez) == 2 && self.e.estilo & COM_MARCA != 0 && (0..4).fold(0, |n, _| n << 1 | f.bit(&mut c[SOLTO])) != 0b1010 && falta > 0 {
                return false;
            }
            if self.e.estilo & RECOMECA != 0 {
                *c = NO_COMECO;
            }
            *vez += 1;
        }
        let limites = if *vez == 3 * self.e.planos - 2 { INTEIRO } else { CORTADO };
        f.leu_tudo(limites) && f.cabe(limites)
    }

    /// Cada ponto, em faixas de quatro linhas, coluna por coluna.
    fn cada(&mut self, mut faz: impl FnMut(&mut Self, usize, u16)) {
        for faixa in (0..self.e.altura).step_by(4) {
            for x in 0..self.e.largura {
                for y in faixa..(faixa + 4).min(self.e.altura) {
                    let i = (y + 1) * self.passo + x + 1;
                    let v = self.olha(i, y);
                    faz(self, i, v);
                }
            }
        }
    }

    fn olha(&self, i: usize, y: usize) -> u16 {
        self.v[i] & if y % 4 == 3 && self.e.estilo & SEM_VER_EMBAIXO != 0 { !DE_BAIXO } else { !0 }
    }

    /// Quem tem vizinho com valor, e ainda não tem o seu.
    fn novos<F: Fonte>(&mut self, f: &mut F, c: &mut Contextos) {
        self.cada(|p, i, v| {
            if v & TEM_VALOR == 0 && v & VIZINHOS != 0 {
                p.v[i] |= VISTO;
                if f.bit(&mut c[usize::from(p.pesos[usize::from(v & VIZINHOS)])]) == 1 {
                    p.valor(f, c, i, v);
                }
            }
        });
    }

    fn refina<F: Fonte>(&mut self, f: &mut F, c: &mut Contextos) {
        self.cada(|p, i, v| {
            if v & (TEM_VALOR | VISTO) == TEM_VALOR {
                f.bit(&mut c[DE_REFINAR + if v & REFINADO != 0 { 2 } else { usize::from(v & VIZINHOS != 0) }]);
                p.v[i] |= REFINADO;
            }
        });
    }

    /// Os que sobraram. Quatro seguidos sem nada em volta se dizem de uma vez só.
    fn arruma<F: Fonte>(&mut self, f: &mut F, c: &mut Contextos) {
        let passo = self.passo;
        let quieto = |v: u16| v & (TEM_VALOR | VISTO | VIZINHOS) == 0;
        for faixa in (0..self.e.altura).step_by(4) {
            for x in 0..self.e.largura {
                let onde = |y: usize| (y + 1) * passo + x + 1;
                let mut y = faixa;
                if faixa + 4 <= self.e.altura && (faixa..faixa + 4).all(|y| quieto(self.olha(onde(y), y))) {
                    if f.bit(&mut c[DA_CORRIDA]) == 0 {
                        continue;
                    }
                    y += usize::from(f.bit(&mut c[SOLTO]) << 1 | f.bit(&mut c[SOLTO]));
                    let i = onde(y);
                    self.valor(f, c, i, self.olha(i, y));
                    y += 1;
                }
                for y in y..(faixa + 4).min(self.e.altura) {
                    let i = onde(y);
                    let v = self.olha(i, y);
                    if v & (TEM_VALOR | VISTO) == 0 && f.bit(&mut c[usize::from(self.pesos[usize::from(v & VIZINHOS)])]) == 1 {
                        self.valor(f, c, i, v);
                    }
                }
            }
        }
        self.v.iter_mut().for_each(|v| *v &= !VISTO);
    }

    /// O ponto passa a ter valor: lê-se o sinal dele, e os vizinhos ficam sabendo.
    fn valor<F: Fonte>(&mut self, f: &mut F, c: &mut Contextos, i: usize, v: u16) {
        let de = |vizinho: u16| if v & vizinho == 0 { 0 } else if v & vizinho << NEGATIVO == 0 { 1 } else { -1i8 };
        let (h, w) = ((de(LESTE) + de(OESTE)).signum(), (de(NORTE) + de(SUL)).signum());
        let (contexto, troca) = match (h, w) {
            (1, _) => (3 + w, 0),
            (-1, _) => (3 - w, 1),
            (_, -1) => (1, 1),
            _ => (w, 0),
        };
        let negativo = f.sinal(&mut c[DO_SINAL + contexto as usize], troca) == 1;
        self.v[i] |= TEM_VALOR;
        let p = self.passo;
        for (j, eu) in [(i - 1, LESTE), (i + 1, OESTE), (i - p, SUL), (i + p, NORTE)] {
            self.v[j] |= if negativo { eu | eu << NEGATIVO } else { eu };
        }
        for (j, eu) in [(i - p - 1, SUDESTE), (i - p + 1, SUDOESTE), (i + p - 1, NORDESTE), (i + p + 1, NOROESTE)] {
            self.v[j] |= eu;
        }
    }
}

trait Fonte {
    fn bit(&mut self, contexto: &mut u8) -> u8;
    fn sinal(&mut self, contexto: &mut u8, troca: u8) -> u8;
    /// Não se leu muito mais do que há.
    fn cabe(&self, limites: [usize; 2]) -> bool;
    fn leu_tudo(&self, limites: [usize; 2]) -> bool;
}

/// Os bits escritos com conta: os que se esperam gastam menos que um bit cada um.
struct Contada<'a> {
    b: &'a [u8],
    i: usize,
    c: u32,
    a: u32,
    faltam: u32,
    alem: usize,
    acaba: usize,
    /// Quantos bits gastou o que só se esperou.
    resto: u32,
}

impl<'a> Contada<'a> {
    fn nova(b: &'a [u8], acaba: usize) -> Self {
        let mut n = Self { b, i: 0, c: u32::from(b.first().copied().unwrap_or(0xff)) << 16, a: 0x8000, faltam: 0, alem: 0, acaba, resto: 0 };
        n.byte();
        n.c <<= 7;
        n.faltam -= 7;
        n
    }

    fn em(&self, i: usize) -> u32 {
        self.b.get(i).map_or(0xff, |b| u32::from(*b))
    }

    fn byte(&mut self) {
        let proximo = self.em(self.i + 1);
        if self.em(self.i) == 0xff {
            if proximo > 0x8f {
                self.c += 0xff00;
                self.faltam = 8;
                self.alem += 1;
                return;
            }
            self.c += proximo << 9;
            self.faltam = 7;
        } else {
            self.c += proximo << 8;
            self.faltam = 8;
        }
        self.i += 1;
    }

    fn enche(&mut self) {
        while self.a & 0x8000 == 0 {
            if self.faltam == 0 {
                self.byte();
            }
            self.a <<= 1;
            self.c <<= 1;
            self.faltam -= 1;
        }
    }
}

impl Fonte for Contada<'_> {
    #[inline]
    fn bit(&mut self, contexto: &mut u8) -> u8 {
        let (qe, mais, menos, troca) = PASSOS[usize::from(*contexto >> 1)];
        let (esperado, qe) = (*contexto & 1, u32::from(qe));
        self.a -= qe;
        if self.alem >= self.acaba {
            if self.a & 0x8000 == 0 {
                let bits = self.a.leading_zeros() - 16;
                self.resto += bits;
                self.a <<= bits;
                *contexto = mais << 1 | esperado;
            }
            return esperado;
        }
        let mudou = if self.c >> 16 < qe {
            let raro = self.a >= qe;
            self.a = qe;
            raro
        } else {
            self.c -= qe << 16;
            if self.a & 0x8000 != 0 {
                return esperado;
            }
            self.a < qe
        };
        self.enche();
        *contexto = if mudou { menos << 1 | (esperado ^ troca) } else { mais << 1 | esperado };
        esperado ^ u8::from(mudou)
    }

    fn sinal(&mut self, contexto: &mut u8, troca: u8) -> u8 {
        self.bit(contexto) ^ troca
    }

    fn cabe(&self, [passa, _]: [usize; 2]) -> bool {
        self.b.len() <= CURTO || if self.alem >= self.acaba { self.resto <= RESTO } else { self.alem <= passa }
    }

    fn leu_tudo(&self, [_, sobra]: [usize; 2]) -> bool {
        self.i + sobra >= self.b.len()
    }
}

/// Os bits escritos um a um. Depois de um FF vêm só sete.
struct Solta<'a> {
    b: &'a [u8],
    i: usize,
    faltam: u32,
    este: u8,
}

impl<'a> Solta<'a> {
    fn nova(b: &'a [u8]) -> Self {
        Self { b, i: 0, faltam: 0, este: 0 }
    }
}

impl Fonte for Solta<'_> {
    fn bit(&mut self, _: &mut u8) -> u8 {
        if self.faltam == 0 {
            self.faltam = if self.este == 0xff { 7 } else { 8 };
            self.este = self.b.get(self.i).copied().unwrap_or(0xff);
            self.i += 1;
        }
        self.faltam -= 1;
        self.este >> self.faltam & 1
    }

    fn sinal(&mut self, contexto: &mut u8, _: u8) -> u8 {
        self.bit(contexto)
    }

    fn cabe(&self, _: [usize; 2]) -> bool {
        self.i <= self.b.len() + SOLTO_DEMAIS
    }

    fn leu_tudo(&self, _: [usize; 2]) -> bool {
        self.i + SOLTO_DEMAIS >= self.b.len()
    }
}

/// A tabela da norma: quanto vale o bit raro, para onde se vai depois do esperado e depois do raro, e se o esperado muda.
const PASSOS: [(u16, u8, u8, u8); 47] = [
    (0x5601, 1, 1, 1), (0x3401, 2, 6, 0), (0x1801, 3, 9, 0), (0x0ac1, 4, 12, 0), (0x0521, 5, 29, 0), (0x0221, 38, 33, 0),
    (0x5601, 7, 6, 1), (0x5401, 8, 14, 0), (0x4801, 9, 14, 0), (0x3801, 10, 14, 0), (0x3001, 11, 17, 0), (0x2401, 12, 18, 0),
    (0x1c01, 13, 20, 0), (0x1601, 29, 21, 0), (0x5601, 15, 14, 1), (0x5401, 16, 14, 0), (0x5101, 17, 15, 0), (0x4801, 18, 16, 0),
    (0x3801, 19, 17, 0), (0x3401, 20, 18, 0), (0x3001, 21, 19, 0), (0x2801, 22, 19, 0), (0x2401, 23, 20, 0), (0x2201, 24, 21, 0),
    (0x1c01, 25, 22, 0), (0x1801, 26, 23, 0), (0x1601, 27, 24, 0), (0x1401, 28, 25, 0), (0x1201, 29, 26, 0), (0x1101, 30, 27, 0),
    (0x0ac1, 31, 28, 0), (0x09c1, 32, 29, 0), (0x08a1, 33, 30, 0), (0x0521, 34, 31, 0), (0x0441, 35, 32, 0), (0x02a1, 36, 33, 0),
    (0x0221, 37, 34, 0), (0x0141, 38, 35, 0), (0x0111, 39, 36, 0), (0x0085, 40, 37, 0), (0x0049, 41, 38, 0), (0x0025, 42, 39, 0),
    (0x0015, 43, 40, 0), (0x0009, 44, 41, 0), (0x0005, 45, 42, 0), (0x0001, 45, 43, 0), (0x5601, 46, 46, 0),
];
