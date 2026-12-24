//! A gravação do que a pessoa preencheu: muda o valor do campo e refaz o desenho em todos os lugares em que ele aparece.
//! Mais nada do campo se toca: o nome, as regras e as ações dele continuam como estavam.

use super::desenho::Caixa;
use super::letras::{self, Da, Escolhida};
use super::{do_catalogo, linhagem, Achado, Campo, TipoDeCampo, Widget};
use crate::anotar::Mesa;
use crate::documento::Documento;
use crate::falha::{Falha, Motivo};
use crate::ler::{arrumar, um_quadro};
use lopdf::{dictionary, text_string, Dictionary, Object, ObjectId};

/// O que preencher pode mudar num objeto que já existia. Quem confere o arquivo novo cobra isto (`anotar.rs`).
pub const SO_MUDA: [&[u8]; 9] = [b"V", b"RV", b"AP", b"AS", b"I", b"TI", b"AcroForm", b"XFA", b"NeedAppearances"];

/// O valor como ele volta do PDF. Recusa o que este campo não guarda. O limite de letras e a lista de opções quem respeita é
/// a tela: o que já estava no arquivo pode passar deles, e desfazer tem de conseguir voltar a isso.
pub fn valor_certo(campo: &Campo, valor: &[String]) -> Result<Vec<String>, Falha> {
    let errado = |o_que: &str| Err(Falha::nova(Motivo::PedidoErrado, format!("no campo: {o_que}")));
    if campo.so_leitura || campo.tipo == TipoDeCampo::Assinatura {
        return errado("não se preenche");
    }
    if campo.senha {
        // O formato proíbe: a senha ficaria escrita no arquivo para quem o abrisse.
        return errado("a senha não se guarda no PDF");
    }
    let mut valor: Vec<String> = valor.iter().map(|v| arrumar(v)).filter(|v| !v.is_empty()).collect();
    if valor.len() > 1 && !campo.varias {
        return errado("só cabe um valor");
    }
    match campo.tipo {
        TipoDeCampo::Texto | TipoDeCampo::Linhas => {
            if campo.tipo == TipoDeCampo::Texto {
                valor.iter_mut().for_each(|v| *v = v.replace('\n', " "));
            }
        }
        TipoDeCampo::Marcar | TipoDeCampo::Opcoes => {
            if !valor.iter().all(|v| campo.lugares.iter().any(|l| l.estado.as_ref() == Some(v))) {
                return errado("essa opção não existe");
            }
        }
        TipoDeCampo::Escolha | TipoDeCampo::Lista => {
            // O PDF as guarda na ordem da lista.
            if campo.varias {
                valor.sort_by_key(|v| campo.opcoes.iter().position(|o| o.valor == *v));
                valor.dedup();
            }
        }
        TipoDeCampo::Assinatura => {}
    }
    Ok(valor)
}

/// `valor` já passou por [`valor_certo`].
pub fn preencher(mesa: &mut Mesa, achado: &Achado, valor: &[String]) {
    let doc = mesa.doc;
    let geral = do_catalogo(doc);
    let tipo = achado.campo.tipo;
    let escolhidas: Vec<usize> = achado.campo.opcoes.iter().enumerate().filter(|(_, o)| valor.contains(&o.valor)).map(|(i, _)| i).collect();
    let mut faltou = false;

    for no in &achado.nos {
        let Some(mut d) = dicionario(mesa, *no) else { continue };
        d.remove(b"RV");
        match tipo {
            TipoDeCampo::Marcar | TipoDeCampo::Opcoes => d.set("V", Object::Name(nome_no_pdf(achado, valor.first()))),
            TipoDeCampo::Lista | TipoDeCampo::Escolha => {
                if valor.len() > 1 {
                    d.set("V", valor.iter().map(|v| text_string(v)).collect::<Vec<_>>());
                } else {
                    d.set("V", text_string(valor.first().map_or("", |v| v)));
                }
                if escolhidas.is_empty() {
                    d.remove(b"I");
                } else {
                    d.set("I", escolhidas.iter().map(|i| Object::Integer(*i as i64)).collect::<Vec<_>>());
                }
            }
            _ => d.set("V", text_string(&valor.first().map_or("", |v| v).replace('\n', "\r"))),
        }
        mesa.trocar(*no, Object::Dictionary(d));
    }

    for (w, lugar) in achado.widgets.iter().zip(&achado.campo.lugares) {
        let Some(mut d) = dicionario(mesa, w.objeto) else { continue };
        let linhagem = linhagem(doc, w.objeto);
        // Um lugar não tem valor próprio; se um programa escreveu um nele, agora é o antigo.
        if !achado.nos.contains(&w.objeto) {
            d.remove(b"V");
            d.remove(b"RV");
        }
        let Some(quadro) = um_quadro(doc, doc.campo(&d, "Rect")) else { continue };
        let caixa = Caixa::de(doc, &d, &quadro);
        let da = Da::ler(doc, linhagem.iter().map(|(_, d)| *d).chain(geral));
        if matches!(tipo, TipoDeCampo::Marcar | TipoDeCampo::Opcoes) {
            marcar(mesa, tipo, w, lugar.estado.as_ref(), &mut d, valor.first(), &caixa, &da);
            mesa.trocar(w.objeto, Object::Dictionary(d));
            continue;
        }

        let mostra = match tipo {
            TipoDeCampo::Lista => achado.campo.opcoes.iter().map(|o| o.nome.replace('\n', " ")).collect::<Vec<_>>().join("\n"),
            TipoDeCampo::Escolha => {
                let v = valor.first().map_or("", |v| v);
                achado.campo.opcoes.iter().find(|o| o.valor == v).map_or(v, |o| &o.nome).to_string()
            }
            _ => valor.first().cloned().unwrap_or_default(),
        };
        let do_desenho = doc.campo(&d, "AP").and_then(|a| doc.campo(doc.dicionario(a)?, "N")).and_then(|n| doc.dicionario(n));
        let onde: Vec<&Dictionary> =
            [do_desenho.and_then(|n| doc.campo(n, "Resources")), geral.and_then(|g| doc.campo(g, "DR"))].into_iter().flatten().filter_map(|r| doc.dicionario(r)).collect();
        let letra: Escolhida = letras::escolher(doc, &da, &onde, &mostra);
        let recursos = letras::recursos(&letra, || mesa.letra());
        faltou |= letra.faltou;

        let desenho = match tipo {
            TipoDeCampo::Linhas => caixa.varias_linhas(&letra, &da.cor, da.tamanho, lugar.alinhar, recursos),
            TipoDeCampo::Lista => {
                let (desenho, primeira) = caixa.lista(&letra, &da.cor, da.tamanho, &escolhidas, recursos);
                if achado.nos.contains(&w.objeto) || d.has(b"TI") {
                    d.set("TI", primeira as i64);
                }
                desenho
            }
            _ if achado.campo.casas => caixa.casas(&letra, &da.cor, da.tamanho, achado.campo.limite.unwrap_or(1), recursos),
            _ => caixa.uma_linha(&letra, &da.cor, da.tamanho, lugar.alinhar, recursos),
        };
        let numero = mesa.numero_novo();
        mesa.trocar(numero, Object::Stream(desenho));
        d.set("AP", dictionary! { "N" => numero });
        mesa.trocar(w.objeto, Object::Dictionary(d));
    }
    acertar_o_geral(mesa, faltou);
}

/// O objeto como ele está agora: um campo de um lugar só é, ele mesmo, a anotação da página.
fn dicionario(mesa: &Mesa, id: ObjectId) -> Option<Dictionary> {
    match mesa.agora(id)? {
        Object::Dictionary(d) => Some(d.clone()),
        _ => None,
    }
}

/// O nome do estado como o PDF o escreve.
fn nome_no_pdf(achado: &Achado, valor: Option<&String>) -> Vec<u8> {
    let Some(valor) = valor else { return b"Off".to_vec() };
    let lugar = achado.campo.lugares.iter().position(|l| l.estado.as_ref() == Some(valor));
    lugar.and_then(|i| achado.widgets[i].estado.clone()).unwrap_or_else(|| valor.clone().into_bytes())
}

#[allow(clippy::too_many_arguments)]
fn marcar(mesa: &mut Mesa, tipo: TipoDeCampo, w: &Widget, deste: Option<&String>, d: &mut Dictionary, valor: Option<&String>, caixa: &Caixa, da: &Da) {
    let ligado = valor.is_some() && valor == deste;
    if w.estado.is_none() {
        // O PDF não trouxe o desenho: sem ele, nenhum leitor mostraria a marca.
        let redonda = tipo == TipoDeCampo::Opcoes;
        let nome = deste.cloned().unwrap_or_default().into_bytes();
        let [sim, nao] = [true, false].map(|ligada| {
            let numero = mesa.numero_novo();
            mesa.trocar(numero, Object::Stream(caixa.marca(redonda, ligada, &da.cor)));
            numero
        });
        let mut desenhos = Dictionary::new();
        desenhos.set(nome, sim);
        desenhos.set("Off", nao);
        d.set("AP", dictionary! { "N" => desenhos });
    }
    let estado = if ligado { w.estado.clone().unwrap_or_else(|| deste.cloned().unwrap_or_default().into_bytes()) } else { b"Off".to_vec() };
    d.set("AS", Object::Name(estado));
}

/// A versão XFA do formulário, quando há, guarda uma cópia de tudo o que está nos campos, e o Adobe acredita nela: o que
/// se escreveu aqui não apareceria lá. Sem ela, todos leem os campos. É o que fazem os outros programas que preenchem.
fn acertar_o_geral(mesa: &mut Mesa, faltou: bool) {
    let doc: &Documento = mesa.doc;
    let Some((raiz, catalogo)) = doc.raiz().zip(doc.catalogo()) else { return };
    let solto = catalogo.get(b"AcroForm").and_then(Object::as_reference).ok();
    let mut geral = match solto {
        Some(id) => dicionario(mesa, id),
        None => mesa.agora(raiz).and_then(|o| o.as_dict().ok()).and_then(|c| c.get(b"AcroForm").ok()).and_then(|f| f.as_dict().ok()).cloned(),
    };
    let Some(geral) = geral.as_mut() else { return };
    let tinha_xfa = geral.remove(b"XFA").is_some();
    // Com uma letra que nem a Archivo tem, pede a quem abrir que desenhe os campos com as letras dele.
    let pede = faltou && !matches!(geral.get(b"NeedAppearances"), Ok(Object::Boolean(true)));
    if pede {
        geral.set("NeedAppearances", true);
    }
    if !tinha_xfa && !pede {
        return;
    }
    let geral = Object::Dictionary(geral.clone());
    match solto {
        Some(id) => mesa.trocar(id, geral),
        None => {
            let mut catalogo = catalogo.clone();
            catalogo.set("AcroForm", geral);
            mesa.trocar(raiz, Object::Dictionary(catalogo));
        }
    }
}

