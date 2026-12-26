//! O que fica depois de cobrir é o que havia antes: em todos os PDFs de prova, e com cada tipo de letra.

use super::ataque::{cobrir, ler};
use super::fontes::Refeita;
use super::pagina::{Banca, Destino, Plano};
use super::{conferencia, fechar, fontes, foto, geometria::Caixa, leitura, limpo, pagina, Onde, Trecho};
use crate::conferir::{diferenca_fora_de, Diferenca, LADO};
use crate::falha::Motivo;
use crate::inteiro::Inteiro;
use crate::pdfium::{motor, Pdf};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap};

/// Quanto um pedaço da página pode mudar, de 0 a 255: a borda de um campo pode sair um fio mais clara.
const IGUAL: f64 = 2.0;

/// O nome de cada PDF de prova e os bytes dele, com a senha quando pede uma.
fn provas(pasta: &str) -> Vec<(String, Vec<u8>, &'static str)> {
    let mut v: Vec<_> = std::fs::read_dir(pasta).unwrap().flatten().map(|f| f.path()).filter(|c| c.extension().is_some_and(|e| e == "pdf")).collect();
    v.sort();
    v.into_iter().map(|c| {
        let nome = c.file_stem().unwrap().to_string_lossy().into_owned();
        let senha = if nome == "senha" || nome == "ficha-com-senha" || nome.starts_with("cifra-") || nome == "so-o-dono-anota" { "vaso" } else { "" };
        (nome, std::fs::read(c).unwrap(), senha)
    }).collect()
}

fn mudou(antes: &Pdf, depois: &Pdf, i: usize) -> Option<Diferenca> {
    diferenca_fora_de(antes, depois, i, LADO, |_, _| {}).unwrap()
}

fn escritas(pdf: &Pdf, i: usize) -> String {
    pdf.pagina(i).and_then(|p| p.letras_lidas()).unwrap_or_default().iter().filter(|l| !l.suposta && !l.sinal.is_whitespace()).map(|l| l.sinal).collect()
}

/// De sete em sete palavras. Cada cópia passa por toda a conferência; aqui se vê também que só saíram as letras cobertas.
fn cobrir_palavras(pasta: &str, estragados: &[&str], imagens: &[(&str, &[usize])]) {
    for (nome, bytes, senha) in provas(pasta) {
        // De cada página, o que tem de sobrar.
        let mut resto: Vec<String> = Vec::new();
        let mut quantos = 0;
        let feito = cobrir(bytes, senha, |paginas| {
            let mut trechos = Vec::new();
            for (pagina, letras) in paginas.iter().enumerate() {
                let espaco = |i: usize| letras.get(i).is_none_or(|l| l.sinal.is_whitespace());
                let mut sai = vec![false; letras.len()];
                let comecos = (0..letras.len()).filter(|&i| !espaco(i) && (i == 0 || espaco(i - 1)));
                for de in comecos.skip(1).step_by(7) {
                    let ate = (de..).find(|&i| espaco(i)).unwrap();
                    sai[de..ate].fill(true);
                    trechos.push(Trecho { pagina, onde: Onde::Letras(de, ate) });
                }
                resto.push(letras.iter().zip(sai).filter(|(l, sai)| !sai && !l.suposta && !l.sinal.is_whitespace()).map(|(l, _)| l.sinal).collect());
            }
            quantos = trechos.len();
            trechos
        });
        let (coberto, copia) = match feito {
            Ok(f) => f,
            Err(e) => {
                assert!(estragados.contains(&&nome[..]) || e.motivo == Motivo::PedidoErrado && quantos == 0, "{nome}: {e}");
                continue;
            }
        };
        assert_eq!(coberto.imagens, imagens.iter().find(|i| i.0 == nome).map_or(&[][..], |i| i.1), "{nome}");
        let motor = motor().unwrap();
        let copia = motor.abrir(&copia, Some(senha)).unwrap();
        assert_eq!(copia.paginas(), resto.len(), "{nome}");
        for (i, resto) in resto.iter().enumerate().filter(|(i, _)| !coberto.imagens.contains(&(i + 1))) {
            let em_ordem = |t: &str| {
                let mut v: Vec<char> = t.chars().collect();
                v.sort_unstable();
                String::from_iter(v)
            };
            assert_eq!(em_ordem(&escritas(&copia, i)), em_ordem(resto), "{nome}, página {}", i + 1);
        }
    }
}

#[test]
fn cobre_palavras_dos_pdfs_da_oficina() {
    cobrir_palavras("tests/pdfs", &["cifra-sem-numero"], &[]);
}

#[test]
fn cobre_palavras_dos_pdfs_de_prova() {
    // Na segunda página de "formulas" uma das palavras é um pedaço de dentro de um colchete alto; em "fracoes", das contas com raiz e integral.
    cobrir_palavras("../../../testes/pdfs", &["cortado", "estragado"], &[("formulas", &[2]), ("fracoes", &[4, 5])]);
}

#[test]
fn cobre_palavras_dos_pdfs_do_dia_a_dia() {
    cobrir_palavras("../../../testes/pdfs/dia-a-dia", &[], &[]);
}

/// Todas as letras refeitas e o texto escrito de novo: o PDFium tem de ver o mesmo.
#[test]
fn a_letra_feita_de_novo_e_a_mesma() {
    let motor = motor().unwrap();
    for nome in ["letra-ttf-com-tabela", "letra-ttf-simples", "letra-cff", "letra-cff-simples", "letra-tipo1", "letra-desenhada", "repetido", "girada-90"] {
        let bruto = ler(&format!("cobrir/marta/{nome}"));
        let de = Inteiro::mesmo_assinado(&bruto, "", &motor.abrir(&bruto, None).unwrap()).unwrap();
        let base = limpo::limpar(&de).pdf;
        let bytes = base.escrever(&BTreeMap::new(), None).unwrap();
        let pdf = motor.abrir(&bytes, None).unwrap();
        let mut banca = Banca::nova(&base);
        let lidas: Vec<_> = (0..pdf.paginas()).map(|i| leitura::ler(&motor, &pdf, &base, &mut banca, i).olhada.unwrap()).collect();
        let mut todos: BTreeMap<ObjectId, Vec<u32>> = BTreeMap::new();
        for (id, codigos) in lidas.iter().flat_map(|o| leitura::usados(&o.glifos, |_| true)) {
            let v = todos.entry(id).or_default();
            v.extend(codigos.into_iter().filter(|c| !v.contains(c)).collect::<Vec<_>>());
        }
        let (mut novas, mut trocas) = (HashMap::new(), BTreeMap::<ObjectId, Object>::new());
        for (n, (id, codigos)) in todos.iter().enumerate() {
            let letra = banca.letra(&base, *id).unwrap();
            match fontes::refazer(&base, &letra, codigos, n, false, &mut || banca.numero()).unwrap_or_else(|| panic!("{nome}: {id:?} não se refaz")) {
                Refeita::Mesma { objeto, outros } => {
                    trocas.extend(outros);
                    trocas.insert(*id, objeto);
                }
                Refeita::Outra(mut nova) => {
                    trocas.extend(std::mem::take(&mut nova.outros));
                    trocas.insert(*id, nova.objeto.clone());
                    novas.insert(*id, nova);
                }
            }
        }
        for (i, o) in lidas.iter().enumerate() {
            // Uma em cada três se escreve pelo caminho das que andam.
            let destinos: Vec<_> = o.glifos.iter().enumerate().map(|(k, g)| if k % 3 == 1 { Destino::Vai { para: g.origem(), comeca: false } } else { Destino::Fica }).collect();
            let r = pagina::refazer(&motor, &base, &mut banca, i, o, &Plano { destinos: &destinos, tarjas: &[], faixas: &[], letras: &novas }).unwrap();
            let desenho = banca.por(Stream::new(lopdf::Dictionary::new(), r.desenho));
            let id = base.paginas()[i];
            trocas.insert(id, fechar::com_outro_desenho(&base, id, desenho, r.recursos).into());
        }
        trocas.append(&mut banca.novos);
        let novo = fechar::juntar(&base, trocas).escrever(&BTreeMap::new(), None).unwrap();
        let depois = motor.abrir(&novo, None).unwrap();
        for i in 0..pdf.paginas() {
            assert_eq!(escritas(&depois, i), escritas(&pdf, i), "{nome}, página {}", i + 1);
            let d = mudou(&pdf, &depois, i);
            assert!(d.is_none_or(|d| d.pedaco < IGUAL), "{nome}, página {}", i + 1);
        }
    }
}

/// Tirar o que não se usa não muda o que se vê.
#[test]
fn o_pdf_limpo_desenha_igual() {
    let motor = motor().unwrap();
    for pasta in ["tests/pdfs", "../../../testes/pdfs", "../../../testes/pdfs/dia-a-dia"] {
        for (nome, bytes, senha) in provas(pasta) {
            let Ok(antes) = motor.abrir(&bytes, Some(senha)) else { continue };
            let Ok(de) = Inteiro::mesmo_assinado(&bytes, senha, &antes) else { continue };
            let limpo = if limpo::faltam_desenhos(&de) {
                let com = antes.com_os_desenhos().unwrap();
                let pdf = motor.abrir(&com, None).unwrap();
                limpo::limpar(&Inteiro::mesmo_assinado(&com, "", &pdf).unwrap())
            } else {
                limpo::limpar(&de)
            };
            let novo = limpo.pdf.escrever(&BTreeMap::new(), None).unwrap();
            let depois = motor.abrir(&novo, None).unwrap();
            // Os primeiros bastam: as páginas de um PDF se parecem.
            for i in (0..antes.paginas().min(8)).filter(|i| antes.pagina(*i).is_some() && limpo.paginas[*i].tirados.is_empty() && !limpo.paginas[*i].duvida) {
                let d = mudou(&antes, &depois, i);
                assert!(d.as_ref().is_none_or(|d| d.pedaco < IGUAL), "{nome}, página {}: {:?}", i + 1, d.map(|d| d.pedaco));
            }
        }
    }
}

/// Uma página cheia de linhas de texto, cada uma `anda` pontos fora do lugar, com ou sem um risco fino.
fn cheia_de_linhas(anda: f64, com_risco: bool) -> Vec<u8> {
    let mut desenho = String::new();
    for i in 0..70 {
        let y = 800.0 - 10.7 * f64::from(i) + anda;
        desenho += &format!("BT /F 10 Tf 1 0 0 1 40 {y:.3} Tm (mais uma linha comum, de um texto comprido que enche a folha de um lado ao outro, sem nada demais) Tj ET\n");
    }
    if com_risco {
        desenho += "0.8 w 40 30 m 550 30 l S\n";
    }
    let mut pdf = Document::with_version("1.5");
    let paginas = pdf.new_object_id();
    let letra = pdf.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" });
    let desenho = pdf.add_object(Stream::new(dictionary! {}, desenho.into_bytes()));
    let pagina = pdf.add_object(dictionary! { "Type" => "Page", "Parent" => paginas, "Contents" => desenho, "Resources" => dictionary! { "Font" => dictionary! { "F" => letra } } });
    pdf.set_object(paginas, dictionary! { "Type" => "Pages", "Kids" => vec![pagina.into()], "Count" => 1, "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()] });
    let raiz = pdf.add_object(dictionary! { "Type" => "Catalog", "Pages" => paginas });
    pdf.trailer.set("Root", raiz);
    let mut bytes = Vec::new();
    pdf.save_to(&mut bytes).unwrap();
    bytes
}

/// Um fio de diferença no lugar das linhas não é uma página que mudou. Um risco que sumiu é.
#[test]
fn a_conferencia_nao_desconfia_de_um_fio() {
    let motor = motor().unwrap();
    let estranho = |anda: f64, com_risco: bool| {
        let (a, b) = (cheia_de_linhas(0.0, true), cheia_de_linhas(anda, com_risco));
        let (a, b) = (motor.abrir(&a, None).unwrap(), motor.abrir(&b, None).unwrap());
        let letras = a.pagina(0).unwrap().letras_lidas().unwrap().iter().filter(|l| !l.suposta).map(|l| (Some(l.sinal), l.origem)).collect();
        let lugar = foto::da_tela(Caixa { x1: 0.0, y1: 0.0, x2: 595.0, y2: 842.0 }, 0);
        conferencia::pagina(&a, &b, 0, lugar, &conferencia::Esperada { letras, tarjas: Vec::new(), imagem: false }, &[]).unwrap()
    };
    // Num desenho só, a linha que pula um ponto parece uma mudança.
    for anda in (-5..=5).map(|n| f64::from(n) * 0.01) {
        assert_eq!(estranho(anda, true), None, "{anda}");
        assert_eq!(estranho(anda, false), Some("o resto da página mudou"), "{anda}");
    }
}
