//! Conferir um JPEG sem o desenhar. Os leitores desenham qualquer coisa a partir de um JPEG com defeito, e não avisam;
//! aqui se contam os quadradinhos: num JPEG inteiro, eles acabam junto com os bytes.

use super::abrir::tem_buraco;

/// Mais quadradinhos que isto só há em arquivo forjado.
const QUADROS_DEMAIS: usize = 1 << 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Foto {
    Inteira,
    /// Abre, mas falta ou mudou um pedaço.
    Defeito,
    /// Nem o começo se entende.
    Perdida,
}

struct Cor {
    id: u8,
    h: usize,
    v: usize,
    /// Quantos quadros por linha e por coluna, contando os que completam o último grupo.
    largo: usize,
    alto: usize,
    /// Só no jeito progressivo: que valores de cada quadro já não são zero.
    vistos: Vec<u64>,
    /// A tabela dos passos desta cor.
    passos: usize,
    /// O tom do quadro anterior: cada um só diz a diferença.
    anterior: i64,
}

struct Moldura {
    progressivo: bool,
    largura: usize,
    altura: usize,
    cores: Vec<Cor>,
}

/// Para cada 16 bits, o sinal e quantos bits ele ocupa. Zero bits: não existe.
type Tabela = Vec<(u8, u8)>;

/// Por quanto se multiplica cada um dos 64 valores de um quadro.
type Passos = [i64; 64];

/// Nenhum ponto passa do preto ou do branco. Depois de um defeito, os valores são ao acaso, e muitos passam.
fn cabe(valor: i64, passo: i64) -> bool {
    valor.abs().saturating_mul(passo) <= 1024 + passo
}

/// `comprida`: tem mais bytes do que diz ter, e o que sobrar no fim não é enchimento.
pub fn conferir(b: &[u8], comprida: bool) -> Foto {
    let Some(comeco) = b.windows(3).take(64).position(|j| j == [0xff, 0xd8, 0xff]) else { return Foto::Perdida };
    let b = &b[comeco..];
    let mut i = 2;
    let mut moldura: Option<Moldura> = None;
    let mut tabelas: [[Option<Tabela>; 4]; 2] = Default::default();
    let mut passos = [[0; 64]; 4];
    let mut intervalo = 0;
    let mut varreduras = 0;
    let falhou = |varreduras: usize| if varreduras > 0 { Foto::Defeito } else { Foto::Perdida };
    loop {
        // Entre os pedaços pode haver bytes FF a mais.
        let Some(p) = b[i.min(b.len())..].iter().position(|c| *c != 0xff) else {
            // Sem a marca do fim, no jeito progressivo podiam faltar as últimas passadas.
            return if varreduras > 0 && moldura.is_some_and(|m| m.progressivo) { Foto::Defeito } else { falhou_se(varreduras == 0) };
        };
        if p == 0 {
            return falhou(varreduras);
        }
        let marca = b[i + p];
        i += p + 1;
        if marca == 0xd9 {
            return falhou_se(varreduras == 0);
        }
        if matches!(marca, 0x01 | 0xd0..=0xd7) {
            continue;
        }
        let Some(tamanho) = b.get(i..i + 2).map(|n| usize::from(n[0]) << 8 | usize::from(n[1])).filter(|n| *n >= 2) else { return falhou(varreduras) };
        let Some(dados) = b.get(i + 2..i + tamanho) else { return falhou(varreduras) };
        i += tamanho;
        match marca {
            0xc0..=0xc2 => {
                let Some(m) = Moldura::de(dados, marca == 0xc2) else { return falhou(varreduras) };
                moldura = Some(m);
            }
            0xc4 => {
                if por_tabelas(dados, &mut tabelas).is_none() {
                    return falhou(varreduras);
                }
            }
            0xdb => {
                if por_passos(dados, &mut passos).is_none() {
                    return falhou(varreduras);
                }
            }
            // Os jeitos raros não se conferem: basta terem fim.
            0xc3 | 0xc5..=0xcf => return if b.ends_with(&[0xff, 0xd9]) { Foto::Inteira } else { Foto::Defeito },
            0xdd if dados.len() >= 2 => intervalo = usize::from(dados[0]) << 8 | usize::from(dados[1]),
            0xda => {
                let Some(m) = moldura.as_mut() else { return Foto::Perdida };
                // Com a altura por dizer, ou grande demais, não há conta a fazer.
                if m.altura == 0 || m.cores.is_empty() {
                    return Foto::Inteira;
                }
                let Some(andou) = varrer(&b[i..], dados, m, (&tabelas, &passos), intervalo, comprida) else { return Foto::Defeito };
                i += andou;
                varreduras += 1;
            }
            _ => {}
        }
    }
}

fn falhou_se(vazio: bool) -> Foto {
    if vazio { Foto::Perdida } else { Foto::Inteira }
}

impl Moldura {
    fn de(d: &[u8], progressivo: bool) -> Option<Self> {
        let dois = |i: usize| Some(usize::from(*d.get(i)?) << 8 | usize::from(*d.get(i + 1)?));
        let (altura, largura, quantas) = (dois(1)?, dois(3)?, usize::from(*d.get(5)?));
        if largura == 0 || !matches!(quantas, 1..=4) {
            return None;
        }
        let ditas: Vec<_> = d.get(6..6 + quantas * 3)?.chunks_exact(3).map(|c| (c[0], usize::from(c[1] >> 4), usize::from(c[1] & 15), usize::from(c[2]))).collect();
        if ditas.iter().any(|(_, h, v, t)| !(1..=4).contains(h) || !(1..=4).contains(v) || *t > 3) {
            return None;
        }
        let (hm, vm) = (ditas.iter().map(|c| c.1).max()?, ditas.iter().map(|c| c.2).max()?);
        let (grupos_l, grupos_a) = (largura.div_ceil(8 * hm), altura.div_ceil(8 * vm));
        let total: usize = ditas.iter().map(|c| grupos_l * c.1 * grupos_a * c.2).sum();
        let cores = ditas.into_iter().map(|(id, h, v, passos)| {
            let (largo, alto) = (grupos_l * h, grupos_a * v);
            Cor { id, h, v, largo, alto, vistos: if progressivo && total <= QUADROS_DEMAIS { vec![0; largo * alto] } else { Vec::new() }, passos, anterior: 0 }
        });
        Some(Self { progressivo, largura, altura, cores: if total <= QUADROS_DEMAIS { cores.collect() } else { Vec::new() } })
    }
}

fn por_passos(mut d: &[u8], passos: &mut [Passos; 4]) -> Option<()> {
    while !d.is_empty() {
        let (dobro, qual) = (usize::from(d[0] >> 4).min(1) + 1, usize::from(d[0] & 15));
        let ditos = d.get(1..1 + 64 * dobro)?;
        let t = passos.get_mut(qual)?;
        ditos.chunks(dobro).zip(t).for_each(|(c, p)| *p = c.iter().fold(0, |n, c| n << 8 | i64::from(*c)));
        d = &d[1 + 64 * dobro..];
    }
    Some(())
}

fn por_tabelas(mut d: &[u8], tabelas: &mut [[Option<Tabela>; 4]; 2]) -> Option<()> {
    while !d.is_empty() {
        let (classe, qual) = (usize::from(d[0] >> 4), usize::from(d[0] & 15));
        let quantos = d.get(1..17)?;
        let total: usize = quantos.iter().map(|n| usize::from(*n)).sum();
        let sinais = d.get(17..17 + total)?;
        let mut t: Tabela = vec![(0, 0); 1 << 16];
        let (mut codigo, mut k) = (0usize, 0);
        for (menos_um, n) in quantos.iter().enumerate() {
            let sobra = 15 - menos_um;
            for _ in 0..*n {
                t.get_mut(codigo << sobra..(codigo + 1) << sobra)?.fill((sinais[k], menos_um as u8 + 1));
                codigo += 1;
                k += 1;
            }
            codigo <<= 1;
        }
        *tabelas.get_mut(classe)?.get_mut(qual)? = Some(t);
        d = &d[17 + total..];
    }
    Some(())
}

/// Os bits de uma varredura, sem os zeros que acompanham cada FF.
struct Bits<'a> {
    b: &'a [u8],
    i: usize,
    guarda: u64,
    tem: u32,
    /// Bits inventados, depois do fim.
    faltam: u32,
}

impl Bits<'_> {
    fn encher(&mut self) {
        while self.tem <= 48 {
            let c = match self.b.get(self.i) {
                Some(0xff) if self.b.get(self.i + 1) == Some(&0) => {
                    self.i += 2;
                    0xff
                }
                Some(0xff) | None => {
                    self.faltam += 8;
                    0
                }
                Some(&c) => {
                    self.i += 1;
                    c
                }
            };
            self.guarda = self.guarda << 8 | u64::from(c);
            self.tem += 8;
        }
    }

    fn ler(&mut self, n: u32) -> Option<u32> {
        if n == 0 {
            return Some(0);
        }
        self.encher();
        self.tem -= n;
        (self.tem >= self.faltam).then_some((self.guarda >> self.tem) as u32 & ((1u32 << n) - 1))
    }

    fn sinal(&mut self, t: &Tabela) -> Option<u8> {
        self.encher();
        let (sinal, bits) = t[(self.guarda >> (self.tem - 16)) as usize & 0xffff];
        self.tem -= u32::from(bits);
        (bits > 0 && self.tem >= self.faltam).then_some(sinal)
    }

    /// O fim de um trecho: o que sobra do último byte é só enchimento, e não ficou nenhum byte por ler.
    fn acabou(&mut self) -> bool {
        let sobra = self.tem - self.faltam;
        (self.guarda, self.tem, self.faltam) = (0, 0, 0);
        sobra < 8 && (self.i >= self.b.len() || self.b[self.i] == 0xff)
    }
}

/// Uma passada pela imagem. Devolve quantos bytes ela ocupa, se tudo bateu.
fn varrer(b: &[u8], cabeca: &[u8], m: &mut Moldura, (tabelas, passos): (&[[Option<Tabela>; 4]; 2], &[Passos; 4]), intervalo: usize, comprida: bool) -> Option<usize> {
    let quantas = usize::from(*cabeca.first()?);
    let resto = cabeca.get(1 + quantas * 2..4 + quantas * 2)?;
    let (de, ate, alto, baixo) = (usize::from(resto[0]), usize::from(resto[1]), resto[2] >> 4, resto[2] & 15);
    let mut usa = Vec::new();
    for c in cabeca[1..1 + quantas * 2].chunks_exact(2) {
        let qual = m.cores.iter().position(|cor| cor.id == c[0])?;
        usa.push((qual, tabelas[0].get(usize::from(c[1] >> 4))?.as_ref(), tabelas[1].get(usize::from(c[1] & 15))?.as_ref()));
    }
    if usa.is_empty() || de > ate || ate > 63 || (m.progressivo && de > 0 && usa.len() > 1) {
        return None;
    }
    let (hm, vm) = (m.cores.iter().map(|c| c.h).max()?, m.cores.iter().map(|c| c.v).max()?);
    let sozinha = usa.len() == 1;
    let (colunas, linhas) = if sozinha {
        let c = &m.cores[usa[0].0];
        ((m.largura * c.h).div_ceil(8 * hm), (m.altura * c.v).div_ceil(8 * vm))
    } else {
        (m.largura.div_ceil(8 * hm), m.altura.div_ceil(8 * vm))
    };
    // Uma fila de zeros só é natural se, com estas tabelas, ela quer dizer "nada de novo aqui".
    let nada = |t: Option<&Tabela>, ac: bool| t.is_some_and(|t| t[0].1 > 0 && if ac && m.progressivo { t[0].0 & 15 == 0 && t[0].0 < 0xf0 } else { t[0].0 == 0 });
    let zeros_valem = alto > 0 || usa.iter().all(|(_, dc, ac)| (de > 0 || nada(*dc, false)) && (m.progressivo && de == 0 || nada(*ac, true)));
    let mut bits = Bits { b, i: 0, guarda: 0, tem: 0, faltam: 0 };
    let mut acabados = 0u32;
    let mut proximo_reinicio = 0u8;
    m.cores.iter_mut().for_each(|c| c.anterior = 0);
    for grupo in 0..colunas * linhas {
        if intervalo > 0 && grupo > 0 && grupo % intervalo == 0 {
            if !bits.acabou() || acabados > 0 {
                return None;
            }
            let ff = b[bits.i..].iter().take_while(|c| **c == 0xff).count();
            if ff == 0 || b.get(bits.i + ff) != Some(&(0xd0 + proximo_reinicio)) {
                return None;
            }
            bits.i += ff + 1;
            proximo_reinicio = (proximo_reinicio + 1) % 8;
            m.cores.iter_mut().for_each(|c| c.anterior = 0);
        }
        let (x, y) = (grupo % colunas, grupo / colunas);
        for &(qual, dc, ac) in &usa {
            let cor = &mut m.cores[qual];
            let (h, v) = if sozinha { (1, 1) } else { (cor.h, cor.v) };
            for n in 0..h * v {
                let onde = (y * v + n / h) * cor.largo + x * h + n % h;
                debug_assert!(onde < cor.largo * cor.alto);
                if !m.progressivo {
                    quadro_simples(&mut bits, dc?, ac?, &passos[cor.passos], &mut cor.anterior)?;
                } else if de == 0 {
                    if alto == 0 {
                        let n = u32::from(bits.sinal(dc?)?).min(16);
                        cor.anterior += valor(&mut bits, n)?;
                        if !cabe(cor.anterior << baixo, passos[cor.passos][0]) {
                            return None;
                        }
                    } else {
                        bits.ler(1)?;
                    }
                } else if alto == 0 {
                    primeira_vez(&mut bits, ac?, (de, ate, baixo), &passos[cor.passos], &mut acabados, &mut cor.vistos[onde])?;
                } else {
                    outra_vez(&mut bits, ac?, de, ate, &mut acabados, &mut cor.vistos[onde])?;
                }
            }
        }
    }
    // Há programas que completam a última faixa com quadros lisos, além da conta. Um buraco também faz sobrar quadros.
    if !m.progressivo && !comprida && !tem_buraco(&b[..bits.i]) {
        let mut demais = 0;
        while bits.b.get(bits.i).is_some_and(|c| *c != 0xff) || bits.tem - bits.faltam >= 8 {
            demais += 1;
            for &(qual, dc, ac) in &usa {
                for _ in 0..if sozinha { 1 } else { m.cores[qual].h * m.cores[qual].v } {
                    if bits.sinal(dc?)? != 0 || bits.sinal(ac?)? != 0 {
                        return None;
                    }
                }
            }
        }
        // Eles completam uma faixa; um número qualquer deles é o que sobra de um defeito.
        if demais % colunas > 0 {
            return None;
        }
    }
    let certo = bits.acabou() && acabados == 0 && (zeros_valem || !tem_buraco(&b[..bits.i]));
    certo.then_some(bits.i)
}

/// Um valor de `n` bits: os que começam com zero são os negativos.
fn valor(bits: &mut Bits, n: u32) -> Option<i64> {
    let v = i64::from(bits.ler(n)?);
    Some(if n > 0 && v < 1 << (n - 1) { v - (1 << n) + 1 } else { v })
}

fn quadro_simples(bits: &mut Bits, dc: &Tabela, ac: &Tabela, passos: &Passos, anterior: &mut i64) -> Option<()> {
    let n = u32::from(bits.sinal(dc)?);
    if n > 15 {
        return None;
    }
    *anterior += valor(bits, n)?;
    if !cabe(*anterior, passos[0]) {
        return None;
    }
    let mut k = 1;
    while k < 64 {
        let s = bits.sinal(ac)?;
        let (pula, n) = (usize::from(s >> 4), u32::from(s & 15));
        if n == 0 {
            if pula != 15 {
                return (pula == 0).then_some(());
            }
            k += 16;
            continue;
        }
        k += pula;
        if k > 63 || !cabe(valor(bits, n)?, passos[k]) {
            return None;
        }
        k += 1;
    }
    (k == 64).then_some(())
}

fn primeira_vez(bits: &mut Bits, ac: &Tabela, (de, ate, baixo): (usize, usize, u8), passos: &Passos, acabados: &mut u32, vistos: &mut u64) -> Option<()> {
    if *acabados > 0 {
        *acabados -= 1;
        return Some(());
    }
    let mut k = de;
    while k <= ate {
        let s = bits.sinal(ac)?;
        let (pula, n) = (usize::from(s >> 4), u32::from(s & 15));
        if n == 0 {
            if pula < 15 {
                *acabados = (1 << pula) - 1 + bits.ler(pula as u32)?;
                return Some(());
            }
            k += 16;
            continue;
        }
        k += pula;
        if k > ate || !cabe(valor(bits, n)? << baixo, passos[k]) {
            return None;
        }
        *vistos |= 1 << k;
        k += 1;
    }
    (k == ate + 1).then_some(())
}

fn outra_vez(bits: &mut Bits, ac: &Tabela, de: usize, ate: usize, acabados: &mut u32, vistos: &mut u64) -> Option<()> {
    let mut k = de;
    if *acabados == 0 {
        while k <= ate {
            let s = bits.sinal(ac)?;
            let (mut pula, n) = (usize::from(s >> 4), s & 15);
            if n > 1 {
                return None;
            }
            if n == 0 && pula < 15 {
                *acabados = (1 << pula) + bits.ler(pula as u32)?;
                break;
            }
            if n == 1 {
                bits.ler(1)?;
            }
            // Anda pelos zeros; por cada valor que já existia, há um bit a mais.
            loop {
                if k > ate {
                    return (n == 0 && pula == 0).then_some(());
                }
                if *vistos >> k & 1 == 1 {
                    bits.ler(1)?;
                } else {
                    if pula == 0 {
                        break;
                    }
                    pula -= 1;
                }
                k += 1;
            }
            if n == 1 {
                *vistos |= 1 << k;
            }
            k += 1;
        }
    }
    if *acabados > 0 {
        for k in k..=ate {
            if *vistos >> k & 1 == 1 {
                bits.ler(1)?;
            }
        }
        *acabados -= 1;
    }
    Some(())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::consertar::estragador::{com_zeros, lixo};
    use jpeg_encoder::{ColorType, Encoder, SamplingFactor};

    fn feito(progressivo: bool, amostra: SamplingFactor, cor: ColorType, reinicio: Option<u16>) -> Vec<u8> {
        let (l, a) = (203u16, 157u16);
        let cores = if cor == ColorType::Luma { 1 } else { 3 };
        let ruido = lixo(usize::from(l) * usize::from(a) * cores);
        let pontos: Vec<u8> = ruido.iter().enumerate().map(|(i, r)| (i / 400 % 256) as u8 / 2 + r / 8).collect();
        let mut v = Vec::new();
        let mut e = Encoder::new(&mut v, 80);
        e.set_progressive(progressivo);
        e.set_sampling_factor(amostra);
        if let Some(n) = reinicio {
            e.set_restart_interval(n);
        }
        e.encode(&pontos, l, a, cor).unwrap();
        v
    }

    #[test]
    fn separa_o_inteiro_do_que_tem_defeito() {
        let (mut calados, mut total) = (0, 0);
        for (progressivo, amostra, cor, reinicio) in [
            (false, SamplingFactor::F_2_2, ColorType::Rgb, None),
            (false, SamplingFactor::F_1_1, ColorType::Rgb, Some(7)),
            (false, SamplingFactor::F_1_1, ColorType::Luma, None),
            (true, SamplingFactor::F_2_2, ColorType::Rgb, None),
            (true, SamplingFactor::F_1_1, ColorType::Luma, None),
        ] {
            let sao = feito(progressivo, amostra, cor, reinicio);
            assert_eq!(conferir(&sao, false), Foto::Inteira, "{progressivo} {cor:?}");
            // Sem a marca do fim, os quadradinhos estão todos lá.
            assert_eq!(conferir(&sao[..sao.len() - 2], false), if progressivo { Foto::Defeito } else { Foto::Inteira });
            for i in 1..20 {
                let onde = 800 + (sao.len() - 1000) * i / 20;
                assert_eq!(conferir(&sao[..onde], false), Foto::Defeito, "corte {i}");
                total += 1;
                calados += usize::from(conferir(&com_zeros(&sao, onde, 64), false) == Foto::Inteira);
            }
        }
        assert!(calados * 20 <= total, "{calados} de {total} passaram por inteiros");
        assert_eq!(conferir(b"nada disso", false), Foto::Perdida);
        assert_eq!(conferir(&[0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xd9], false), Foto::Perdida);
    }

    #[test]
    fn nenhum_arquivo_torto_derruba_a_conta() {
        let sao = feito(true, SamplingFactor::F_2_2, ColorType::Rgb, None);
        for (i, r) in lixo(3000).into_iter().enumerate() {
            let mut v = sao.clone();
            let onde = i * 7919 % if i % 2 == 0 { 700 } else { v.len() };
            v[onde] = r;
            conferir(&v, false);
        }
    }
}
