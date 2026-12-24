//! A última conferência antes de um arquivo novo sair: o PDFium abre os dois e desenha as mesmas páginas.

use crate::falha::{Falha, Motivo};
use crate::pdfium::Pdf;

/// O lado maior do desenho que se compara.
pub const LADO: f64 = 420.0;
/// Quantas páginas se comparam num documento comprido, da primeira à última.
const AMOSTRAS: usize = 9;

/// Tem as mesmas páginas, todas abrem, e as que se comparam são iguais ponto por ponto.
pub fn mesmo_desenho(antes: &Pdf, depois: &Pdf) -> Result<(), Falha> {
    mesmas_paginas(antes, depois)?;
    for indice in amostras(antes.paginas()) {
        let difere = |com_anotacoes| Ok::<_, Falha>(diferenca(antes, depois, indice, com_anotacoes)?.is_some_and(|d| d.maior > 0));
        // Há arquivos em que o PDFium não acha uma anotação que o índice esconde, e na cópia acha: a mais, pode.
        let achou_mais = || depois.quantas_anotacoes(indice) > antes.quantas_anotacoes(indice);
        if difere(true)? && (!achou_mais() || difere(false)?) {
            return Err(Falha::nova(Motivo::Estrutura, format!("a página {} saiu diferente", indice + 1)));
        }
    }
    Ok(())
}

pub fn mesmas_paginas(antes: &Pdf, depois: &Pdf) -> Result<(), Falha> {
    if antes.paginas() != depois.paginas() {
        return Err(Falha::nova(Motivo::Estrutura, "a cópia tem outro número de páginas"));
    }
    // Uma página que já não abria pode continuar assim.
    match (0..antes.paginas()).find(|&i| antes.pagina(i).is_some() && depois.pagina(i).is_none()) {
        Some(i) => Err(Falha::nova(Motivo::Estrutura, format!("a página {} não abre na cópia", i + 1))),
        None => Ok(()),
    }
}

/// Espalhadas pelo documento, sempre com a primeira e a última.
pub fn amostras(paginas: usize) -> Vec<usize> {
    if paginas <= AMOSTRAS {
        return (0..paginas).collect();
    }
    (0..AMOSTRAS).map(|i| i * (paginas - 1) / (AMOSTRAS - 1)).collect()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Diferenca {
    /// Em média, de 0 (iguais) a 255.
    pub media: f64,
    /// A do ponto mais diferente.
    pub maior: u8,
    /// A da cor média do pedaço mais diferente: uma foto que só perdeu detalhe quase não a muda.
    pub pedaco: f64,
}

/// Os pedaços em que se compara a cor média: quantos há no lado maior do desenho.
const PEDACOS: usize = 21;

/// `None` quando a página não abre em nenhum dos dois.
pub fn diferenca(antes: &Pdf, depois: &Pdf, indice: usize, com_anotacoes: bool) -> Result<Option<Diferenca>, Falha> {
    medir(antes, depois, indice, LADO, |pdf, medidas| pdf.desenho(indice, medidas, com_anotacoes))
}

/// O mesmo, também com os campos de formulário, que o PDFium deixa de fora do desenho comum.
pub fn diferenca_com_campos(antes: &Pdf, depois: &Pdf, indice: usize) -> Result<Option<Diferenca>, Falha> {
    medir(antes, depois, indice, LADO, |pdf, medidas| pdf.desenho_inteiro(indice, medidas))
}

/// O mesmo, num desenho com este lado maior e sem olhar para os lugares que `tapar` pinta igual nos dois: quatro bytes
/// por ponto, e a largura e a altura.
pub fn diferenca_fora_de(antes: &Pdf, depois: &Pdf, indice: usize, lado: f64, tapar: impl Fn(&mut [u8], (i32, i32))) -> Result<Option<Diferenca>, Falha> {
    medir(antes, depois, indice, lado, |pdf, medidas| {
        let mut desenho = pdf.desenho_inteiro(indice, medidas)?;
        if let Some(d) = &mut desenho {
            tapar(d, medidas);
        }
        Ok(desenho)
    })
}

fn medir(antes: &Pdf, depois: &Pdf, indice: usize, lado: f64, desenho: impl Fn(&Pdf, (i32, i32)) -> Result<Option<Vec<u8>>, Falha>) -> Result<Option<Diferenca>, Falha> {
    let (largura, altura) = antes.tamanho(indice);
    let (l, a) = depois.tamanho(indice);
    if (largura - l).abs() > 0.01 || (altura - a).abs() > 0.01 {
        return Err(Falha::nova(Motivo::Estrutura, "a página mudou de tamanho"));
    }
    if largura <= 0.0 || altura <= 0.0 {
        return Ok(None);
    }
    let escala = lado / largura.max(altura);
    let medidas = (((largura * escala) as i32).max(1), ((altura * escala) as i32).max(1));
    let (Some(a), Some(b)) = (desenho(antes, medidas)?, desenho(depois, medidas)?) else { return Ok(None) };
    let largura = medidas.0 as usize;
    let lado_do_pedaco = largura.max(medidas.1 as usize).div_ceil(PEDACOS);
    let colunas = largura.div_ceil(lado_do_pedaco);
    // A soma das diferenças, com sinal, de cada cor de cada pedaço, e quantos pontos ele tem.
    let mut pedacos = vec![([0i64; 3], 0i64); colunas * (medidas.1 as usize).div_ceil(lado_do_pedaco)];
    let (mut soma, mut maior) = (0u64, 0);
    for (i, (x, y)) in a.chunks_exact(4).zip(b.chunks_exact(4)).enumerate() {
        let pedaco = &mut pedacos[i / largura / lado_do_pedaco * colunas + i % largura / lado_do_pedaco];
        pedaco.1 += 1;
        for cor in 0..3 {
            pedaco.0[cor] += i64::from(x[cor]) - i64::from(y[cor]);
            let d = x[cor].abs_diff(y[cor]);
            soma += u64::from(d);
            maior = maior.max(d);
        }
    }
    let pedaco = pedacos.iter().flat_map(|(s, n)| s.map(|s| s.abs() as f64 / (*n).max(1) as f64)).fold(0.0, f64::max);
    Ok(Some(Diferenca { media: soma as f64 / (a.len() as f64 * 0.75), maior, pedaco }))
}
