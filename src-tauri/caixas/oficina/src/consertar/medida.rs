//! Quanto se recupera de cada PDF de prova, estragado de cada jeito. Demora: só roda quando se pede.
//!
//!     cargo test --config profile.dev.opt-level=2 consertar::medida -- --ignored --nocapture
//!
//! Com `ESTRAGADOS=pasta`, deixa nela cada arquivo estragado e o que saiu dele, para abrir em outros programas.
//! Se o `qpdf` está no computador, mostra ao lado o que ele recupera dos mesmos arquivos.

use super::estragador::{estragos, sorteado};
use crate::conferir::diferenca;
use super::{consertar, Conserto, Consertado};
use crate::pdfium::{motor, Pdf};
use std::collections::BTreeMap;
use std::io::Write;

/// Quanto o desenho pode mudar, em média, de 0 a 255, e a página ainda ser a mesma.
const IGUAL: f64 = 0.02;
/// O desenho da assinatura muda de lugar no arquivo, e a beirada das letras dele muda um tico.
const ASSINADA: f64 = 0.1;

pub fn provas() -> Vec<(String, Vec<u8>, &'static str)> {
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    // Uma pasta de fora do repositório, para medir com mais PDFs.
    let de_fora = std::env::var("PROVAS").unwrap_or_default();
    let pastas = if de_fora.is_empty() { &["../../../testes/pdfs", "../../../testes/pdfs/dia-a-dia", "../../../testes/pdfs/planilhas", "tests/pdfs"][..] } else { &[&de_fora[..]][..] };
    let mut v: Vec<_> = pastas.iter().flat_map(|p| std::fs::read_dir(raiz.join(p)).unwrap().flatten()).map(|f| f.path()).filter(|c| c.extension().is_some_and(|e| e == "pdf")).collect();
    v.sort();
    v.into_iter()
        .map(|c| {
            let nome = c.file_stem().unwrap().to_string_lossy().into_owned();
            let senha = if nome == "senha" || nome == "ficha-com-senha" || nome.starts_with("cifra-") || nome == "so-o-dono-anota" { "vaso" } else { "" };
            (nome, std::fs::read(c).unwrap(), senha)
        })
        .collect()
}

/// Os já estragados, e um que o PDFium não mostra inteiro nem quando são.
pub const JA_ESTRAGADOS: [&str; 4] = ["estragad", "cortado", "sem-indice", "como-o-word"];

fn textos_de(bytes: &[u8], senha: &str) -> Option<Vec<String>> {
    let motor = motor().unwrap();
    let sao = motor.abrir(bytes, Some(senha)).ok()?;
    Some((0..sao.paginas()).map(|i| escritas(&sao, i)).collect())
}

pub fn escritas(pdf: &Pdf, i: usize) -> String {
    pdf.pagina(i).and_then(|p| p.letras_lidas()).unwrap_or_default().iter().filter(|l| !l.suposta && !l.sinal.is_whitespace()).map(|l| l.sinal).collect()
}

fn mesmo_texto(sao: &str, novo: &str, assinado: bool) -> bool {
    // O desenho da assinatura passa a ser da página, e o texto dele também.
    if assinado { novo.starts_with(sao) } else { novo == sao }
}

/// As páginas do original que estão iguais em `novo`, no mesmo lugar.
fn iguais(sao: &Pdf, textos: &[String], novo: &Pdf, assinado: bool) -> Vec<usize> {
    let mudou = |i: usize| if assinado { crate::conferir::diferenca_fora_de(sao, novo, i, 400.0, |_, _| {}) } else { diferenca(sao, novo, i, true) };
    let a_mesma = |i: &usize| *i < novo.paginas() && mesmo_texto(&textos[*i], &escritas(novo, *i), assinado) && mudou(*i).is_ok_and(|d| d.is_some_and(|d| if assinado { d.media <= ASSINADA && d.pedaco < 0.5 } else { d.media <= IGUAL }));
    (0..sao.paginas()).filter(a_mesma).collect()
}

#[derive(Default)]
struct Conta {
    paginas: usize,
    certas: usize,
    qpdf: usize,
    /// Páginas que não estão iguais, e das quais nada se diz.
    caladas: usize,
    /// Páginas iguais dadas como incompletas.
    alarmes: usize,
}

fn do_qpdf(bytes: &[u8], senha: &str, vez: usize) -> Option<Vec<u8>> {
    let pasta = std::env::temp_dir();
    let (de, para) = (pasta.join(format!("qpdf-{}-{vez}.pdf", std::process::id())), pasta.join(format!("qpdf-{}-{vez}-saiu.pdf", std::process::id())));
    std::fs::write(&de, bytes).ok()?;
    let _ = std::fs::remove_file(&para);
    let _ = std::process::Command::new("qpdf").arg(format!("--password={senha}")).arg(&de).arg(&para).stderr(std::process::Stdio::null()).status().ok()?;
    let saiu = std::fs::read(&para).ok();
    let _ = (std::fs::remove_file(de), std::fs::remove_file(para));
    saiu
}

/// O que se consertou, conferido página por página contra o original.
pub struct Provado {
    pub certas: usize,
    pub caladas: Vec<u32>,
    pub alarmes: usize,
    pub motivo: String,
    pub pdf: Vec<u8>,
}

/// `sao`: o PDF antes do estrago, com o texto de cada página.
pub fn provar(sao: (&[u8], &[String]), estragado: &[u8], senha: &str) -> Provado {
    let (deu, pdf) = match consertar(estragado, senha, None) {
        Ok(r) => r,
        Err(f) => return Provado { certas: 0, caladas: Vec::new(), alarmes: 0, motivo: format!("{:?} {}", f.motivo, f.detalhe), pdf: Vec::new() },
    };
    let motivo = serde_json::to_string(&deu).unwrap();
    let (c, novo) = match deu {
        Conserto::EmOrdem { paginas } => (Consertado { paginas, ..Consertado::default() }, estragado.to_vec()),
        Conserto::Consertado(c) => (c, pdf),
        _ => return Provado { certas: 0, caladas: Vec::new(), alarmes: 0, motivo, pdf },
    };
    let motor = motor().unwrap();
    let (sao_pdf, novo_pdf) = (motor.abrir(sao.0, Some(senha)).unwrap(), motor.abrir(&novo, Some(senha)).unwrap());
    let iguais = if c.sem_lugar == 0 && !c.incerta && !c.sem_ordem { iguais(&sao_pdf, sao.1, &novo_pdf, c.assinado) } else { em_ordem(&sao_pdf, sao.1, &novo_pdf, &c) };
    // Quando a tela diz que a última mudança pode ter se perdido, ela também fala da página que voltou ao que era.
    let dita = |i: usize| c.ultima_mudanca || c.faltas.iter().any(|f| f.pagina as usize == i + 1);
    let mut caladas: Vec<u32> = (0..novo_pdf.paginas()).filter(|&i| !iguais.contains(&i) && !dita(i)).map(|i| i as u32 + 1).collect();
    let sumidas = sao_pdf.paginas().saturating_sub(novo_pdf.paginas() + c.sem_lugar as usize);
    if !c.incerta && sumidas > 0 {
        caladas.push(0);
    }
    let alarmes = iguais.iter().filter_map(|i| c.faltas.iter().find(|f| f.pagina as usize == i + 1)).inspect(|f| if std::env::var("ALARMES").is_ok() { println!("alarme {f:?}") }).count();
    let certas = iguais.len();
    drop((sao_pdf, novo_pdf));
    Provado { certas, caladas, alarmes, motivo, pdf: novo }
}

/// O mesmo que `diferenca`, entre páginas de números diferentes.
fn parecidas(sao: &Pdf, j: usize, novo: &Pdf, i: usize, assinado: bool) -> bool {
    let ((l, a), (l2, a2)) = (sao.tamanho(j), novo.tamanho(i));
    let medidas = crate::conferir::medidas((l, a), 400.0);
    let desenho = |p: &Pdf, i| if assinado { p.desenho_inteiro(i, medidas) } else { p.desenho(i, medidas, true) }.ok().flatten();
    let (Some(x), Some(y)) = (desenho(sao, j), desenho(novo, i)) else { return false };
    let soma: u64 = x.iter().zip(&y).map(|(a, b)| u64::from(a.abs_diff(*b))).sum();
    (l - l2).abs() < 0.01 && (a - a2).abs() < 0.01 && soma as f64 / (x.len() as f64 * 0.75) <= if assinado { ASSINADA } else { IGUAL }
}

/// Quando faltam páginas sem lugar certo, as de `novo` que são alguma do original, na mesma ordem, se ela se sabe.
fn em_ordem(sao: &Pdf, textos: &[String], novo: &Pdf, c: &Consertado) -> Vec<usize> {
    let mut de = 0;
    (0..novo.paginas()).filter(|&i| {
        let escrito = escritas(novo, i);
        let achada = (de..sao.paginas()).find(|&j| mesmo_texto(&textos[j], &escrito, c.assinado) && parecidas(sao, j, novo, i, c.assinado));
        achada.inspect(|j| de = if c.sem_ordem { 0 } else { j + 1 }).is_some()
    }).collect()
}

#[test]
#[ignore]
fn quanto_se_recupera() {
    let so = std::env::var("SO").unwrap_or_default();
    let jeito = std::env::var("JEITO").unwrap_or_default();
    let com_qpdf = std::process::Command::new("qpdf").arg("--version").output().is_ok();
    let pasta = std::env::var("ESTRAGADOS").ok().map(std::path::PathBuf::from);
    // Para vários processos dividirem o trabalho: "0/4", "1/4"…
    let parte = std::env::var("PARTE").unwrap_or("0/1".into());
    let (parte, partes) = parte.split_once('/').map(|(a, b)| (a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
    let mut contas: BTreeMap<String, Conta> = BTreeMap::new();
    let (mut mentiras, mut vez) = (Vec::new(), 0);
    let provas = provas().into_iter().enumerate().filter(|(i, (n, ..))| i % partes == parte && n.contains(&so));
    for (_, (nome, bytes, senha)) in provas {
        if JA_ESTRAGADOS.iter().any(|r| nome.contains(r)) {
            continue;
        }
        let Some(textos) = textos_de(&bytes, senha) else { continue };
        for e in estragos(&bytes).into_iter().filter(|e| e.nome.contains(&jeito)) {
            vez += 1;
            let c = contas.entry(e.nome.clone()).or_default();
            c.paginas += textos.len();
            let p = provar((&bytes, &textos), &e.bytes, senha);
            c.certas += p.certas;
            c.caladas += p.caladas.len();
            c.alarmes += p.alarmes;
            if !p.caladas.is_empty() || p.alarmes > 0 || p.certas < textos.len() {
                mentiras.push(format!("{nome}, {}: {} de {}; caladas {:?}; alarmes {}; {}", e.nome, p.certas, textos.len(), p.caladas, p.alarmes, p.motivo));
            }
            if let Some(pasta) = &pasta {
                let nome = format!("{nome} {}", e.nome.replace(['%', '/'], ""));
                std::fs::write(pasta.join(format!("{nome}.pdf")), &e.bytes).unwrap();
                std::fs::write(pasta.join(format!("{nome} (saiu).pdf")), &p.pdf).unwrap();
            }
            if com_qpdf {
                let motor = motor().unwrap();
                let sao = motor.abrir(&bytes, Some(senha)).unwrap();
                let conta = |novo: &[u8]| motor.abrir(novo, Some(senha)).map(|p| iguais(&sao, &textos, &p, false).len()).unwrap_or_default();
                c.qpdf += do_qpdf(&e.bytes, senha, vez).map(|p| conta(&p)).unwrap_or_default();
            }
        }
    }
    let mut saida = String::new();
    let mut tudo = Conta::default();
    for (nome, c) in &contas {
        saida += &format!("{nome:42} {:5} páginas  certas {:5}  qpdf {:5}  caladas {:4}  alarmes {:4}\n", c.paginas, c.certas, c.qpdf, c.caladas, c.alarmes);
        for (soma, n) in [(&mut tudo.paginas, c.paginas), (&mut tudo.certas, c.certas), (&mut tudo.qpdf, c.qpdf), (&mut tudo.caladas, c.caladas), (&mut tudo.alarmes, c.alarmes)] {
            *soma += n;
        }
    }
    saida += &format!("{:42} {:5} páginas  certas {:5}  qpdf {:5}  caladas {:4}  alarmes {:4}\n", "TUDO", tudo.paginas, tudo.certas, tudo.qpdf, tudo.caladas, tudo.alarmes);
    let _ = std::io::stdout().write_all(saida.as_bytes());
    std::fs::write(std::env::temp_dir().join(format!("medida-{parte}.txt")), saida + &mentiras.join("\n")).unwrap();
}

/// O mesmo, com estragos sorteados: `VEZES` por PDF, a partir do número `SEMENTE`. Mostra cada página calada.
#[test]
#[ignore]
fn quanto_se_recupera_do_que_se_sorteia() {
    let numero = |nome: &str, sem: u64| std::env::var(nome).map_or(sem, |v| v.parse().unwrap());
    let (primeira, vezes, parte, partes) = (numero("SEMENTE", 1), numero("VEZES", 10), numero("PARTE", 0), numero("PARTES", 1));
    let so = std::env::var("SO").unwrap_or_default();
    let pasta = std::env::var("ESTRAGADOS").ok().map(std::path::PathBuf::from);
    let mut contas: BTreeMap<String, Conta> = BTreeMap::new();
    for (i, (nome, bytes, senha)) in provas().into_iter().enumerate() {
        if i as u64 % partes != parte || !nome.contains(&so) || JA_ESTRAGADOS.iter().any(|r| nome.contains(r)) {
            continue;
        }
        let Some(textos) = textos_de(&bytes, senha) else { continue };
        for semente in primeira..primeira + vezes {
            let e = sorteado(&bytes, semente);
            let p = provar((&bytes, &textos), &e.bytes, senha);
            let c = contas.entry(e.nome.split(',').next().unwrap().to_string()).or_default();
            c.paginas += textos.len();
            c.certas += p.certas;
            c.caladas += p.caladas.len();
            c.alarmes += p.alarmes;
            if !p.caladas.is_empty() {
                println!("calada: {nome}, semente {semente}, {}, de {}: {:?}; {}", e.nome, bytes.len(), p.caladas, p.motivo);
                if let Some(pasta) = &pasta {
                    std::fs::write(pasta.join(format!("{nome} {semente}.pdf")), &e.bytes).unwrap();
                    std::fs::write(pasta.join(format!("{nome} {semente} (saiu).pdf")), &p.pdf).unwrap();
                }
            }
        }
    }
    for (nome, c) in contas {
        println!("{nome:20} {:5} páginas  certas {:5}  caladas {:4}  alarmes {:4}", c.paginas, c.certas, c.caladas, c.alarmes);
    }
}

/// Dois PDFs colados, com a emenda estragada de vários jeitos: ou as páginas dos dois vêm, ou se diz que faltou.
#[test]
#[ignore]
fn quanto_se_recupera_dos_colados() {
    let provas: Vec<_> = provas().into_iter().filter(|(n, _, senha)| senha.is_empty() && !JA_ESTRAGADOS.iter().any(|r| n.contains(r))).filter_map(|(n, b, _)| Some((n, textos_de(&b, "")?, b))).collect();
    let mut contas: BTreeMap<&str, [usize; 3]> = BTreeMap::new();
    for (i, passo) in (0..provas.len()).flat_map(|i| [(i, 1), (i, 5), (i, 17), (i, 30)]) {
        let ((na, ta, a), (nb, tb, b)) = (&provas[i], &provas[(i + passo) % provas.len()]);
        let colado = [&a[..], b].concat();
        let trocado = |onde: usize, com: &[u8]| [&colado[..onde], com, &colado[onde + com.len()..]].concat();
        let sem = |de: usize, ate: usize| [&colado[..de], &colado[ate..]].concat();
        let linha = b.iter().position(|c| *c == b'\n' || *c == b'\r').unwrap() + 1;
        let zeros = |de: usize, quantos: usize| super::estragador::com_zeros(&colado, de, quantos);
        for (jeito, estragado) in [
            ("inteiros", colado.clone()),
            ("um byte do segundo", trocado(a.len() + 3, b"Q")),
            ("um byte do primeiro", trocado(3, b"Q")),
            ("sem a linha do segundo", sem(a.len(), a.len() + linha)),
            ("sem a linha do primeiro", sem(0, linha)),
            ("menos 60 bytes na emenda", sem(a.len() - 30, a.len() + 30)),
            ("64 zeros na emenda", zeros(a.len() - 32, 64)),
            ("600 zeros na emenda", zeros(a.len() - 300, 600)),
            ("3000 zeros na emenda", zeros(a.len().saturating_sub(1500), 3000)),
            ("sem a linha e cortado", [&a[..], &b[linha..b.len() * 3 / 4]].concat()),
        ] {
            let conta = contas.entry(jeito).or_default();
            conta[0] += 1;
            let deu = consertar(&estragado, "", None);
            let (certo, dito) = match &deu {
                Ok((Conserto::Consertado(c), pdf)) => {
                    let ha = textos_de(pdf, "").unwrap();
                    let falta = |quais: &[&Vec<String>]| {
                        let esperadas: Vec<&String> = quais.iter().flat_map(|q| q.iter()).collect();
                        let caladas = ha.iter().enumerate().filter(|(i, t)| esperadas.get(*i) != Some(t) && !(c.assinado && esperadas.get(*i).is_some_and(|e| t.starts_with(&e[..]))) && !c.faltas.iter().any(|f| f.pagina as usize == i + 1)).count();
                        caladas > 0 && !c.sem_ordem && !c.ultima_mudanca && !c.incerta || ha.len() + (c.sem_lugar as usize) < esperadas.len() && !c.incerta && !c.ultima_mudanca
                    };
                    let um_so = c.colados == 1 && (c.perdidos + c.trancados > 0 || c.ultima_mudanca || c.incerta);
                    (c.colados == 2 && !falta(&[ta, tb]), !falta(&[ta, tb]) || um_so && (!falta(&[ta]) || !falta(&[tb])))
                }
                Ok((Conserto::EmOrdem { .. }, _)) => (false, false),
                _ => (false, true),
            };
            conta[1] += usize::from(certo);
            if !dito {
                conta[2] += 1;
                println!("calado: {na} + {nb}, {jeito}: {}", deu.map(|d| serde_json::to_string(&d.0).unwrap()).unwrap_or_default());
            }
        }
    }
    contas.iter().for_each(|(jeito, [vezes, certos, calados])| println!("{jeito:28} {vezes:4} vezes  os dois {certos:4}  calados {calados:4}"));
}

/// Numa pasta de PDFs de fora do repositório (`PASTA`), quais o PDFium abre com o índice certo e mesmo assim não são dados
/// como em ordem.
#[test]
#[ignore]
fn os_saos_de_uma_pasta() {
    let mut a_ver = vec![std::path::PathBuf::from(std::env::var("PASTA").unwrap())];
    let (mut vistos, mut em_ordem) = (0, 0);
    while let Some(pasta) = a_ver.pop() {
        for caminho in std::fs::read_dir(pasta).unwrap().flatten().map(|f| f.path()) {
            if caminho.is_dir() {
                a_ver.push(caminho);
                continue;
            }
            if caminho.extension().is_none_or(|e| e != "pdf") {
                continue;
            }
            let bytes = std::fs::read(&caminho).unwrap();
            let certo = motor().unwrap().abrir(&bytes, None).map(|p| p.indice_certo());
            let agora = std::time::Instant::now();
            let deu = consertar(&bytes, "", None);
            vistos += 1;
            match (&deu, certo) {
                (Ok((Conserto::EmOrdem { .. }, _)), _) => em_ordem += 1,
                (deu, certo) => println!("{} | índice certo: {certo:?} | {} | {:?}", caminho.display(), match deu { Ok((c, _)) => serde_json::to_string(c).unwrap(), Err(f) => format!("{:?} {}", f.motivo, f.detalhe) }, agora.elapsed()),
            }
        }
    }
    println!("{em_ordem} em ordem de {vistos}");
}

/// Quanto tempo e quanta memória um arquivo só pede (`ARQUIVO`). Com `LER`, o que acontece quando o leitor o abre.
#[test]
#[ignore]
fn quanto_um_arquivo_pede() {
    let bytes = std::fs::read(std::env::var("ARQUIVO").unwrap()).unwrap();
    let agora = std::time::Instant::now();
    let deu = if std::env::var("LER").is_ok() {
        crate::pedidos::remontar(&bytes, "").map(|r| format!("remontado, {} perdidas", r.perdidas.len())).map_err(|f| format!("{:?} {}", f.motivo, f.detalhe))
    } else {
        consertar(&bytes, "", None).map(|(c, _)| serde_json::to_string(&c).unwrap()).map_err(|f| format!("{:?} {}", f.motivo, f.detalhe))
    };
    let pico = std::fs::read_to_string("/proc/self/status").unwrap_or_default().lines().find(|l| l.starts_with("VmHWM")).map(str::to_owned);
    println!("{deu:?} em {:?}, {pico:?}", agora.elapsed());
}
