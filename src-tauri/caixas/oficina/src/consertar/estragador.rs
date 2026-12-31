//! O estragador: pega um PDF são e o estraga de jeitos conhecidos, sempre iguais, para se contar quanto se recupera de
//! cada um (`medida.rs`). Só existe nos testes.

/// Um estrago e o arquivo que sai dele.
pub struct Estragado {
    pub nome: String,
    pub bytes: Vec<u8>,
}

/// De quanto em quanto se corta, em centésimos do arquivo.
const CORTES: std::ops::Range<usize> = 1..20;

pub fn estragos(sao: &[u8]) -> Vec<Estragado> {
    let mut saem = Vec::new();
    let mut sai = |nome: String, bytes: Vec<u8>| saem.push(Estragado { nome, bytes });
    for vinte_avos in CORTES {
        sai(format!("cortado em {}%", vinte_avos * 5), sao[..sao.len() * vinte_avos / 20].to_vec());
    }
    for (onde, tamanho) in [(1, 64), (3, 64), (5, 64), (7, 64), (9, 64), (2, 1024), (5, 1024), (8, 1024), (3, 4096), (7, 4096)] {
        sai(format!("{tamanho} zeros em {}%", onde * 10), com_zeros(sao, sao.len() * onde / 10, tamanho));
    }
    for (nome, como) in INDICES {
        sai(format!("índice {nome}"), como(sao));
    }
    for (nome, como) in QUEBRAS {
        sai(format!("quebras {nome}"), como(sao));
    }
    let decimos = |n: usize| sao.len() * n / 10;
    for n in [1, 5] {
        sai(format!("sem os primeiros {}%", n * 10), sao[decimos(n)..].to_vec());
    }
    for n in [3, 6] {
        let (de, ate) = (decimos(n), (decimos(n) + 1024).min(sao.len()));
        sai(format!("sem 1024 em {}%", n * 10), [&sao[..de], &sao[ate..]].concat());
        sai(format!("1024 repetidos em {}%", n * 10), [&sao[..ate], &sao[de..]].concat());
        sai(format!("1024 de lixo em {}%", n * 10), [&sao[..de], &lixo(ate - de), &sao[ate..]].concat());
    }
    sai("aberto e salvo como texto".into(), String::from_utf8_lossy(sao).into_owned().into_bytes());
    let lixo = lixo(5000);
    sai("lixo curto no começo".into(), [b"<br />\n<b>Warning</b>: sem permissao\n", sao].concat());
    sai("lixo no começo".into(), [&lixo, sao].concat());
    sai("lixo no fim".into(), [sao, &lixo].concat());
    for (tipo, marca) in [("catálogo", "/Catalog"), ("árvore", "/Pages"), ("página", "/Page"), ("letra", "/Font"), ("figura", "/Image"), ("pacote", "/ObjStm")] {
        if let Some(bytes) = sem_o_objeto(sao, marca) {
            sai(format!("sem {tipo}"), bytes);
        }
    }
    saem
}

/// Um estrago sorteado: o mesmo número dá sempre o mesmo.
pub fn sorteado(sao: &[u8], semente: u64) -> Estragado {
    let mut s = semente.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
    let mut sorteia = |ate: usize| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 8) as usize % ate.max(1)
    };
    let mut b = sao.to_vec();
    let (jeito, tamanho, de) = (sorteia(9), 1 << sorteia(14), sorteia(b.len()));
    let ate = (de + tamanho).min(b.len());
    let outro = sorteia(b.len() - (ate - de));
    let nome = match jeito {
        0 => {
            b[de..ate].fill(0);
            "zeros"
        }
        1 => {
            b[de..ate].fill(0xff);
            "tudo ligado"
        }
        2 => {
            b[de..ate].iter_mut().for_each(|c| *c = sorteia(256) as u8);
            "lixo"
        }
        3 => {
            let pedaco: Vec<u8> = b.drain(de..ate).collect();
            b.splice(outro..outro, pedaco);
            "fora do lugar"
        }
        4 => {
            b.drain(de..ate);
            "a menos"
        }
        5 => {
            b[de] ^= 1 << sorteia(8);
            "um ponto"
        }
        6 => {
            for _ in 0..3 {
                let de = sorteia(b.len());
                let ate = (de + tamanho).min(b.len());
                b[de..ate].fill(0);
            }
            "três buracos"
        }
        7 => {
            b.copy_within(outro..outro + (ate - de), de);
            "de outro lugar"
        }
        _ => {
            b.truncate(de);
            b.extend((0..tamanho).map(|_| sorteia(256) as u8));
            "cortado, com lixo"
        }
    };
    Estragado { nome: format!("{nome}, {tamanho} em {de}"), bytes: b }
}

type Jeito = (&'static str, fn(&[u8]) -> Vec<u8>);

const INDICES: [Jeito; 3] = [
    ("errado", |b| {
        let onde = ultimo(b, b"startxref").unwrap_or(b.len());
        [&b[..onde], b"startxref\n7\n%%EOF\n"].concat()
    }),
    ("apagado", |b| b[..comeco_do_indice(b)].to_vec()),
    ("em zeros", |b| {
        let (de, ate) = (comeco_do_indice(b), ultimo(b, b"startxref").unwrap_or(b.len()));
        let mut v = b.to_vec();
        v[de..ate.max(de)].fill(0);
        v
    }),
];

const QUEBRAS: [Jeito; 4] = [
    ("de Unix para Windows", |b| b.iter().flat_map(|&c| if c == b'\n' { vec![b'\r', b'\n'] } else { vec![c] }).collect()),
    ("de Unix para Windows, só as soltas", |b| {
        let solta = |i: usize| b[i] == b'\n' && (i == 0 || b[i - 1] != b'\r');
        (0..b.len()).flat_map(|i| if solta(i) { vec![b'\r', b'\n'] } else { vec![b[i]] }).collect()
    }),
    ("de Windows para Unix", |b| (0..b.len()).filter(|&i| !(b[i] == b'\r' && b.get(i + 1) == Some(&b'\n'))).map(|i| b[i]).collect()),
    ("de Mac para Unix", |b| b.iter().map(|&c| if c == b'\r' { b'\n' } else { c }).collect()),
];

pub fn com_zeros(sao: &[u8], onde: usize, tamanho: usize) -> Vec<u8> {
    let mut v = sao.to_vec();
    let ate = (onde + tamanho).min(v.len());
    v[onde..ate].fill(0);
    v
}

/// O último objeto do tipo `marca`, trocado por colchetes, como um disco com defeito o deixaria.
pub fn sem_o_objeto(sao: &[u8], marca: &str) -> Option<Vec<u8>> {
    let mut inicio = 0;
    let mut achado = None;
    while let Some(i) = procurar(sao, b" obj", inicio) {
        let fim = procurar(sao, b"endobj", i).unwrap_or(sao.len());
        // Só até o conteúdo: dentro dele qualquer coisa pode aparecer.
        let cabeca = &sao[i + 4..procurar(&sao[..fim], b"stream", i).unwrap_or(fim)];
        let certo = procurar(cabeca, marca.as_bytes(), 0).is_some_and(|m| !cabeca.get(m + marca.len()).is_some_and(u8::is_ascii_alphanumeric));
        if certo {
            achado = Some((i + 4, fim));
        }
        inicio = fim;
    }
    let (de, ate) = achado?;
    let mut v = sao.to_vec();
    v[de..ate].fill(b']');
    Some(v)
}

fn comeco_do_indice(b: &[u8]) -> usize {
    let fim = ultimo(b, b"startxref").unwrap_or(b.len());
    let escrito = b[fim..].iter().skip(9).skip_while(|c| c.is_ascii_whitespace()).take_while(|c| c.is_ascii_digit());
    let onde = escrito.fold(0usize, |n, c| n.saturating_mul(10).saturating_add(usize::from(c - b'0')));
    onde.min(fim)
}

/// Sempre o mesmo, com cara de sorteado.
pub fn lixo(quantos: usize) -> Vec<u8> {
    let mut n = 0x2545_f491_u32;
    std::iter::repeat_with(|| {
        n ^= n << 13;
        n ^= n >> 17;
        n ^= n << 5;
        (n >> 11) as u8
    })
    .take(quantos)
    .collect()
}

fn procurar(b: &[u8], que: &[u8], de: usize) -> Option<usize> {
    b.get(de..)?.windows(que.len()).position(|j| j == que).map(|i| i + de)
}

fn ultimo(b: &[u8], que: &[u8]) -> Option<usize> {
    b.windows(que.len()).rposition(|j| j == que)
}
