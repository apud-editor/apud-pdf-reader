//! O envelope de uma assinatura: um certificado, os dados assinados e a conta, no formato CMS. Vem em BER, de tamanho
//! indefinido, no gov.br, e em DER nos outros. Aqui se lê os dois. Vem de fora: tudo tem limite, e nada é confiável.

use sha2::{Digest, Sha256, Sha384, Sha512};

const FUNDO: usize = 24;
pub const SEQUENCIA: u8 = 0x30;
pub const CONJUNTO: u8 = 0x31;
const OID: u8 = 0x06;
const OCTETOS: u8 = 0x04;

/// Uma peça: a etiqueta, ela inteira e só o que há dentro.
#[derive(Debug, Clone, Copy)]
pub struct No<'a> {
    pub tipo: u8,
    pub inteiro: &'a [u8],
    pub dentro: &'a [u8],
    indefinido: bool,
}

/// A primeira peça e o que vem depois dela.
fn uma(b: &[u8], fundo: usize) -> Option<(No<'_>, &[u8])> {
    let (&tipo, &tamanho) = (b.first()?, b.get(1)?);
    if fundo == 0 || tipo & 0x1f == 0x1f {
        return None;
    }
    let (comeco, quanto) = match tamanho {
        0..=0x7f => (2, Some(tamanho as usize)),
        0x80 if tipo & 0x20 != 0 => (2, None),
        0x81..=0x84 => {
            let n = (tamanho & 0x7f) as usize;
            (2 + n, Some(b.get(2..2 + n)?.iter().fold(0, |t, x| t << 8 | *x as usize)))
        }
        _ => return None,
    };
    if let Some(n) = quanto {
        let fim = comeco.checked_add(n)?;
        return Some((No { tipo, inteiro: b.get(..fim)?, dentro: &b[comeco..fim], indefinido: false }, &b[fim..]));
    }
    let mut resto = &b[comeco..];
    while !resto.starts_with(&[0, 0]) {
        resto = uma(resto, fundo - 1)?.1;
    }
    let fim = b.len() - resto.len();
    Some((No { tipo, inteiro: &b[..fim + 2], dentro: &b[comeco..fim], indefinido: true }, &b[fim + 2..]))
}

/// As peças seguidas. `None` se alguma está quebrada.
pub fn seguidas(mut b: &[u8]) -> Option<Vec<No<'_>>> {
    let mut v = Vec::new();
    while !b.is_empty() {
        let (no, resto) = uma(b, FUNDO)?;
        v.push(no);
        b = resto;
    }
    Some(v)
}

/// Se nada está fundo demais. Quem percorre as peças depois disto não precisa contar.
fn e_raso(b: &[u8], fundo: usize) -> bool {
    seguidas(b).is_none_or(|v| v.iter().all(|n| n.tipo & 0x20 == 0 || (fundo > 0 && e_raso(n.dentro, fundo - 1))))
}

/// O que vem depois da primeira peça é enchimento: o PDF guarda mais lugar do que a assinatura precisa.
pub fn a_primeira(b: &[u8]) -> Option<No<'_>> {
    uma(b, FUNDO).map(|(no, _)| no)
}

impl<'a> No<'a> {
    pub fn filhos(&self) -> Option<Vec<No<'a>>> {
        if self.tipo & 0x20 == 0 {
            return None;
        }
        seguidas(self.dentro)
    }

    fn do_tipo(self, tipo: u8) -> Option<Self> {
        (self.tipo == tipo).then_some(self)
    }

    pub fn oid(&self) -> Option<&'a [u8]> {
        self.do_tipo(OID).map(|n| n.dentro)
    }

    /// Os bytes de um OCTET STRING, que o BER deixa partir em pedaços.
    pub fn octetos(&self) -> Option<Vec<u8>> {
        match self.tipo {
            OCTETOS => Some(self.dentro.to_vec()),
            0x24 => Some(self.filhos()?.iter().map(|f| f.octetos()).collect::<Option<Vec<_>>>()?.concat()),
            _ => None,
        }
    }

    /// O mesmo, com todos os tamanhos escritos. É sobre esta forma que se assina.
    pub fn em_der(&self) -> Option<Vec<u8>> {
        if !self.indefinido && (self.tipo & 0x20 == 0 || !tem_indefinido(self.dentro)) {
            return Some(self.inteiro.to_vec());
        }
        let dentro = self.filhos()?.iter().map(|f| f.em_der()).collect::<Option<Vec<_>>>()?.concat();
        Some([cabeca(self.tipo, dentro.len()), dentro].concat())
    }
}

fn tem_indefinido(b: &[u8]) -> bool {
    seguidas(b).is_some_and(|v| v.iter().any(|n| n.indefinido || (n.tipo & 0x20 != 0 && tem_indefinido(n.dentro))))
}

fn cabeca(tipo: u8, n: usize) -> Vec<u8> {
    if n < 0x80 {
        return vec![tipo, n as u8];
    }
    let bytes: Vec<u8> = n.to_be_bytes().into_iter().skip_while(|b| *b == 0).collect();
    [vec![tipo, 0x80 | bytes.len() as u8], bytes].concat()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Resumo {
    Sha256,
    Sha384,
    Sha512,
    /// O SHA-1 já foi quebrado: um PDF diferente pode ter o mesmo resumo.
    Outro,
}

impl Resumo {
    fn ler(oid: &[u8]) -> Self {
        match oid {
            [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 1] => Self::Sha256,
            [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 2] => Self::Sha384,
            [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 3] => Self::Sha512,
            _ => Self::Outro,
        }
    }

    pub fn de(self, pedacos: &[&[u8]]) -> Option<Vec<u8>> {
        fn conta<D: Digest>(pedacos: &[&[u8]]) -> Option<Vec<u8>> {
            Some(pedacos.iter().fold(D::new(), |d, p| d.chain_update(p)).finalize().to_vec())
        }
        match self {
            Self::Sha256 => conta::<Sha256>(pedacos),
            Self::Sha384 => conta::<Sha384>(pedacos),
            Self::Sha512 => conta::<Sha512>(pedacos),
            Self::Outro => None,
        }
    }
}

/// O que se assina junto com o resumo do PDF.
pub struct Atributos {
    pub em_der: Vec<u8>,
    /// O resumo do PDF, como estava ao assinar.
    pub resumo: Option<Vec<u8>>,
    /// Em ISO.
    pub quando: Option<String>,
}

pub struct Envelope {
    pub resumo: Resumo,
    /// O algoritmo da conta: só o código dele.
    pub conta: Vec<u8>,
    pub assinatura: Vec<u8>,
    pub atributos: Option<Atributos>,
    pub de_quem: Vec<u8>,
    /// Os outros certificados que vieram junto. Ajudam a achar o caminho, e não provam nada.
    pub outros: Vec<Vec<u8>>,
}

const ASSINADO: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 7, 2];
const DO_RESUMO: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 9, 4];
const DA_HORA: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 9, 5];
/// Diz qual é o certificado, para ninguém o trocar por outro da mesma chave.
const DO_CERTIFICADO: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 9, 16, 2, 47];

impl Envelope {
    pub fn ler(b: &[u8]) -> Option<Self> {
        let fora = a_primeira(b).filter(|n| e_raso(n.dentro, FUNDO))?.do_tipo(SEQUENCIA)?.filhos()?;
        if fora.first()?.oid()? != ASSINADO {
            return None;
        }
        let dados = fora.get(1)?.do_tipo(0xa0)?.filhos()?.first()?.do_tipo(SEQUENCIA)?.filhos()?;
        // versão, resumos, conteúdo, [0] certificados, [1] cancelados, quem assinou
        let certificados = dados.iter().find(|n| n.tipo == 0xa0).map_or(Some(Vec::new()), |n| n.filhos())?;
        let certificados = certificados.iter().filter(|n| n.tipo == SEQUENCIA).map(|n| n.em_der()).collect::<Option<Vec<_>>>()?;
        let quem = dados.last()?.do_tipo(CONJUNTO)?.filhos()?;
        // Num PDF, cada assinatura é de uma pessoa só.
        let [um] = quem[..] else { return None };
        let partes = um.do_tipo(SEQUENCIA)?.filhos()?;
        let [_, de, resumo, resto @ ..] = &partes[..] else { return None };
        let (atributos, resto) = match resto {
            [a, resto @ ..] if a.tipo == 0xa0 => (Some(a), resto),
            _ => (None, resto),
        };
        let [conta, assinatura, ..] = resto else { return None };
        let resumo = Resumo::ler(resumo.filhos()?.first()?.oid()?);
        let onde = certificados.iter().position(|c| Certificado::ler(c).is_some_and(|c| c.e_de(de)))?;
        let mut outros = certificados;
        let de_quem = outros.swap_remove(onde);
        let atributos = match atributos {
            Some(a) => Some(ler_atributos(a, &de_quem)?),
            None => None,
        };
        Some(Self { resumo, conta: conta.filhos()?.first()?.oid()?.to_vec(), assinatura: assinatura.octetos()?, atributos, de_quem, outros })
    }
}

fn ler_atributos(a: &No, de_quem: &[u8]) -> Option<Atributos> {
    let mut em_der = a.em_der()?;
    // Dentro do envelope a etiqueta é outra; assina-se com a de conjunto.
    em_der[0] = CONJUNTO;
    let (mut resumo, mut quando) = (None, None);
    for atributo in a.filhos()? {
        let partes = atributo.filhos()?;
        let [qual, valores] = &partes[..] else { return None };
        let valores = valores.filhos()?;
        let Some(valor) = valores.first() else { continue };
        match qual.oid()? {
            // Dois resumos: não se sabe em qual acreditar.
            q if q == DO_RESUMO => {
                if resumo.replace(valor.octetos()?).is_some() || valores.len() != 1 {
                    return None;
                }
            }
            q if q == DA_HORA => quando = hora(valor),
            q if q == DO_CERTIFICADO => {
                let primeiro = *valor.filhos()?.first()?.filhos()?.first()?;
                let partes = primeiro.filhos()?;
                let (com, dele) = match &partes[..] {
                    [alg, dele, ..] if alg.tipo == SEQUENCIA && dele.tipo == OCTETOS => (Resumo::ler(alg.filhos()?.first()?.oid()?), dele),
                    [dele, ..] => (Resumo::Sha256, dele),
                    _ => return None,
                };
                if com.de(&[de_quem]).is_some_and(|r| r != dele.dentro) {
                    return None;
                }
            }
            _ => {}
        }
    }
    Some(Atributos { em_der, resumo, quando })
}

/// UTCTime ("261228144210Z") ou GeneralizedTime ("20261228144210Z"), sempre em UTC.
pub fn hora(n: &No) -> Option<String> {
    let s = std::str::from_utf8(n.dentro).ok()?.strip_suffix('Z')?;
    let s = match n.tipo {
        0x17 => format!("{}{s}", if s.get(..2)?.parse::<u8>().ok()? < 50 { "20" } else { "19" }),
        0x18 => s.split('.').next()?.to_string(),
        _ => return None,
    };
    let certa = s.len() == 14 && s.bytes().all(|c| c.is_ascii_digit());
    Some(crate::datas::para_iso(&s)).filter(|d| certa && !d.is_empty())
}

/// O pouco que se precisa de um certificado. Quem o confere é a biblioteca (`confianca.rs`).
pub struct Certificado<'a> {
    numero: &'a [u8],
    pub quem_emitiu: &'a [u8],
    pub titular: No<'a>,
    extensoes: Option<No<'a>>,
}

impl<'a> Certificado<'a> {
    pub fn ler(b: &'a [u8]) -> Option<Self> {
        let dados = a_primeira(b)?.filhos()?.first()?.filhos()?;
        let dados = if dados.first()?.tipo == 0xa0 { &dados[1..] } else { &dados[..] };
        let [numero, _, quem_emitiu, _, titular, _, resto @ ..] = dados else { return None };
        Some(Self { numero: numero.dentro, quem_emitiu: quem_emitiu.inteiro, titular: *titular, extensoes: resto.iter().find(|n| n.tipo == 0xa3).copied() })
    }

    /// Se é o que o envelope diz: pelo emissor e o número, ou pelo código da chave.
    fn e_de(&self, de: &No) -> bool {
        if de.tipo == 0x80 {
            return self.extensao(&[0x55, 0x1d, 14]).and_then(a_primeira).is_some_and(|n| n.dentro == de.dentro);
        }
        let Some(partes) = de.filhos() else { return false };
        matches!(&partes[..], [emissor, numero] if emissor.em_der().as_deref() == Some(self.quem_emitiu) && numero.dentro == self.numero)
    }

    pub fn extensao(&self, oid: &[u8]) -> Option<&'a [u8]> {
        let todas = self.extensoes?.filhos()?.first()?.filhos()?;
        todas.iter().find_map(|e| {
            let partes = e.filhos()?;
            (partes.first()?.oid()? == oid).then(|| partes.last().map(|v| v.dentro))?
        })
    }
}
