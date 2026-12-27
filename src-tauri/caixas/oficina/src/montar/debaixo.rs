//! O campo de formulário que fica debaixo de uma assinatura. Todo programa desenha os campos por cima da página, e o
//! fundo de um deles taparia o que se assinou ali. O desenho dele passa para a página, antes da assinatura; ele continua
//! no PDF, com o nome e o que está escrito, mas não se preenche mais: o que se assinou não muda.

use super::campos::no_quadro;
use super::conteudo;
use super::copia::Objetos;
use super::imagens::{Desenho, Imagem};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};

const FUNDO: usize = 64;
const SO_LEITURA: i64 = 1;
const ESCONDIDO: i64 = 2 | 32;

/// `postas`: as imagens, já no PDF. `refaz`: o PDF pede que se redesenhem os campos, e há programas que não obedecem.
pub fn soltar_campos(novos: &mut Objetos, paginas: &[ObjectId], imagens: &[Imagem], desenhos: &[Desenho], postas: &[ObjectId], refaz: bool) {
    for (i, pagina) in paginas.iter().enumerate() {
        let daqui: Vec<_> = desenhos.iter().filter(|d| d.pagina as usize == i + 1).collect();
        let anotacoes = match novos.todos.get(pagina) {
            Some(Object::Dictionary(p)) if !daqui.is_empty() => novos.lista(p, "Annots"),
            _ => continue,
        };
        for id in anotacoes.iter().filter_map(|a| a.as_reference().ok()) {
            let Some(quadro) = quadro_do_campo(novos, id) else { continue };
            let em_cima: Vec<_> = daqui.iter().filter(|d| tem_tinta(&imagens[d.imagem], d, &quadro)).collect();
            if em_cima.is_empty() {
                continue;
            }
            let desenho = desenho_do_campo(novos, id);
            let novo = if let (false, Some((desenho, caixa, matriz))) = (refaz, &desenho) {
                if let Some(conta) = no_quadro(&quadro, caixa, matriz.clone()) {
                    conteudo::estampar(novos, *pagina, &conta, &[("XObject", "Campo", *desenho)]);
                }
                Some(folha(novos, &quadro, Dictionary::new(), String::new()))
            } else {
                // Quem redesenha escreve por cima da assinatura, sem fundo; quem não, mostra este, com ela por cima.
                if let Some(fundo) = fundo_do_campo(novos, id, &quadro) {
                    conteudo::estampar(novos, *pagina, &fundo, &[]);
                }
                desenho.and_then(|(desenho, caixa, matriz)| {
                    let conta = no_quadro(&[0.0, 0.0, quadro[2] - quadro[0], quadro[3] - quadro[1]], &caixa, matriz)?;
                    let mut nomes = dictionary! { "Campo" => desenho };
                    let mut tudo = format!("q {} Q", conta.replace("{0}", "/Campo"));
                    for d in &em_cima {
                        nomes.set(format!("A{}", d.imagem), postas[d.imagem]);
                        tudo += &format!(" q {} cm /A{} Do Q", d.conta(quadro[0], quadro[1]), d.imagem);
                    }
                    Some(folha(novos, &quadro, nomes, tudo))
                })
            };
            trocar(novos, id, novo);
            trancar(novos, id);
        }
    }
}

/// Um desenho do tamanho do quadro do campo.
fn folha(novos: &mut Objetos, quadro: &[f64], nomes: Dictionary, desenho: String) -> ObjectId {
    let caixa: Vec<Object> = vec![0.into(), 0.into(), Object::Real(quadro[2] - quadro[0]), Object::Real(quadro[3] - quadro[1])];
    novos.por_repetivel(Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => caixa, "Resources" => dictionary! { "XObject" => nomes } }, desenho.into_bytes()))
}

fn numeros(novos: &Objetos, d: &Dictionary, chave: &str, quantos: usize) -> Option<Vec<f64>> {
    let v: Vec<f64> = novos.lista(d, chave).iter().filter_map(|n| novos.seguir(n)?.as_float_f64().ok()).filter(|n| n.is_finite()).collect();
    (v.len() == quantos).then_some(v)
}

fn quadro_do_campo(novos: &Objetos, id: ObjectId) -> Option<Vec<f64>> {
    let d = novos.todos.get(&id)?.as_dict().ok()?;
    let campo = matches!(novos.campo(d, "Subtype"), Some(Object::Name(n)) if n == b"Widget");
    let bandeiras = novos.campo(d, "F").and_then(|o| o.as_i64().ok()).unwrap_or(0);
    let r = numeros(novos, d, "Rect", 4).filter(|_| campo && bandeiras & ESCONDIDO == 0)?;
    Some(vec![r[0].min(r[2]), r[1].min(r[3]), r[0].max(r[2]), r[1].max(r[3])])
}

/// Se há tinta em cima do quadro. A folga em branco de uma assinatura não conta: um campo vizinho continua como era.
fn tem_tinta(i: &Imagem, d: &Desenho, quadro: &[f64]) -> bool {
    let (seno, cosseno) = d.rumo();
    // Os dois cantos do quadro, vistos de dentro da imagem: de 0 a 1, a partir do canto de baixo.
    let dentro = |x: f64, y: f64| ((cosseno * (x - d.x) + seno * (y - d.y)) / d.largura, (cosseno * (y - d.y) - seno * (x - d.x)) / d.altura);
    let ((u1, v1), (u2, v2)) = (dentro(quadro[0], quadro[1]), dentro(quadro[2], quadro[3]));
    let faixa = |a: f64, b: f64, lado: u32| {
        let n = |v: f64| v.clamp(0.0, 1.0) * f64::from(lado);
        n(a.min(b)).floor() as usize..n(a.max(b)).ceil() as usize
    };
    let colunas = faixa(u1, u2, i.largura);
    faixa(1.0 - v1, 1.0 - v2, i.altura).any(|y| i.alfa[y * i.largura as usize..][colunas.clone()].iter().any(|a| *a > 0))
}

type DesenhoDoCampo = (ObjectId, Vec<f64>, Option<Vec<f64>>);

/// O desenho que se vê agora, com a caixa e a matriz dele.
fn desenho_do_campo(novos: &Objetos, id: ObjectId) -> Option<DesenhoDoCampo> {
    let d = novos.todos.get(&id)?.as_dict().ok()?;
    let mut normal = novos.campo(d, "AP")?.as_dict().ok()?.get(b"N").ok()?;
    if let Some(Object::Dictionary(estados)) = novos.seguir(normal) {
        normal = estados.get(novos.campo(d, "AS")?.as_name().ok()?).ok()?;
    }
    let s = novos.seguir(normal)?.as_stream().ok()?;
    Some((normal.as_reference().ok()?, numeros(novos, &s.dict, "BBox", 4)?, numeros(novos, &s.dict, "Matrix", 6)))
}

/// O fundo e a borda que o campo diz ter.
fn fundo_do_campo(novos: &Objetos, id: ObjectId, q: &[f64]) -> Option<String> {
    let d = novos.todos.get(&id)?.as_dict().ok()?;
    let cara = novos.campo(d, "MK")?.as_dict().ok()?;
    let cor = |chave: &str, como: [&str; 3]| {
        let (cor, como) = [1, 3, 4].into_iter().zip(como).find_map(|(n, como)| Some((numeros(novos, cara, chave, n)?, como)))?;
        Some(cor.iter().map(|n| format!("{n:.3} ")).collect::<String>() + como)
    };
    let grossura = novos.campo(d, "BS").and_then(|b| novos.campo(b.as_dict().ok()?, "W")?.as_float_f64().ok()).unwrap_or(1.0);
    let (l, a) = (q[2] - q[0], q[3] - q[1]);
    let fundo = cor("BG", ["g", "rg", "k"]).map(|c| format!("{c} {:.3} {:.3} {l:.3} {a:.3} re f ", q[0], q[1]));
    let borda = cor("BC", ["G", "RG", "K"]).filter(|_| grossura > 0.0).map(|c| {
        let meia = grossura / 2.0;
        format!("{c} {grossura:.3} w {:.3} {:.3} {:.3} {:.3} re S", q[0] + meia, q[1] + meia, l - grossura, a - grossura)
    });
    (fundo.is_some() || borda.is_some()).then(|| fundo.unwrap_or_default() + &borda.unwrap_or_default())
}

/// O campo fica com outro desenho, em todos os estados, e sem fundo: um programa que o refaz escreve só o que está nele.
fn trocar(novos: &mut Objetos, id: ObjectId, novo: Option<ObjectId>) {
    let Some(d) = novos.todos.get(&id).and_then(|o| o.as_dict().ok()) else { return };
    let normal = novos.campo(d, "AP").and_then(|a| a.as_dict().ok()).and_then(|a| novos.campo(a, "N"));
    let desenho = novo.map(|novo| match normal {
        Some(Object::Dictionary(estados)) => estados.iter().map(|(estado, _)| (estado.clone(), Object::Reference(novo))).collect::<Dictionary>().into(),
        _ => Object::Reference(novo),
    });
    let mut cara = novos.campo(d, "MK").and_then(|o| o.as_dict().ok()).cloned().unwrap_or_default();
    cara.remove(b"BG");
    cara.remove(b"BC");
    let Some(d) = novos.dicionario(id) else { return };
    if let Some(desenho) = desenho {
        d.set("AP", dictionary! { "N" => desenho });
    }
    d.set("MK", cara);
}

/// Quem diz se um campo se preenche é ele, e não cada lugar em que aparece; e pode ser alguém acima dele.
fn trancar(novos: &mut Objetos, id: ObjectId) {
    let (mut acima, mut campo, mut bandeiras) = (Some(id), None, None);
    for _ in 0..FUNDO {
        let Some(d) = acima.and_then(|a| novos.todos.get(&a)).and_then(|o| o.as_dict().ok()) else { break };
        bandeiras = bandeiras.or_else(|| novos.campo(d, "Ff")?.as_i64().ok());
        campo = campo.or_else(|| acima.filter(|_| d.has(b"T")));
        acima = d.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    let trancado = bandeiras.unwrap_or(0) | SO_LEITURA;
    for id in [Some(id), campo.filter(|c| *c != id)].into_iter().flatten() {
        if let Some(d) = novos.dicionario(id).filter(|d| Some(id) == campo || d.has(b"Ff")) {
            d.set("Ff", trancado);
        }
    }
}
