use super::*;
use confianca::Cadeia;
use Porque::*;
use Quem::*;

pub fn inventadas() -> Autoridades {
    Autoridades::novas(
        Cadeia::nova(include_bytes!("prova/govbr-raizes.der"), include_bytes!("prova/govbr-meio.der")),
        Cadeia::nova(include_bytes!("prova/icp-raizes.der"), include_bytes!("prova/icp-meio.der")),
        include_bytes!("prova/icp-outras.der"),
    )
}

fn ver(nome: &str) -> Vec<Assinatura> {
    let bytes = std::fs::read(format!("src/verificar/prova/{nome}.pdf")).unwrap();
    let doc = Documento::abrir(&bytes, "", false).unwrap();
    verificar(&bytes, "", &doc, &inventadas())
}

#[test]
fn cada_caso() {
    let joana = "Joana Prates";
    let helena = "Helena Duarte Pires";
    let casos: &[(&str, &[(&str, Result<Quem, Porque>, Option<bool>)])] = &[
        ("govbr", &[(joana, Ok(GovBr), Some(false))]),
        ("trocado", &[(joana, Ok(GovBr), Some(true))]),
        ("anotado-depois", &[(joana, Ok(GovBr), Some(true))]),
        ("tapado-depois", &[(joana, Ok(GovBr), Some(true))]),
        ("campo-falso", &[(joana, Ok(GovBr), Some(true))]),
        ("duas", &[(joana, Ok(GovBr), Some(false)), (helena, Ok(IcpBrasil), Some(false))]),
        ("tapado-entre-duas", &[(joana, Ok(GovBr), Some(true)), (helena, Ok(IcpBrasil), Some(false))]),
        ("tapado-depois-de-duas", &[(joana, Ok(GovBr), Some(true)), (helena, Ok(IcpBrasil), Some(true))]),
        ("tapa-a-pagina", &[(joana, Ok(GovBr), Some(true)), (helena, Ok(IcpBrasil), Some(false))]),
        ("govbr-e-curva-521", &[(joana, Ok(GovBr), Some(false)), (helena, Err(Tipo), None)]),
        ("govbr-e-sha1", &[(joana, Ok(GovBr), None), ("", Err(Tipo), None)]),
        ("duas-govbr", &[(joana, Ok(GovBr), Some(false)), (joana, Ok(GovBr), Some(false))]),
        ("icp", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("icp-com-dss", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("icp-dss-e-nota", &[(helena, Ok(IcpBrasil), Some(true))]),
        ("icp-com-carimbo", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("icp-so-a-pessoa", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("empresa", &[("PADARIA DO LARGO LTDA", Ok(IcpBrasil), Some(false))]),
        ("curva-256", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("curva-521", &[(helena, Err(Tipo), None)]),
        ("vencida", &[(joana, Err(ForaDoPrazo), Some(false))]),
        ("de-2019", &[(helena, Ok(IcpBrasil), Some(false))]),
        ("de-2019-hoje", &[(helena, Err(ForaDoPrazo), Some(false))]),
        ("de-outra-autoridade", &[(helena, Err(Autoridade), Some(false))]),
        ("solta", &[(joana, Err(Desconhecido), Some(false))]),
        ("falsa", &[(joana, Err(Desconhecido), Some(false))]),
        ("de-pessoa", &[("Maria Inventada", Err(Desconhecido), Some(false))]),
        ("embrulho", &[("", Err(NaoConfere), Some(true))]),
        ("sha1", &[("", Err(Tipo), None)]),
        ("conta-trocada", &[("", Err(NaoConfere), None)]),
        ("campo-que-esperava", &[(joana, Ok(GovBr), Some(false))]),
        ("campo-que-espera-outra", &[(joana, Ok(GovBr), Some(false))]),
    ];
    let mut erros = Vec::new();
    for (nome, certo) in casos {
        let saiu = ver(nome);
        let saiu: Vec<_> = saiu.iter().map(|a| (&a.nome[..], a.quem.ok_or_else(|| a.porque.unwrap()), a.mudou)).collect();
        if saiu != *certo {
            erros.push(format!("{nome}: saiu {saiu:?}, devia ser {certo:?}"));
        }
    }
    assert!(erros.is_empty(), "\n{}", erros.join("\n"));
}

/// O que a tela recebe de cada PDF de prova: é com isto que ela se testa e se vê no navegador (src/ponte/assinaturas.ts).
/// Mudou aqui? Rode com ESCREVER_CONTRATO=1 e veja o que a tela diz de diferente.
#[test]
fn a_tela_le_o_mesmo() {
    let caminho = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../testes/contratos/assinaturas.json");
    let mut nomes: Vec<_> = std::fs::read_dir("src/verificar/prova").unwrap().map(|i| i.unwrap().path()).filter(|c| c.extension().is_some_and(|e| e == "pdf")).collect();
    nomes.sort();
    let agora: std::collections::BTreeMap<String, Vec<Assinatura>> =
        nomes.iter().map(|c| c.file_stem().unwrap().to_string_lossy().into_owned()).map(|n| (n.clone(), ver(&n))).collect();
    if std::env::var_os("ESCREVER_CONTRATO").is_some() {
        std::fs::write(caminho, serde_json::to_string_pretty(&agora).unwrap() + "\n").unwrap();
    }
    let escrito: std::collections::BTreeMap<String, Vec<Assinatura>> = serde_json::from_str(&std::fs::read_to_string(caminho).unwrap()).unwrap();
    assert!(agora == escrito, "o contrato mudou só de um lado?");
}

fn dono(doc: &Documento, campo: ObjectId) -> ObjectId {
    doc.dicionario(doc.objeto(campo).unwrap()).unwrap().get(b"V").unwrap().as_reference().unwrap()
}

/// Um byte trocado em qualquer lugar nunca deixa tudo certo.
#[test]
fn nenhum_byte_se_troca_sem_aviso() {
    let certo = std::fs::read("src/verificar/prova/govbr.pdf").unwrap();
    let de = inventadas();
    let antes = verificar(&certo, "", &Documento::abrir(&certo, "", false).unwrap(), &de);
    let mut iguais = Vec::new();
    for i in (0..certo.len()).step_by(97) {
        let mut b = certo.clone();
        b[i] ^= 0x01;
        let Ok(doc) = Documento::abrir(&b, "", false) else { continue };
        let agora = verificar(&b, "", &doc, &de);
        if agora == antes {
            iguais.push(i);
        }
    }
    // Dentro do buraco da assinatura há enchimento, que não quer dizer nada.
    let doc = Documento::abrir(&certo, "", false).unwrap();
    let (id, v) = assinaturas(&doc).next().unwrap();
    let Coberto { antes: ate, depois, fim, .. } = Coberto::achar(&certo, &doc, dono(&doc, id), v).unwrap();
    let (a, b) = (ate.len(), fim - depois.len());
    assert!(iguais.iter().all(|i| (a..b).contains(i)), "fora do buraco: {iguais:?} {a} {b}");
}

#[test]
fn um_envelope_quebrado_nao_derruba() {
    let certo = std::fs::read("src/verificar/prova/govbr.pdf").unwrap();
    let doc = Documento::abrir(&certo, "", false).unwrap();
    let (id, v) = assinaturas(&doc).next().unwrap();
    let e = Coberto::achar(&certo, &doc, dono(&doc, id), v).unwrap().envelope;
    for i in 0..e.len().min(4000) {
        let _ = Envelope::ler(&e[..i]);
        let mut x = e.clone();
        x[i] = x[i].wrapping_add(0x55);
        let _ = Envelope::ler(&x);
        x[i] = 0x80;
        let _ = Envelope::ler(&x);
    }
}

/// Peças dentro de peças, aos milhares, gastariam a memória da conta.
#[test]
fn um_envelope_fundo_demais_nao_derruba() {
    // De trás para a frente: cada volta põe outra peça em volta.
    let mut fundo = Vec::new();
    for _ in 0..100_000 {
        let n = (fundo.len() as u32).to_le_bytes();
        fundo.extend([&n[..], &[0x84, 0x30]].concat());
    }
    fundo.reverse();
    let em_volta = |tipo: u8, dentro: &[u8]| [&[tipo, 0x80], dentro, &[0, 0]].concat();
    let assinado = [0x06, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 7, 2];
    let dados = [&[2, 1, 1][..], &em_volta(0xa0, &fundo), &em_volta(0x31, &em_volta(0x30, &[2, 1, 1]))].concat();
    let envelope = em_volta(0x30, &[&assinado[..], &em_volta(0xa0, &em_volta(0x30, &dados))].concat());
    assert!(Envelope::ler(&envelope).is_none());
}

/// Todo PDF de uma pasta, assinado com uma e com duas assinaturas, sem nada mudado. Os PDFs se fazem na hora:
/// scripts/pdfs-assinados.py diz como.
#[test]
#[ignore]
fn alarme_falso() {
    let pasta = std::path::PathBuf::from(std::env::var("ASSINADOS").expect("a pasta dos PDFs assinados"));
    let certificados = |n: &str| -> &'static [u8] { Box::leak(std::fs::read(pasta.join(format!("certificados/{n}.der"))).unwrap().into_boxed_slice()) };
    let de = Autoridades::novas(
        Cadeia::nova(certificados("govbr-raizes"), certificados("govbr-meio")),
        Cadeia::nova(certificados("icp-raizes"), certificados("icp-meio")),
        certificados("icp-outras"),
    );
    let (mut vistos, mut falsos) = (0, Vec::new());
    for f in std::fs::read_dir(pasta.join("todos")).unwrap().map(|f| f.unwrap().path()) {
        let bytes = std::fs::read(&f).unwrap();
        let senha = if f.to_string_lossy().contains("senha") { "vaso" } else { "" };
        let Ok(doc) = Documento::abrir(&bytes, senha, false) else { continue };
        let comeco = std::time::Instant::now();
        let novas: Vec<_> = verificar(&bytes, senha, &doc, &de).into_iter().filter(|a| !matches!(a.porque, Some(NaoConfere | Tipo))).collect();
        let quantas = if f.to_string_lossy().ends_with(".2.pdf") { 2 } else { 1 };
        println!("{:?} {} KB em {:?}", f.file_name().unwrap(), bytes.len() / 1024, comeco.elapsed());
        vistos += 1;
        if novas.len() != quantas || novas.iter().any(|a| a.mudou != Some(false)) {
            falsos.push(format!("{f:?}: {novas:?}"));
        }
    }
    assert!(vistos > 0 && falsos.is_empty(), "{} de {vistos}:\n{}", falsos.len(), falsos.join("\n"));
    println!("{vistos} PDFs, nenhum alarme falso");
}
