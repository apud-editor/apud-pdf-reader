//! Conferir uma letra guardada sem apertar. Nada no PDF prova que ela veio inteira, mas ela mesma é feita de tabelas, ou de
//! comandos, que têm de fazer sentido: lê-se tudo como quem vai desenhar, só que sem desenhar.

use super::abrir::maior_buraco;
use std::borrow::Cow;

fn dois(b: &[u8], i: usize) -> Option<usize> {
    Some(usize::from(u16::from_be_bytes(b.get(i..i.checked_add(2)?)?.try_into().ok()?)))
}

fn com_sinal(b: &[u8], i: usize) -> Option<i32> {
    dois(b, i).map(|n| i32::from(n as u16 as i16))
}

fn quatro(b: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_be_bytes(b.get(i..i.checked_add(4)?)?.try_into().ok()?))
}

/// `exata`: tem o tamanho que diz ter.
pub fn inteira(b: &[u8], exata: bool) -> bool {
    match b {
        [0, 1, 0, 0, ..] | [b't', b'r', b'u', b'e', ..] | [b'O', b'T', b'T', b'O', ..] => de_tabelas(b, 0, exata) == Some(true),
        // Várias letras num arquivo só: vale a primeira.
        [b't', b't', b'c', b'f', ..] => quatro(b, 12).and_then(|n| de_tabelas(b, n as usize, exata)) == Some(true),
        [b'%', b'!', ..] | [0x80, 1, ..] => tipo1(b).is_some(),
        [1, _, _, 1..=4, ..] => cff(b).is_some(),
        _ => false,
    }
}

struct Tabela<'a> {
    nome: [u8; 4],
    de: usize,
    dados: &'a [u8],
    /// A conta que a letra traz dela bate.
    bate: bool,
}

/// A letra TrueType, ou OpenType: uma lista de tabelas, com uma conta para cada uma.
fn de_tabelas(b: &[u8], comeco: usize, exata: bool) -> Option<bool> {
    let quantas = dois(b, comeco.checked_add(4)?)?;
    let mut tabelas: Vec<Tabela> = Vec::new();
    for i in (0..quantas).map(|i| comeco + 12 + i * 16) {
        // Há quem diga que há uma a mais do que há.
        if tabelas.iter().any(|t| t.de < i + 16 && t.de > comeco) {
            break;
        }
        let nome = quatro(b, i)?.to_be_bytes();
        let (conta, de, tamanho) = (quatro(b, i + 4)?, quatro(b, i + 8)? as usize, quatro(b, i + 12)? as usize);
        if !nome.iter().all(|c| matches!(c, b' '..=b'~')) || de > b.len() || de.checked_add(tamanho)? > b.len() + 3 {
            return None;
        }
        let dados = &b[de..(de + tamanho).min(b.len())];
        let mut soma = dados.chunks(4).fold(0u32, |s, c| s.wrapping_add((0..4).fold(0, |n, i| n << 8 | u32::from(*c.get(i).unwrap_or(&0)))));
        if &nome == b"head" {
            soma = soma.wrapping_sub(quatro(dados, 8)?);
        }
        tabelas.push(Tabela { nome, de, dados, bate: soma == conta });
    }
    tabelas.sort_by_key(|t| t.de);
    // Há programas que não refazem as contas quando tiram as letras que não se usam: sozinha, a conta errada não prova nada.
    // Mas eles mexem em várias tabelas, e um estrago, em uma só, ou nas que estão juntas.
    let erradas: Vec<usize> = (0..tabelas.len()).filter(|i| !tabelas[*i].bate).collect();
    let nome = |i: usize| &tabelas[i].nome;
    let que_se_ve = |i: &usize| matches!(nome(*i), b"glyf" | b"loca" | b"hmtx" | b"hhea" | b"maxp" | b"CFF " | b"cmap");
    let do_corte = |i: &&usize| matches!(nome(**i), b"glyf" | b"loca");
    let juntas = erradas.windows(2).all(|v| v[1] == v[0] + 1);
    let estragou = matches!(erradas.len(), 1..=3) && juntas && tabelas.len() > erradas.len() + 3 && erradas.iter().any(que_se_ve) && erradas.iter().filter(do_corte).count() < 2;
    // Um buraco que começa no fim de uma e acaba no começo da outra. Só a "cvt" pode começar com zeros.
    let zeros = |b: &mut dyn Iterator<Item = &u8>| b.take_while(|c| **c == 0).count() >= 16;
    let emenda = erradas.windows(2).any(|v| v[1] == v[0] + 1 && nome(v[1]) != b"cvt " && zeros(&mut tabelas[v[0]].dados.iter().rev()) && zeros(&mut tabelas[v[1]].dados.iter()));
    // Quando são muitas, ou se conferem por dentro.
    Some(!(estragou || emenda || !exata && !erradas.is_empty()) && erradas.iter().all(|i| faz_sentido(&tabelas, *i).is_some()))
}

fn faz_sentido(tabelas: &[Tabela], qual: usize) -> Option<()> {
    let de = |nome: &[u8; 4]| tabelas.iter().find(|t| &t.nome == nome).map(|t| t.dados);
    let t = &tabelas[qual];
    let b = t.dados;
    let certo = match &t.nome {
        b"head" => quatro(b, 12)? == 0x5f0f_3cf5 && (16..=16_384).contains(&dois(b, 18)?) && dois(b, 50)? <= 1,
        b"hhea" => dois(b, 0)? == 1 && dois(b, 34)? > 0 && b[24..34].iter().all(|c| *c == 0),
        b"maxp" => matches!(quatro(b, 0)?, 0x0001_0000 | 0x0000_5000) && dois(b, 4)? > 0,
        b"loca" | b"glyf" => desenhos(de(b"loca")?, de(b"glyf")?, dois(de(b"head")?, 50)? == 0, dois(de(b"maxp")?, 4)?).is_some(),
        b"hmtx" => {
            let (largas, em) = (dois(de(b"hhea")?, 34)?, dois(de(b"head")?, 18)?);
            b.chunks_exact(4).take(largas).all(|c| dois(c, 0).is_some_and(|n| n <= em * 8))
        }
        b"fpgm" | b"prep" => programa(b),
        b"CFF " => cff(b).is_some(),
        b"cmap" => dois(b, 0)? == 0 && (0..dois(b, 2)?).all(|i| quatro(b, 8 + i * 8).and_then(|de| lista(b.get(de as usize..)?)).is_some()),
        _ => true,
    };
    // Nestas, os zeros seguidos não são comuns.
    let furada = matches!(&t.nome, b"glyf" | b"CFF " | b"fpgm" | b"prep") && maior_buraco(b).is_some_and(|(p, n)| n >= 16 && p > 0 && p + n < b.len());
    (certo && !furada).then_some(())
}

/// Que desenho tem cada letra. Na lista mais comum, as letras vêm em trechos, um depois do outro, até o último de todos.
fn lista(b: &[u8]) -> Option<()> {
    let certa = match dois(b, 0)? {
        4 => {
            let trechos = dois(b, 6)? / 2;
            let fim = |i: usize| dois(b, 14 + i * 2);
            let comeco = |i: usize| dois(b, 16 + (trechos + i) * 2);
            (0..trechos).all(|i| comeco(i) <= fim(i) && (i == 0 || fim(i - 1) <= comeco(i))) && comeco(trechos.checked_sub(1)?).is_some()
        }
        tipo => tipo <= 14,
    };
    certa.then_some(())
}

/// O desenho de cada letra, um depois do outro, e a lista de onde cada um começa.
fn desenhos(lugares: &[u8], b: &[u8], curtos: bool, quantos: usize) -> Option<()> {
    let lugar = |i: usize| if curtos { dois(lugares, i * 2).map(|n| n * 2) } else { quatro(lugares, i * 4).map(|n| n as usize) };
    let mut de = lugar(0)?;
    for i in 0..quantos {
        let Some(ate) = lugar(i + 1) else { return Some(()) };
        if ate > de {
            desenho(b.get(de..ate)?, quantos)?;
        } else if ate < de {
            return None;
        }
        de = ate;
    }
    Some(())
}

/// Quantos passos um ponto pode estar fora dos cantos que o desenho diz ter.
const FORA_DO_CANTO: i32 = 16;

fn desenho(g: &[u8], quantos: usize) -> Option<()> {
    let contornos = com_sinal(g, 0)?;
    let mut i = 10;
    if contornos < 0 {
        // Feito de outros desenhos.
        loop {
            let como = dois(g, i)?;
            if dois(g, i + 2)? >= quantos {
                return None;
            }
            i += 4 + if como & 1 != 0 { 4 } else { 2 } + if como & 8 != 0 { 2 } else if como & 0x40 != 0 { 4 } else if como & 0x80 != 0 { 8 } else { 0 };
            if como & 0x20 == 0 {
                return (i <= g.len()).then_some(());
            }
        }
    }
    let mut pontos = 0;
    for _ in 0..contornos {
        let fim = dois(g, i)? + 1;
        if fim < pontos {
            return None;
        }
        pontos = fim;
        i += 2;
    }
    if pontos == 0 {
        // Quem tira uma letra que não se usa a deixa vazia, ou toda em zeros.
        return (contornos > 0 || g.iter().all(|c| *c == 0)).then_some(());
    }
    i += 2 + dois(g, i)?;
    // Primeiro, como se diz cada ponto; depois, onde ele fica, contado a partir do que veio antes.
    let mut jeitos = Vec::new();
    while jeitos.len() < pontos {
        let jeito = *g.get(i)?;
        let vezes = if jeito & 8 != 0 { usize::from(*g.get(i + 1)?) } else { 0 };
        i += 1 + usize::from(jeito & 8 != 0);
        jeitos.extend(std::iter::repeat_n(jeito, 1 + vezes));
        if jeito & 0x80 != 0 {
            return None;
        }
    }
    if jeitos.len() > pontos {
        return None;
    }
    for (eixo, (curto, igual)) in [(2, 16), (4, 32)].into_iter().enumerate() {
        let (mut v, mut menor, mut maior) = (0, i32::MAX, i32::MIN);
        for jeito in &jeitos {
            if jeito & curto != 0 {
                let n = i32::from(*g.get(i)?);
                v += if jeito & igual != 0 { n } else { -n };
                i += 1;
            } else if jeito & igual == 0 {
                v += com_sinal(g, i)?;
                i += 2;
            }
            (menor, maior) = (menor.min(v), maior.max(v));
        }
        if (com_sinal(g, 2 + eixo * 2)? - menor).abs().max((com_sinal(g, 6 + eixo * 2)? - maior).abs()) > FORA_DO_CANTO {
            return None;
        }
    }
    Some(())
}

/// As contas que ajeitam o desenho no tamanho pequeno: comandos de um byte, e alguns levam números.
fn programa(b: &[u8]) -> bool {
    let mut i = 0;
    while let Some(c) = b.get(i) {
        let quantos = || b.get(i + 1).map_or(0, |n| usize::from(*n));
        i += 1 + match c {
            0x40 => 1 + quantos(),
            0x41 => 1 + 2 * quantos(),
            0xb0..=0xb7 => usize::from(c - 0xaf),
            0xb8..=0xbf => 2 * usize::from(c - 0xb7),
            0x28 | 0x7b | 0x83 | 0x84 | 0x8f | 0x90 | 0x93..=0xaf => return false,
            _ => 0,
        };
    }
    true
}

/// A letra CFF. Quem a lê já confere cada comando e quantos números ele leva.
fn cff(b: &[u8]) -> Option<()> {
    struct Nada;
    impl ttf_parser::OutlineBuilder for Nada {
        fn move_to(&mut self, _: f32, _: f32) {}
        fn line_to(&mut self, _: f32, _: f32) {}
        fn quad_to(&mut self, _: f32, _: f32, _: f32, _: f32) {}
        fn curve_to(&mut self, _: f32, _: f32, _: f32, _: f32, _: f32, _: f32) {}
        fn close(&mut self) {}
    }
    let letra = ttf_parser::cff::Table::parse(b)?;
    for i in 0..letra.number_of_glyphs() {
        match letra.outline(ttf_parser::GlyphId(i), &mut Nada) {
            Ok(_) | Err(ttf_parser::CFFError::ZeroBBox) => {}
            Err(_) => return None,
        }
    }
    Some(())
}

/// Tira o disfarce das letras Type 1: cada byte se lê com os que vieram antes.
fn sem_disfarce(b: &[u8], mut chave: u16, pula: usize) -> Vec<u8> {
    let claro = b.iter().map(|c| {
        let v = c ^ (chave >> 8) as u8;
        chave = (u16::from(*c).wrapping_add(chave)).wrapping_mul(52_845).wrapping_add(22_719);
        v
    });
    claro.skip(pula).collect()
}

/// A letra Type 1 pode vir em pedaços, cada um com o seu tamanho.
fn sem_pedacos(b: &[u8]) -> Option<Vec<u8>> {
    let mut junto = Vec::new();
    let mut i = 0;
    while let Some([0x80, 1 | 2, tamanho @ ..]) = b.get(i..i + 6) {
        let ate = (i + 6).checked_add(u32::from_le_bytes(tamanho.try_into().ok()?) as usize)?;
        junto.extend_from_slice(b.get(i + 6..ate)?);
        i = ate;
    }
    Some(junto)
}

/// A letra Type 1: um texto, e depois dele, disfarçado, o desenho de cada letra.
fn tipo1(b: &[u8]) -> Option<()> {
    let b = if b[0] == 0x80 { sem_pedacos(b)?.into() } else { Cow::Borrowed(b) };
    let texto = memchr::memmem::find(&b, b"eexec")? + 5;
    if b[..texto].iter().any(|c| matches!(c, 0..=8 | 11 | 14..=31 | 127)) {
        return None;
    }
    let escuro = b[texto..].trim_ascii_start();
    let claro = if escuro.iter().take(4).all(u8::is_ascii_hexdigit) {
        let meios: Vec<u8> = escuro.iter().filter_map(|c| (*c as char).to_digit(16)).map(|d| d as u8).collect();
        sem_disfarce(&meios.chunks_exact(2).map(|p| p[0] << 4 | p[1]).collect::<Vec<_>>(), 55_665, 4)
    } else {
        sem_disfarce(escuro, 55_665, 4)
    };
    let mut p = Palavras { b: &claro, i: 0 };
    let (mut pula, mut antes, mut letras) = (4, None, 0);
    while let Some(palavra) = p.proxima() {
        match (palavra, antes) {
            (b"/lenIV", _) => pula = p.numero()?,
            (b"closefile", _) => break,
            (b"RD" | b"-|", Some(tamanho)) => {
                let de = p.i + 1;
                p.i = de.checked_add(tamanho)?;
                comandos(&sem_disfarce(claro.get(de..p.i)?, 4330, pula))?;
                letras += 1;
                // Depois de um vem outro, escrito do mesmo jeito, ou acaba a lista.
                let mut q = Palavras { ..p };
                let mut proxima = q.proxima()?;
                while matches!(proxima, b"ND" | b"|-" | b"NP" | b"|" | b"noaccess" | b"readonly" | b"def" | b"put") {
                    proxima = q.proxima()?;
                }
                if proxima == b"dup" {
                    proxima = q.proxima()?;
                }
                let outra = proxima != b"/CharStrings" && (proxima[0] == b'/' || numero(proxima).is_some());
                let certa = if outra { proxima == b"2" || q.numero().is_some() && matches!(q.proxima()?, b"RD" | b"-|") } else { proxima.iter().all(u8::is_ascii_graphic) };
                if !certa {
                    return None;
                }
            }
            _ => {}
        }
        antes = numero(palavra);
    }
    (letras > 0).then_some(())
}

fn numero(palavra: &[u8]) -> Option<usize> {
    std::str::from_utf8(palavra).ok()?.parse().ok()
}

struct Palavras<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> Palavras<'a> {
    fn proxima(&mut self) -> Option<&'a [u8]> {
        let branco = |c: &u8| matches!(c, 0 | b' ' | b'\t' | b'\r' | b'\n' | 12);
        self.i += self.b.get(self.i..)?.iter().take_while(|c| branco(c)).count();
        let resto = &self.b[self.i..];
        let ate = 1 + resto.get(1..)?.iter().take_while(|c| !branco(c) && !b"/{}[]()".contains(c)).count();
        self.i += ate;
        Some(&resto[..ate])
    }

    fn numero(&mut self) -> Option<usize> {
        numero(self.proxima()?)
    }
}

/// O desenho de uma letra Type 1: números, e depois deles o comando que os usa.
fn comandos(b: &[u8]) -> Option<()> {
    let mut i = 0;
    // Quantos números há, ou nada, se um pedaço que serve a várias letras mexeu neles.
    let mut ha = Some(0usize);
    while let Some(c) = b.get(i) {
        i += 1;
        let gasta = match c {
            32.. => {
                i += match c {
                    ..=246 => 0,
                    ..=254 => 1,
                    _ => 4,
                };
                ha = ha.map(|n| n + 1);
                continue;
            }
            10 | 11 => {
                ha = None;
                continue;
            }
            0 | 2 | 16.. if !matches!(c, 21 | 22 | 30 | 31) => return None,
            9 | 14 => 0,
            4 | 6 | 7 | 22 => 1,
            8 => 6,
            30 | 31 => 4,
            12 => {
                i += 1;
                match b.get(i - 1)? {
                    // A divisão deixa um número no lugar de dois.
                    12 => {
                        ha = ha.map(|n| n.saturating_sub(1));
                        continue;
                    }
                    16 | 17 => {
                        ha = None;
                        continue;
                    }
                    0 => 0,
                    1 | 2 => 6,
                    6 => 5,
                    7 => 4,
                    33 => 2,
                    _ => return None,
                }
            }
            _ => 2,
        };
        if ha.is_some_and(|n| n != gasta) {
            return None;
        }
        ha = Some(0);
    }
    (i <= b.len()).then_some(())
}

#[cfg(test)]
mod testes {
    use super::inteira;
    use lopdf::{Document, Object};

    const PASTA: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/pdfs/cobrir/diana/");

    /// As letras de um PDF de prova, como ficariam sem apertar.
    fn letras(pdf: &str, chave: &[u8]) -> Vec<Vec<u8>> {
        let pdf = Document::load(format!("{PASTA}{pdf}")).unwrap();
        let da_letra = |o: &Object| pdf.get_object(o.as_dict().ok()?.get(chave).ok()?.as_reference().ok()?).ok()?.as_stream().ok()?.decompressed_content().ok();
        pdf.objects.values().filter_map(da_letra).collect()
    }

    #[test]
    fn as_letras_dos_tres_tipos_se_leem_ate_o_fim() {
        let ttf = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/letra/archivo.ttf")).unwrap();
        let mut n = 7u32;
        let mut lixo = |b: &mut [u8]| b.iter_mut().for_each(|c| {
            n = n.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            *c = (n >> 24) as u8;
        });
        // Num CFF pequeno, um quinto é o aviso de quem o fez, que não se vê.
        for (tipo, letras, cento) in [("TrueType", vec![ttf], 2), ("Type 1", letras("formulas-abracadas.pdf", b"FontFile"), 2), ("CFF", letras("formulas-ps.pdf", b"FontFile3"), 20)] {
            assert!(!letras.is_empty(), "{tipo}");
            let (mut passam, mut total) = (0, 0);
            for sa in letras {
                assert!(inteira(&sa, true) && !inteira(&sa[..sa.len() / 2], true) && !inteira(b"", true), "{tipo}");
                for (tamanho, zeros) in [(512, true), (512, false), (64, true), (64, false)] {
                    for de in (0..sa.len().saturating_sub(tamanho * 3)).step_by(sa.len() / 50) {
                        let mut b = sa.clone();
                        if zeros { b[de..de + tamanho].fill(0) } else { lixo(&mut b[de..de + tamanho]) }
                        passam += usize::from(b != sa && inteira(&b, true));
                        total += 1;
                    }
                }
            }
            assert!(total > 100 && passam * 100 <= total * cento, "{tipo}: {passam} de {total}");
        }
    }

    /// Um bloco que pega o fim da lista de letras e o começo da tabela seguinte deixa o texto todo ilegível.
    #[test]
    fn o_estrago_que_passa_de_uma_tabela_para_a_outra_aparece() {
        let ttf = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/letra/archivo.ttf")).unwrap();
        let numero = |i: usize| u32::from_be_bytes(ttf[i..i + 4].try_into().unwrap()) as usize;
        // A mesma letra, com as tabelas que não desenham nada logo depois da lista.
        let ordem = [b"head", b"hhea", b"maxp", b"OS/2", b"hmtx", b"cmap", b"post", b"name", b"loca", b"glyf"];
        let (mut sa, mut fim) = (ttf[..12 + ordem.len() * 16].to_vec(), 0);
        for nome in ordem {
            let i = (12..).step_by(16).find(|i| &ttf[*i..*i + 4] == nome).unwrap();
            let de = (sa.len() as u32).to_be_bytes();
            sa[i + 8..i + 12].copy_from_slice(&de);
            sa.extend(&ttf[numero(i + 8)..numero(i + 8) + numero(i + 12)]);
            fim = if nome == b"cmap" { sa.len() } else { fim };
            sa.resize(sa.len().next_multiple_of(4), 0);
        }
        assert!(inteira(&sa, true));
        // Até a tabela seguinte, e até a outra: a do meio só tem 32 bytes.
        for ate in [fim + 20, fim + 60] {
            let mut b = sa.clone();
            b[fim - 40..ate].iter_mut().zip(0..).for_each(|(c, i)| *c ^= (i * 37 + 11) as u8 | 1);
            assert!(!inteira(&b, true), "até {}", ate - fim);
        }
    }

    /// O tamanho de cada parte vem de dentro dela: nenhum número trocado pode derrubar a leitura.
    #[test]
    fn nenhum_lixo_a_derruba() {
        let mut todas = letras("formulas-abracadas.pdf", b"FontFile");
        todas.truncate(2);
        todas.push(letras("formulas-ps.pdf", b"FontFile3").swap_remove(0));
        todas.push(std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/letra/archivo.ttf")).unwrap());
        for sa in todas {
            for i in (0..400).chain((400..sa.len()).step_by(sa.len() / 100)) {
                for v in [0, 1, 0x7f, 0xff] {
                    let mut b = sa.clone();
                    b[i] = v;
                    inteira(&b, true);
                    inteira(&b[i..], true);
                }
            }
        }
    }
}
