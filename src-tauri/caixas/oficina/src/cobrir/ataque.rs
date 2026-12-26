//! Cobre os dados e depois tenta achá-los na cópia, como faria quem os quisesse: no texto, em cada pedaço aberto do
//! arquivo, nos bytes, e arrancando as tarjas para olhar embaixo. Não usa nada da conferência do programa.
//!
//! Os PDFs, com o dado em todo lugar que um PDF permite, são os de tests/fazer_maldosos.py.

use super::leitura::NaTela;
use super::trabalho::{Coberto, Cobrindo, Onde, Trecho};
use crate::falha::Falha;
use crate::pdfium::{motor, LetraLida};
use crate::Quadro;
use lopdf::{Document, Object};

const MARTA: [&str; 5] = ["Marta Freire", "529.982.247-25", "(51) 94444-0192", "Rua das Pitangueiras, 72", "nina.prado@exemplo.com.br"];
const DIANA: [&str; 5] = ["Diana Costa", "168.995.350-09", "(48) 95555-0147", "Rua das Laranjeiras, 128", "vera.braga@exemplo.com.br"];

pub fn ler(caminho: &str) -> Vec<u8> {
    std::fs::read(format!("{}/tests/pdfs/{caminho}.pdf", env!("CARGO_MANIFEST_DIR"))).unwrap_or_else(|e| panic!("{caminho}: {e}"))
}

fn letras(c: &mut Cobrindo) -> Vec<Vec<NaTela>> {
    let mut todas = Vec::new();
    while todas.len() < c.paginas() {
        todas.extend(c.letras(todas.len()).unwrap().1);
    }
    todas
}

pub fn cobrir(bytes: Vec<u8>, senha: &str, o_que: impl FnOnce(&[Vec<NaTela>]) -> Vec<Trecho>) -> Result<(Coberto, Vec<u8>), Falha> {
    let mut c = Cobrindo::nova(bytes, senha)?;
    let trechos = o_que(&letras(&mut c));
    c.cobrir(trechos)?;
    while c.andar()? < 1.0 {}
    c.acabar()
}

fn so_letras(t: &str) -> String {
    t.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Cada vez que um dado aparece, com ou sem pontuação, mesmo partido.
fn cada_vez(paginas: &[Vec<NaTela>], dados: &[&str]) -> Vec<Trecho> {
    let mut trechos = Vec::new();
    for (pagina, letras) in paginas.iter().enumerate() {
        let uteis: Vec<(usize, char)> = letras.iter().enumerate().filter(|(_, l)| l.sinal.is_alphanumeric()).map(|(i, l)| (i, l.sinal.to_ascii_lowercase())).collect();
        for dado in dados.iter().map(|d| so_letras(d).chars().collect::<Vec<_>>()) {
            for vez in uteis.windows(dado.len()).filter(|j| j.iter().zip(&dado).all(|(a, b)| a.1 == *b)) {
                trechos.push(Trecho { pagina, onde: Onde::Letras(vez[0].0, vez[vez.len() - 1].0 + 1) });
            }
        }
    }
    trechos
}

fn area(pagina: usize, [x1, y1, x2, y2]: [f64; 4]) -> Trecho {
    Trecho { pagina, onde: Onde::Area(Quadro { x1, y1, x2, y2 }) }
}

/// De todos os jeitos em que um texto pode estar escrito nestes bytes, só as letras e os números. O UTF-16 é o mesmo texto
/// com zeros no meio.
fn jeitos(b: &[u8]) -> Vec<String> {
    let limpo = |b: &mut dyn Iterator<Item = u8>| String::from_utf8(b.filter(u8::is_ascii_alphanumeric).map(|c| c.to_ascii_lowercase()).collect()).unwrap();
    let digitos: Vec<u8> = b.iter().filter_map(|c| (*c as char).to_digit(16).map(|d| d as u8)).collect();
    let mut v = vec![limpo(&mut b.iter().copied())];
    v.extend((0..2).map(|de| limpo(&mut digitos.get(de..).unwrap_or(&[]).chunks_exact(2).map(|p| p[0] << 4 | p[1]))));
    v
}

fn achado(b: &[u8], dados: &[&str]) -> Option<String> {
    let jeitos = jeitos(b);
    // Também o primeiro nome, o sobrenome, a rua: "marta" sozinha já conta quem é.
    let pedacos = dados.iter().flat_map(|d| [so_letras(d)].into_iter().chain(d.split(|c: char| !c.is_alphanumeric()).map(so_letras).filter(|p| p.len() > 4)));
    // Um número curto se forma sozinho das medidas de um desenho ("129 444.4"): esse só conta se está inteiro.
    let curto = |p: &str| p.len() < 8 && p.bytes().all(|c| c.is_ascii_digit());
    let sem_zeros: Vec<u8> = b.iter().copied().filter(|c| *c != 0).collect();
    let inteiro = |p: &str| sem_zeros.windows(p.len()).any(|j| j == p.as_bytes());
    pedacos.filter(|p| !["exemplo", "ruadas"].contains(&&p[..])).find(|p| if curto(p) { inteiro(p) } else { jeitos.iter().any(|j| j.contains(p)) })
}

fn em_objeto(o: &Object, dados: &[&str], onde: &mut Vec<String>) {
    let mut olhar = |b: &[u8]| onde.extend(achado(b, dados).map(|d| format!("{d:?} em {:?}", String::from_utf8_lossy(&b[..b.len().min(80)]))));
    match o {
        Object::String(b, _) | Object::Name(b) => olhar(b),
        Object::Array(v) => v.iter().for_each(|o| em_objeto(o, dados, onde)),
        Object::Dictionary(d) => d.iter().for_each(|(c, o)| {
            em_objeto(&Object::Name(c.clone()), dados, onde);
            em_objeto(o, dados, onde);
        }),
        Object::Stream(s) => {
            olhar(&s.content);
            if s.dict.has(b"Filter") {
                if let Ok(b) = s.decompressed_content() {
                    olhar(&b);
                }
            }
            em_objeto(&Object::Dictionary(s.dict.clone()), dados, onde);
        }
        _ => {}
    }
}

/// Onde os dados apareceram na cópia. Vazio é o que se quer.
fn atacar(copia: &[u8], dados: &[&str]) -> Vec<String> {
    let mut onde = Vec::new();
    let motor = motor().unwrap();
    let pdf = motor.abrir(copia, Some("")).unwrap();
    for i in 0..pdf.paginas() {
        let texto: String = pdf.pagina(i).unwrap().letras_lidas().unwrap_or_default().iter().map(|l| l.sinal).collect();
        onde.extend(achado(texto.as_bytes(), dados).map(|d| format!("{d:?} no texto da página {}", i + 1)));
    }
    let doc = Document::load_mem(copia).unwrap();
    doc.objects.values().for_each(|o| em_objeto(o, dados, &mut onde));
    em_objeto(&Object::Dictionary(doc.trailer.clone()), dados, &mut onde);
    // A identidade já foi olhada acima, com o fim do arquivo. Aqui ela sai: é sorteada, e um número curto se forma sozinho nela.
    onde.extend(achado(&sem_identidade(copia), dados).map(|d| format!("{d:?} nos bytes")));
    let vezes = |t: &[u8]| copia.windows(t.len()).filter(|j| *j == t).count();
    if vezes(b"startxref") != 1 || !copia.trim_ascii_end().ends_with(b"%%EOF") {
        onde.push("há mais de uma versão no arquivo".into());
    }
    onde
}

/// Arranca as tarjas do desenho e olha o que há embaixo de cada uma: tem de ser liso.
fn embaixo_das_tarjas(copia: &[u8]) -> (usize, Vec<String>) {
    const COMECO: &[u8] = b"q\n0.149 0.149 0.149 rg\n";
    const ESCALA: f64 = 4.0;
    let mut doc = Document::load_mem(copia).unwrap();
    let paginas: Vec<_> = doc.get_pages().into_values().collect();
    let mut tarjas: Vec<Vec<[f64; 8]>> = Vec::new();
    for id in &paginas {
        let desenho = doc.get_page_content(*id);
        let mut quadros = Vec::new();
        if let Some(i) = desenho.windows(COMECO.len()).rposition(|j| j == COMECO) {
            let escritas = String::from_utf8_lossy(&desenho[i + COMECO.len()..]).into_owned();
            for t in escritas.split("h f") {
                let n: Vec<f64> = t.split_whitespace().filter_map(|p| p.parse().ok()).collect();
                quadros.extend(<[f64; 8]>::try_from(n));
            }
            doc.change_page_content(*id, desenho[..i].to_vec()).unwrap();
        }
        tarjas.push(quadros);
    }
    // Sem o recorte nem o giro, o ponto do desenho é o da página.
    for id in &paginas {
        let d = doc.get_dictionary_mut(*id).unwrap();
        d.remove(b"Rotate");
        d.remove(b"CropBox");
    }
    let mut nua = Vec::new();
    doc.save_to(&mut nua).unwrap();
    let motor = motor().unwrap();
    let pdf = motor.abrir(&nua, None).unwrap();
    let (mut quantas, mut ruins) = (0, Vec::new());
    for (i, quadros) in tarjas.iter().enumerate() {
        let (l, a) = pdf.tamanho(i);
        let medidas = ((l * ESCALA) as i32, (a * ESCALA) as i32);
        let desenho = pdf.desenho_inteiro(i, medidas).unwrap().unwrap();
        for q in quadros {
            quantas += 1;
            // Um ponto está dentro se fica do mesmo lado de todos os lados, com uma folga.
            let dentro = |x: f64, y: f64| {
                let lados = (0..4).map(|k| {
                    let (x1, y1, x2, y2) = (q[2 * k], q[2 * k + 1], q[(2 * k + 2) % 8], q[(2 * k + 3) % 8]);
                    ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / (x2 - x1).hypot(y2 - y1)
                });
                let (menor, maior) = lados.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), v| (a.min(v), b.max(v)));
                menor > 0.3 || maior < -0.3
            };
            let entre = |k: usize, fim: i32| {
                let v: Vec<f64> = (0..4).map(|i| q[2 * i + k] * ESCALA).collect();
                let ate = |n: f64| (n as i32).clamp(0, fim);
                ate(v.iter().copied().fold(f64::INFINITY, f64::min))..ate(v.iter().copied().fold(0.0, f64::max) + 1.0)
            };
            let pontos: Vec<u8> = entre(1, medidas.1).flat_map(|y| entre(0, medidas.0).map(move |x| (x, y))).filter(|(x, y)| dentro((f64::from(*x) + 0.5) / ESCALA, (f64::from(*y) + 0.5) / ESCALA))
                .map(|(x, y)| desenho[((medidas.1 - 1 - y) * medidas.0 + x) as usize * 4 + 1]).collect();
            let (Some(menor), Some(maior)) = (pontos.iter().min(), pontos.iter().max()) else { continue };
            // Um grifo pode passar por baixo, e numa foto a tarja está pintada nela; tinta de letra, não.
            if maior - menor > 6 && *menor < 200 && *maior > 60 {
                ruins.push(format!("página {}: embaixo da tarja em {:.0},{:.0} há tinta ({menor} a {maior})", i + 1, q[0], q[1]));
            }
        }
    }
    (quantas, ruins)
}

#[derive(PartialEq)]
enum Iguais {
    NosBytes,
    /// Na página que virou imagem, uma cor pode sair um tom diferente quando a letra vem de outro lugar.
    NaVista,
    /// As mesmas letras, e cada uma quase no mesmo lugar: quem fez o PDF arredondou cada uma a seu jeito.
    PorPouco,
    /// Numa página escaneada nada sai do lugar, e o espaço que o dado ocupava se vê.
    Nao,
}

/// Cobre o mesmo nos dois PDFs que só diferem na pessoa, e ataca as duas cópias. Elas têm de ser uma só.
fn cobrir_as_duas(nome: &str, o_que: impl Fn(&str, &[Vec<NaTela>], &[&str]) -> Vec<Trecho>) -> (Coberto, Vec<u8>) {
    cobrir_cada_uma(nome, Iguais::NosBytes, o_que)
}

/// A maior diferença entre dois desenhos da mesma página, de perto.
fn na_vista(a: &[u8], b: &[u8]) -> u8 {
    let motor = motor().unwrap();
    let (a, b) = (motor.abrir(a, None).unwrap(), motor.abrir(b, None).unwrap());
    (0..a.paginas()).map(|i| crate::conferir::diferenca_fora_de(&a, &b, i, 1600.0, |_, _| {}).unwrap().unwrap().maior).max().unwrap()
}

fn lidas(copia: &[u8]) -> Vec<Vec<LetraLida>> {
    let motor = motor().unwrap();
    let pdf = motor.abrir(copia, None).unwrap();
    (0..pdf.paginas()).map(|i| pdf.pagina(i).unwrap().letras_lidas().unwrap_or_default().into_iter().filter(|l| !l.suposta && (l.sem_nome || !l.sinal.is_whitespace())).collect()).collect()
}

/// A maior distância entre uma letra e a mesma da outra cópia, em pontos. `None`: não são as mesmas.
fn mais_longe(a: &[u8], b: &[u8]) -> Option<f64> {
    let (a, b): (Vec<_>, Vec<_>) = (lidas(a).concat(), lidas(b).concat());
    let iguais = a.len() == b.len() && a.iter().zip(&b).all(|(a, b)| a.sinal == b.sinal);
    iguais.then(|| a.iter().zip(&b).map(|(a, b)| (a.origem[0] - b.origem[0]).hypot(a.origem[1] - b.origem[1])).fold(0.0, f64::max))
}

fn cobrir_cada_uma(nome: &str, iguais: Iguais, o_que: impl Fn(&str, &[Vec<NaTela>], &[&str]) -> Vec<Trecho>) -> (Coberto, Vec<u8>) {
    let feitas = [("marta", MARTA), ("diana", DIANA)].map(|(pessoa, dados)| {
        let (coberto, copia) = cobrir(ler(&format!("cobrir/{pessoa}/{nome}")), "", |l| o_que(pessoa, l, &dados)).unwrap_or_else(|e| panic!("{pessoa}/{nome}: {e}"));
        assert_eq!(atacar(&copia, &dados), [""; 0], "{pessoa}/{nome}");
        let (tarjas, ruins) = embaixo_das_tarjas(&copia);
        assert!(tarjas > 0 && ruins.is_empty(), "{pessoa}/{nome}: {tarjas} tarjas, {ruins:?}");
        (coberto, copia)
    });
    let [a, b] = &feitas;
    let difere = match iguais {
        Iguais::NosBytes => sem_identidade(&a.1) != sem_identidade(&b.1),
        Iguais::NaVista => na_vista(&a.1, &b.1) > 2,
        Iguais::PorPouco => mais_longe(&a.1, &b.1).is_none_or(|longe| longe > 2.5),
        Iguais::Nao => false,
    };
    if difere {
        if let Ok(pasta) = std::env::var("GUARDAR") {
            std::fs::write(format!("{pasta}/{nome}-marta.pdf"), &a.1).unwrap();
            std::fs::write(format!("{pasta}/{nome}-diana.pdf"), &b.1).unwrap();
        }
        panic!("{nome}: as duas cópias são diferentes, {} e {} bytes", a.1.len(), b.1.len());
    }
    let [a, _] = feitas;
    a
}

#[test]
fn nada_sobra_nos_lugares_escondidos() {
    // Quem ataca sabe achar: no original, o dado está em mais de vinte lugares.
    assert!(atacar(&ler("cobrir/marta/no-arquivo"), &MARTA).len() > 20);
    let (coberto, copia) = cobrir_as_duas("no-arquivo", |_, l, d| cada_vez(l, d));
    assert_eq!((coberto.ficou.comentarios, coberto.ficou.anexos, coberto.ficou.campos), (2, 2, 2));
    assert_eq!((coberto.imagens.len(), coberto.continuam.len()), (0, 0));
    let doc = Document::load_mem(&copia).unwrap();
    let mut titulos: Vec<String> = doc.objects.values().filter_map(|o| lopdf::decode_text_string(o.as_dict().ok()?.get(b"Title").ok()?).ok()).collect();
    titulos.sort();
    assert_eq!(titulos, ["A folha sem nome", "Ficha", "Termo de … (CPF …)"]);
    // O link que não conta nada continua.
    assert!(copia_tem(&doc, b"https://escola.com.br/caderno"));
}

/// Numa foto o programa não sabe o que cobriu. O que os outros lugares dizem só fica se também está à vista.
#[test]
fn o_que_estava_numa_foto_nao_fica_no_sumario() {
    let (_, copia) = cobrir_as_duas("foto-com-sumario", |_, _, _| vec![area(0, [48.0, 196.0, 300.0, 252.0])]);
    let doc = Document::load_mem(&copia).unwrap();
    let titulos: Vec<String> = doc.objects.values().filter_map(|o| lopdf::decode_text_string(o.as_dict().ok()?.get(b"Title").ok()?).ok()).collect();
    assert_eq!(titulos, ["Termo de entrega de …"]);
    assert!(!copia_tem(&doc, b"exemplo.com.br"));
}

/// Cada cópia ganha uma identidade sorteada. Um PDF que não saiu daqui pode não ter.
fn sem_identidade(copia: &[u8]) -> Vec<u8> {
    let mut b = copia.to_vec();
    if let Some(i) = b.windows(5).rposition(|j| j == b"/ID[<") {
        b[i..i + 72].fill(0);
    }
    b
}

fn copia_tem(doc: &Document, texto: &[u8]) -> bool {
    doc.objects.values().any(|o| format!("{o:?}").as_bytes().windows(texto.len()).any(|j| j == texto))
}

#[test]
fn um_numero_curto_que_o_sorteio_da_identidade_forma_nao_e_um_dado() {
    let (_, mut copia) = cobrir(ler("cobrir/marta/versao-antiga"), "", |l| cada_vez(l, &MARTA)).unwrap();
    let i = copia.windows(5).rposition(|j| j == b"/ID[<").unwrap();
    copia[i + 7..i + 12].copy_from_slice(b"94444");
    assert_eq!(atacar(&copia, &MARTA), [""; 0]);
    copia.extend(b"\n%94444\n%%EOF");
    assert_eq!(atacar(&copia, &MARTA), ["\"94444\" nos bytes"], "fora da identidade, continua sendo");
}

#[test]
fn nada_sobra_no_texto_nem_nas_versoes_antigas() {
    for nome in ["versao-antiga", "em-pedacos", "repetido", "girada-90", "girada-180", "girada-270", "tracos"] {
        let (coberto, _) = cobrir_as_duas(nome, |_, l, d| cada_vez(l, d));
        assert_eq!(coberto.imagens, [0; 0], "{nome}");
        assert_eq!(coberto.continuam, [], "{nome}");
    }
}

#[test]
fn nada_sobra_nas_letras() {
    for nome in ["letra-ttf-com-tabela", "letra-ttf-simples", "letra-cff", "letra-cff-simples", "letra-tipo1", "letra-desenhada", "letra-de-fora"] {
        let (coberto, _) = cobrir_as_duas(nome, |_, l, d| cada_vez(l, d));
        assert_eq!(coberto.imagens, [0; 0], "{nome}");
    }
    // Sem tabela de letras o programa não sabe ler o que cobre: os lugares são os da mesma folha com tabela.
    let (coberto, _) = cobrir_as_duas("letra-ttf-sem-tabela", |pessoa, sem, d| {
        let com = letras(&mut Cobrindo::nova(ler(&format!("cobrir/{pessoa}/letra-ttf-com-tabela")), "").unwrap());
        cada_vez(&com, d).into_iter().map(|t| {
            let Onde::Letras(de, ate) = t.onde else { unreachable!() };
            let da_vez = |l: &NaTela| !l.suposta && com[t.pagina][de..ate].iter().any(|c| !c.suposta && c.quadro.toca(&l.quadro.folgada(-0.5)));
            let de = sem[t.pagina].iter().position(da_vez).unwrap();
            let ate = sem[t.pagina].iter().rposition(da_vez).unwrap() + 1;
            Trecho { pagina: t.pagina, onde: Onde::Letras(de, ate) }
        }).collect()
    });
    assert_eq!(coberto.imagens, [0; 0]);
}

#[test]
fn nada_sobra_dentro_das_fotos() {
    for nome in ["jpg", "jp2", "fax", "molde", "paleta", "dezesseis", "mascara", "no-meio"] {
        let (coberto, _) = cobrir_as_duas(&format!("foto-{nome}"), |_, _, _| {
            let mut areas = vec![area(0, [48.0, 196.0, 300.0, 252.0])];
            if nome != "no-meio" {
                areas.push(area(0, [50.0, 86.0, 180.0, 148.0]));
            }
            areas
        });
        assert_eq!(coberto.imagens, [0; 0], "{nome}");
    }
}

#[test]
fn nada_sobra_na_pagina_escaneada() {
    let (coberto, _) = cobrir_cada_uma("escaneado-com-texto", Iguais::Nao, |_, l, d| cada_vez(l, d));
    assert_eq!(coberto.imagens, [0; 0]);
}

fn da_casa(nome: &str) -> Vec<u8> {
    std::fs::read(format!("{}/../../../testes/pdfs/{nome}.pdf", env!("CARGO_MANIFEST_DIR"))).unwrap()
}

/// O texto escrito na página, com a letra que vai junto com ele, e os comentários: o que se vê fica, sem o dado.
#[test]
fn nada_sobra_do_que_se_escreveu_no_proprio_programa() {
    let anotacao = |mais: serde_json::Value| {
        let mut a = serde_json::json!({
            "autor": MARTA[0], "criadaEm": "2026-12-23T18:00:00Z", "mudadaEm": "2026-12-23T18:00:00Z", "deFora": false, "pagina": 1
        });
        a.as_object_mut().unwrap().extend(mais.as_object().unwrap().clone());
        crate::Mudanca::Por { anotacao: serde_json::from_value(a).unwrap() }
    };
    let quadro = serde_json::json!({ "x1": 60, "y1": 60, "x2": 420, "y2": 100 });
    let escrito = format!("Entregar a {}, CPF {}, {}", MARTA[0], MARTA[1], MARTA[2]);
    let mut pdf = da_casa("horta");
    pdf.extend(crate::pedidos::anotar(&pdf, "", &[
        anotacao(serde_json::json!({ "tipo": "texto", "id": "a", "quadro": quadro, "texto": escrito })),
        anotacao(serde_json::json!({ "tipo": "nota", "id": "b", "texto": format!("Ligar para {}: {}", MARTA[0], MARTA[2]) })),
    ]).unwrap());
    // Quem apaga o texto deixa a versão de antes no arquivo.
    pdf.extend(crate::pedidos::anotar(&pdf, "", &[anotacao(serde_json::json!({ "tipo": "texto", "id": "c", "quadro": quadro, "texto": MARTA[4] }))]).unwrap());
    pdf.extend(crate::pedidos::anotar(&pdf, "", &[crate::Mudanca::Apagar { id: "c".into() }]).unwrap());
    assert!(atacar(&pdf, &MARTA).len() > 5);
    let (coberto, copia) = cobrir(pdf, "", |l| cada_vez(l, &MARTA)).unwrap();
    assert_eq!(atacar(&copia, &MARTA), [""; 0]);
    let (tarjas, ruins) = embaixo_das_tarjas(&copia);
    assert!(tarjas >= 3 && ruins.is_empty(), "{tarjas} tarjas, {ruins:?}");
    assert_eq!((coberto.imagens, coberto.continuam, coberto.ficou.comentarios), (vec![], vec![], 1));
    let motor = motor().unwrap();
    let lido: String = motor.abrir(&copia, None).unwrap().pagina(0).unwrap().letras_lidas().unwrap().iter().map(|l| l.sinal).collect();
    assert!(lido.contains("Entregar a") && lido.contains("Horta em vasos"), "{lido}");
}

/// O que se preenche num formulário fica no valor, no desenho de cada lugar do campo, na letra dele e nas versões antigas.
#[test]
fn nada_sobra_do_que_se_preencheu() {
    let por = |campo: &str, valor: &str| crate::Mudanca::Preencher { campo: campo.into(), valor: vec![valor.into()] };
    for (nome, senha) in [("ficha", ""), ("ficha-com-senha", "vaso")] {
        let mut pdf = da_casa(nome);
        // O ł não está na letra do formulário: o campo ganha outra, só com o que se escreveu.
        for pedidos in [vec![por("nome", MARTA[4])], vec![por("nome", &format!("{} Małecka", MARTA[0])), por("telefone", MARTA[2]), por("endereco", MARTA[3])]] {
            pdf.extend(crate::pedidos::anotar(&pdf, senha, &pedidos).unwrap());
        }
        let (coberto, copia) = cobrir(pdf.clone(), senha, |l| cada_vez(l, &MARTA)).unwrap();
        // Sem a senha, para olhar por dentro.
        let aberta = if senha.is_empty() { copia } else { crate::senha::tirar(&copia, senha).unwrap() };
        assert_eq!(atacar(&aberta, &MARTA), [""; 0], "{nome}");
        assert!(coberto.ficou.campos > 5 && coberto.continuam.is_empty() && coberto.imagens.is_empty(), "{nome}: {coberto:?}");
        // O nome aparece nas duas páginas: quem cobre só um fica sabendo do outro.
        let (coberto, _) = cobrir(pdf, senha, |l| cada_vez(l, &MARTA[..1]).into_iter().take(1).collect()).unwrap();
        assert_eq!(coberto.continuam.iter().map(|c| &c.paginas[..]).collect::<Vec<_>>(), [&[2][..]], "{nome}");
    }
}

/// O texto invisível que "Reconhecer o texto" põe por cima da página escaneada.
#[test]
fn nada_sobra_do_texto_reconhecido() {
    let linha = |y: f64, texto: &str| {
        let mut de = 0.0;
        let palavras: Vec<_> = texto.split(' ').map(|p| {
            let mede = 6.0 * p.chars().count() as f64;
            de += mede + 4.0;
            serde_json::json!([p, de - mede - 4.0, mede])
        }).collect();
        serde_json::json!({ "x": 68, "y": y, "angulo": 0.7, "tamanho": 13.4, "palavras": palavras })
    };
    let lida = serde_json::json!([{ "pagina": 1, "linhas": [linha(697.9, &format!("Eu, {}, CPF {},", MARTA[0], MARTA[1])), linha(676.3, MARTA[3]), linha(621.6, "Hortaliças de folha")] }]);
    let pdf = crate::reconhecido::por_texto(&da_casa("escaneado"), "", &serde_json::from_value::<Vec<_>>(lida).unwrap()).unwrap();
    assert!(!atacar(&pdf, &MARTA).is_empty());
    let (coberto, copia) = cobrir(pdf, "", |l| cada_vez(l, &MARTA)).unwrap();
    assert_eq!(atacar(&copia, &MARTA), [""; 0]);
    let (tarjas, ruins) = embaixo_das_tarjas(&copia);
    assert!(tarjas == 3 && ruins.is_empty(), "{tarjas} tarjas, {ruins:?}");
    assert_eq!((coberto.imagens, coberto.continuam), (vec![], vec![]));
    let motor = motor().unwrap();
    let lido: String = motor.abrir(&copia, None).unwrap().pagina(0).unwrap().letras_lidas().unwrap().iter().map(|l| l.sinal).collect();
    assert!(lido.contains("Hortaliças de folha"), "o resto do texto reconhecido continua: {lido}");
}

#[test]
fn a_pagina_que_nao_da_para_limpar_vira_imagem() {
    // Um texto que serve de recorte, e um fundo repetido feito de texto.
    let (coberto, _) = cobrir_as_duas("invisivel", |_, l, d| cada_vez(l, d));
    assert_eq!(coberto.imagens, [1]);
    let fundo = |_: &str, l: &[Vec<NaTela>], d: &[&str]| {
        let mut t = cada_vez(l, d);
        t.push(area(0, [40.0, 50.0, 240.0, 110.0]));
        t
    };
    let (coberto, _) = cobrir_as_duas("disfarces", fundo);
    assert_eq!(coberto.imagens, [1, 2]);
    // Letras feitas de desenhos, numa página escrita de lado.
    let (coberto, _) = cobrir_cada_uma("letra-colorida", Iguais::NaVista, |_, l, d| cada_vez(l, d));
    assert_eq!(coberto.imagens, [2]);
}

/// Nas fórmulas do LaTeX há sinais que nenhuma tabela diz que letra são, e os grandes se penduram longe de onde estão
/// escritos.
#[test]
fn nada_sobra_nas_formulas() {
    for (nome, iguais) in [("formulas-de-sempre", Iguais::NosBytes), ("formulas-novas", Iguais::NosBytes), ("formulas-ps", Iguais::PorPouco)] {
        let ficam = std::cell::RefCell::new(Vec::new());
        let (coberto, copia) = cobrir_cada_uma(nome, iguais, |_, letras, d| {
            let trechos = cada_vez(letras, d);
            let some = |pagina: usize, i: usize| trechos.iter().any(|t| t.pagina == pagina && matches!(t.onde, Onde::Letras(de, ate) if (de..ate).contains(&i)));
            *ficam.borrow_mut() = letras.iter().enumerate().map(|(p, l)| l.iter().enumerate().filter(|(i, l)| !l.suposta && (l.so_o_codigo.is_some() || !l.sinal.is_whitespace()) && !some(p, *i)).count()).collect::<Vec<_>>();
            trechos
        });
        assert_eq!((coberto.imagens, coberto.continuam), (vec![], vec![]), "{nome}");
        assert_eq!(lidas(&copia).iter().map(Vec::len).collect::<Vec<_>>(), ficam.into_inner(), "{nome}: só saem as letras cobertas");
    }
}

/// O lugar das outras linhas de uma chave ou de uma matriz diz a largura do que se cobriu.
#[test]
fn a_linha_abracada_com_outras_vira_imagem() {
    let (coberto, _) = cobrir_cada_uma("formulas-abracadas", Iguais::Nao, |_, l, d| cada_vez(l, d));
    assert_eq!(coberto.imagens, [1, 2]);
}

/// A tinta do ∑ fica toda abaixo do lugar em que ele está escrito. Quem desenha a área em volta dela cobre o ∑, e só ele.
#[test]
fn a_area_em_volta_de_um_sinal_grande_o_cobre() {
    for nome in ["formulas-de-sempre", "formulas-novas", "formulas-ps"] {
        let original = ler(&format!("cobrir/marta/{nome}"));
        let antes = lidas(&original);
        let tinta = antes[2].iter().rfind(|l| l.tinta.is_some_and(|t| t.y2 - t.y1 > 12.0 && t.x2 - t.x1 > 12.0)).and_then(|l| l.tinta).unwrap();
        let (coberto, copia) = cobrir(original, "", |_| vec![area(2, [tinta.x1 - 0.5, tinta.y1 - 0.5, tinta.x2 + 0.5, tinta.y2 + 0.5])]).unwrap();
        assert_eq!(coberto.imagens, [0; 0], "{nome}");
        let depois = lidas(&copia);
        assert_eq!(depois[2].len() + 1, antes[2].len(), "{nome}");
        assert_eq!(depois[2].iter().filter(|l| l.sinal == '∑').count(), 1, "{nome}: o do texto continua");
        let (tarjas, ruins) = embaixo_das_tarjas(&copia);
        assert!(tarjas == 1 && ruins.is_empty(), "{nome}: {ruins:?}");
    }
}
