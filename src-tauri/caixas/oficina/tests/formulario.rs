//! Preencher um formulário: cada campo volta como a pessoa o deixou, aparece em qualquer leitor, e nenhum byte do que já
//! existia muda.

use leitor_oficina::pedidos::{anotar, atender, copiar, ler, FormularioLido, Jeito, Pedido};
use leitor_oficina::{Anotacao, Campo, Levar, Motivo, Mudanca, TipoDeCampo};
use lopdf::{Document, LoadOptions, Object};
use serde_json::json;
use std::path::{Path, PathBuf};

fn raiz() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn prova(nome: &str) -> Vec<u8> {
    std::fs::read(raiz().join("testes/pdfs").join(nome)).unwrap()
}

fn da_oficina(nome: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/pdfs").join(nome)).unwrap()
}

fn formulario(pdf: &[u8], senha: &str) -> FormularioLido {
    ler(pdf, senha).unwrap().formulario
}

fn por(campo: &str, valor: &[&str]) -> Mudanca {
    Mudanca::Preencher { campo: campo.into(), valor: valor.iter().map(|v| v.to_string()).collect() }
}

fn nota(id: &str) -> Mudanca {
    let a: Anotacao = serde_json::from_value(json!({
        "tipo": "nota", "id": id, "autor": "", "criadaEm": "2026-12-24T12:00:00Z", "mudadaEm": "2026-12-24T12:00:00Z", "deFora": false,
        "pagina": 1, "texto": "conferir o endereço"
    }))
    .unwrap();
    Mudanca::Por { anotacao: a }
}

/// Faz as mudanças e devolve o arquivo novo, conferindo o começo dele.
#[track_caller]
fn com(antes: &[u8], senha: &str, mudancas: &[Mudanca]) -> Vec<u8> {
    let depois = [antes, &anotar(antes, senha, mudancas).unwrap()[..]].concat();
    assert!(depois.starts_with(antes));
    depois
}

#[track_caller]
fn campo<'c>(campos: &'c [Campo], id: &str) -> &'c Campo {
    campos.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("falta o campo {id}"))
}

/// O que cada campo da ficha tem depois de a pessoa preencher tudo.
const TUDO: [(&str, &[&str]); 18] = [
    ("nome", &["Joana Prates da Conceição"]),
    ("nascimento", &["14/03/1988"]),
    ("telefone", &["(47) 90000-0000"]),
    ("endereco", &["Rua das Camélias, 120, fundos, ao lado da padaria do seu João, perto da praça e do ponto de ônibus"]),
    ("bairro", &["São João"]),
    ("cidade", &["Balneário Camboriú"]),
    ("turno", &["noite"]),
    ("usou.serrote", &[]),
    ("usou.lixadeira", &["Sim"]),
    ("obra", &["Uma estante com cinco prateleiras.\nE um banco pequeno, de três pés, para alcançar a pia."]),
    ("documento", &["12345678909"]),
    ("mensalidade", &["R$ 1.250,00"]),
    ("pagamento", &["c"]),
    ("como", &["Pelo rádio, de manhã"]),
    ("dias", &["Quarta", "Sábado"]),
    ("aceito", &["Sim"]),
    ("recado", &["Levo o café. Quem leva o pão?"]),
    ("apelido", &["Jô"]),
];

fn tudo() -> Vec<Mudanca> {
    TUDO.iter().map(|(id, v)| por(id, v)).collect()
}

fn abrir(pdf: &[u8], senha: &str) -> Document {
    Document::load_mem_with_options(pdf, LoadOptions { password: Some(senha.into()), ..LoadOptions::default() }).unwrap()
}

/// O que o desenho do campo escreve em cada lugar, para quem não redesenha nada: só a letra do próprio PDF, que é de um
/// byte por letra.
fn desenhos(pdf: &[u8], senha: &str, id: &str) -> Vec<String> {
    let doc = abrir(pdf, senha);
    let campos = formulario(pdf, senha).campos;
    campo(&campos, id)
        .lugares
        .iter()
        .map(|l| {
            let numero: u32 = l.no_pdf_js.trim_end_matches('R').parse().unwrap();
            let ap = doc.get_dictionary((numero, 0)).unwrap().get(b"AP").unwrap().as_dict().unwrap();
            let s = doc.get_object(ap.get(b"N").unwrap().as_reference().unwrap()).unwrap().as_stream().unwrap();
            String::from_utf8(s.content.clone()).unwrap()
        })
        .collect()
}

fn escrito(texto: &str) -> String {
    texto.chars().map(|c| format!("{:02X}", c as u32)).collect()
}

#[test]
fn o_contrato_e_o_que_a_ficha_tem() {
    let exemplo: FormularioLido = serde_json::from_slice(&std::fs::read(raiz().join("testes/contratos/formulario.json")).unwrap()).expect("o contrato mudou só de um lado?");
    let lido = formulario(&prova("ficha.pdf"), "");
    assert_eq!(lido, exemplo, "se a mudança é de propósito, o novo é:\n{}", serde_json::to_string(&lido).unwrap());
}

#[test]
fn cada_tipo_de_campo_vai_e_volta() {
    for (nome, senha) in [("ficha.pdf", ""), ("ficha-com-senha.pdf", "vaso")] {
        let antes = prova(nome);
        let depois = com(&antes, senha, &tudo());
        std::fs::write(Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("cheia-{nome}")), &depois).unwrap();
        let (vazia, cheia) = (formulario(&antes, senha), formulario(&depois, senha));
        for c in &cheia.campos {
            let mut esperado = campo(&vazia.campos, &c.id).clone();
            if let Some((_, valor)) = TUDO.iter().find(|(id, _)| *id == c.id) {
                esperado.valor = valor.iter().map(|v| v.to_string()).collect();
            }
            assert_eq!(*c, esperado, "{nome}");
        }
        assert_eq!(cheia.campos.len(), vazia.campos.len());

        // Pedir o mesmo outra vez não grava nada, e a volta ao que era deixa tudo como estava.
        assert!(anotar(&depois, senha, &tudo()).unwrap().is_empty());
        let volta: Vec<Mudanca> = vazia.campos.iter().filter(|c| !c.so_leitura && !c.senha && c.tipo != TipoDeCampo::Assinatura).map(|c| Mudanca::Preencher { campo: c.id.clone(), valor: c.valor.clone() }).collect();
        let vazia_de_novo = com(&depois, senha, &volta);
        assert_eq!(formulario(&vazia_de_novo, senha), vazia);
        assert!(!desenhos(&vazia_de_novo, senha, "nome")[0].contains("Tj"));
    }
}

#[test]
fn o_desenho_tem_os_acentos_em_todos_os_lugares_do_campo() {
    let depois = com(&prova("ficha.pdf"), "", &tudo());
    let nome = desenhos(&depois, "", "nome");
    assert_eq!(nome.len(), 2);
    for d in nome {
        assert!(d.contains(&escrito("Joana Prates da Conceição")) && d.contains("/Letra 11 Tf"), "{d}");
    }
    // A letra deste campo não tem acentos: vai a Archivo, uma vez só, e o texto comprido encolhe até caber.
    let bairro = &desenhos(&depois, "", "bairro")[0];
    assert!(bairro.contains("/Archivo 11 Tf") && !bairro.contains(&escrito("São João")));
    let endereco = &desenhos(&depois, "", "endereco")[0];
    assert!(endereco.contains(&escrito("ônibus")) && !endereco.contains(" 11 Tf"));
    let quantas = abrir(&depois, "").objects.values().filter(|o| matches!(o, Object::Dictionary(d) if d.has(b"DescendantFonts"))).count();
    assert_eq!(quantas, 1);
}

/// A página como a impressora a recebe, em cinza.
fn no_papel(pdf: &[u8], pagina: u32) -> (usize, Vec<u8>) {
    let caminho = std::env::temp_dir().join(format!("formulario-{}-{:?}.pdf", std::process::id(), std::thread::current().id()));
    std::fs::write(&caminho, pdf).unwrap();
    let (largura, altura) = (595, 842);
    let jeito = Jeito { grifos: true, cor: true };
    let (_, imagem) = atender(Pedido::Previa { caminho: caminho.clone(), senha: String::new(), numero: pagina, largura, altura, jeito }, Vec::new()).unwrap();
    std::fs::remove_file(caminho).unwrap();
    (largura as usize, imagem.chunks_exact(4).map(|p| ((p[0] as u32 + p[1] as u32 + p[2] as u32) / 3) as u8).collect())
}

#[test]
fn imprimir_mostra_o_que_foi_preenchido_e_o_resto_da_folha_nao_muda() {
    let antes = prova("ficha.pdf");
    let depois = com(&antes, "", &tudo());
    let campos = formulario(&antes, "").campos;
    for pagina in [1, 2] {
        let ((largura, a), (_, b)) = (no_papel(&antes, pagina), no_papel(&depois, pagina));
        let mut mudou = std::collections::BTreeSet::new();
        for (i, _) in a.iter().zip(&b).enumerate().filter(|(_, (a, b))| a.abs_diff(**b) > 60) {
            let (x, y) = ((i % largura) as f64 + 0.5, 842.0 - (i / largura) as f64 - 0.5);
            let dentro = |c: &&Campo| c.lugares.iter().any(|l| l.pagina == pagina && l.quadro.x1 - 1.0 <= x && x <= l.quadro.x2 + 1.0 && l.quadro.y1 - 1.0 <= y && y <= l.quadro.y2 + 1.0);
            let dono = campos.iter().find(dentro).unwrap_or_else(|| panic!("página {pagina}: mudou fora dos campos, em {x} {y}"));
            mudou.insert(dono.id.clone());
        }
        let esperados: Vec<&str> = campos.iter().filter(|c| c.lugares.iter().any(|l| l.pagina == pagina)).map(|c| c.id.as_str()).filter(|id| TUDO.iter().any(|(t, _)| t == id)).collect();
        for id in esperados {
            assert!(mudou.contains(id), "o campo {id} não aparece no papel");
        }
    }
}

#[test]
fn a_tecla_tab_segue_a_ordem_do_pdf() {
    let campos = formulario(&prova("ficha.pdf"), "").campos;
    let mut lugares: Vec<(u32, String)> = campos.iter().flat_map(|c| c.lugares.iter().map(|l| (l.ordem, l.estado.as_ref().filter(|_| c.lugares.len() > 1).cloned().unwrap_or_else(|| c.id.clone())))).collect();
    lugares.sort();
    let ordem: Vec<String> = lugares.into_iter().map(|(_, id)| id).collect();
    // Na primeira folha a lista do arquivo está de trás para a frente, e ela pede para ir por linhas.
    assert_eq!(ordem[..14], ["nome", "nascimento", "telefone", "endereco", "bairro", "cidade", "manha", "tarde", "noite", "usou.serrote", "usou.furadeira", "usou.lixadeira", "obra", "assinatura"]);
    assert_eq!(ordem[14..18], ["nome", "documento", "mensalidade", "numero"]);
}

#[test]
fn cada_pdf_deixa_o_que_deixa() {
    use Motivo::{Assinado, Protegido};
    for (nome, anotar_, preencher) in [
        ("so-preenche.pdf", Some(Protegido), None),
        ("nem-preenche.pdf", Some(Protegido), Some(Protegido)),
        ("nem-preenche-antigo.pdf", Some(Protegido), Some(Protegido)),
        ("assinado-com-campos.pdf", Some(Assinado), Some(Assinado)),
        ("certificado-que-preenche.pdf", Some(Assinado), None),
        ("certificado-com-campo-trancado.pdf", Some(Assinado), None),
        ("direitos-do-adobe.pdf", Some(Assinado), Some(Assinado)),
        ("campos-incomuns.pdf", None, None),
    ] {
        let pdf = da_oficina(nome);
        let lido = ler(&pdf, "").unwrap();
        assert_eq!((&lido.recusa, &lido.formulario.recusa), (&anotar_, &preencher), "{nome}");
        // O último campo que se pode preencher: num deles, o primeiro está trancado.
        let livre = lido.formulario.campos.iter().rfind(|c| c.tipo == TipoDeCampo::Texto && !c.so_leitura).unwrap();
        let faz = anotar(&pdf, "", &[por(&livre.id, &["Ação"])]);
        assert_eq!(faz.as_ref().err().map(|f| f.motivo), preencher, "{nome}");
        assert_eq!(anotar(&pdf, "", &[nota("n1")]).err().map(|f| f.motivo), anotar_, "{nome}");
        if let Ok(fim) = faz {
            assert_eq!(campo(&formulario(&[&pdf[..], &fim].concat(), "").campos, &livre.id).valor, ["Ação"], "{nome}");
        }
    }
}

#[test]
fn o_campo_que_a_assinatura_trancou_nao_se_preenche() {
    let pdf = da_oficina("certificado-com-campo-trancado.pdf");
    let campos = formulario(&pdf, "").campos;
    assert!(campo(&campos, "nome").so_leitura && !campo(&campos, "cidade").so_leitura);
    assert_eq!(anotar(&pdf, "", &[por("nome", &["Ana"])]).unwrap_err().motivo, Motivo::PedidoErrado);
    // A assinatura já feita fica na imagem da página.
    assert!(campos.iter().all(|c| c.tipo != TipoDeCampo::Assinatura));
}

#[test]
fn as_contas_do_pdf_e_o_que_e_so_da_adobe() {
    let flags = |f: FormularioLido| (f.contas, f.mascaras, f.so_no_adobe);
    assert_eq!(flags(formulario(&prova("ficha.pdf"), "")), (false, false, false));
    assert_eq!(flags(formulario(&prova("ficha-com-contas.pdf"), "")), (true, true, false));
    assert_eq!(flags(formulario(&da_oficina("so-xfa.pdf"), "")), (false, false, true));

    // O PDF que é das duas coisas: se a parte da Adobe continuasse com o valor antigo, lá o campo apareceria vazio.
    let pdf = da_oficina("xfa-e-campos.pdf");
    assert_eq!(flags(formulario(&pdf, "")), (true, false, false));
    let tem_xfa = |pdf: &[u8]| {
        let doc = abrir(pdf, "");
        let f = doc.catalog().unwrap().get(b"AcroForm").unwrap().as_dict().unwrap().has(b"XFA");
        f
    };
    let depois = com(&pdf, "", &[por("nome", &["Zé"])]);
    assert!(tem_xfa(&pdf) && !tem_xfa(&depois));
    assert_eq!(flags(formulario(&depois, "")), (false, false, false));
    // Só anotar não mexe nisso.
    assert!(tem_xfa(&com(&pdf, "", &[nota("n1")])));
}

#[test]
fn os_campos_montados_de_um_jeito_incomum() {
    let pdf = da_oficina("campos-incomuns.pdf");
    let campos = formulario(&pdf, "").campos;
    let ids: Vec<&str> = campos.iter().map(|c| c.id.as_str()).collect();
    // O "longo" guarda o valor como um arquivo: fica como está na página.
    let sem_nome = ids.iter().find(|id| id.starts_with('#')).unwrap();
    for id in ["nome", "casa.rua", "casa.numero", "apelido", "cor", "fruta", "legume", "fora da árvore", "dúvida"] {
        assert!(ids.contains(&id), "{id}: {ids:?}");
    }
    assert_eq!(ids.len(), 10);
    assert_eq!(campo(&campos, "nome").lugares.iter().map(|l| l.pagina).collect::<Vec<_>>(), [1, 2]);
    assert_eq!(campo(&campos, "casa.numero").limite, Some(5));
    assert_eq!(campo(&campos, "apelido").valor, ["Jô"]);
    assert_eq!(campo(&campos, "fruta").valor, ["Umbu"]);
    // Guardava o que se mostra, e não o valor.
    assert_eq!(campo(&campos, "legume").valor, ["1"]);
    let cor = campo(&campos, "cor");
    assert_eq!(cor.lugares.iter().map(|l| (l.estado.as_deref().unwrap(), l.nome.as_deref().unwrap())).collect::<Vec<_>>(), [("Opcao1", "Verde-água"), ("Opcao2", "Lilás")]);
    assert_eq!(campo(&campos, "dúvida").lugares[0].estado.as_deref(), Some("Não-ei"));

    let pedidos = [
        por("nome", &["Íris"]), por("casa.rua", &["Rua do Açude"]), por("casa.numero", &["12"]), por("apelido", &["Zô"]), por("cor", &["Opcao2"]), por("fruta", &["2"]),
        por("legume", &[]), por("fora da árvore", &["ainda assim"]), por(sem_nome, &["sem nome"]), por("dúvida", &["Não-ei"]),
    ];
    let depois = formulario(&com(&pdf, "", &pedidos), "").campos;
    for p in &pedidos {
        let Mudanca::Preencher { campo: id, valor } = p else { unreachable!() };
        assert_eq!(campo(&depois, id).valor, *valor, "{id}");
    }
    // Voltar ao que não está na lista também se consegue: é o que o PDF tinha.
    assert_eq!(campo(&formulario(&com(&com(&pdf, "", &pedidos), "", &[por("fruta", &["Umbu"])]), "").campos, "fruta").valor, ["Umbu"]);
}

#[test]
fn campos_e_anotacoes_na_mesma_gravacao() {
    let pdf = prova("ficha.pdf");
    let uma = com(&pdf, "", &[nota("a"), por("nome", &["Ana"]), nota("b"), por("aceito", &["Sim"]), por("nome", &["Ana Lúcia"])]);
    // Apagar uma anotação muda a posição dos campos que vêm depois dela na lista da página.
    let duas = com(&uma, "", &[Mudanca::Apagar { id: "a".into() }, por("telefone", &["1234"]), por("aceito", &[])]);
    let lido = ler(&duas, "").unwrap();
    assert_eq!(lido.anotacoes.len(), 1);
    assert_eq!(campo(&lido.formulario.campos, "nome").valor, ["Ana Lúcia"]);
    assert_eq!(campo(&lido.formulario.campos, "telefone").valor, ["1234"]);
    assert!(campo(&lido.formulario.campos, "aceito").valor.is_empty());
}

#[test]
fn o_que_nao_se_preenche() {
    let pdf = prova("ficha.pdf");
    for m in [por("não existe", &["a"]), por("numero", &["9"]), por("assinatura", &["Ana"]), por("turno", &["madrugada"]), por("nome", &["Ana", "Bia"]), por("senha", &["segredo"])] {
        assert_eq!(anotar(&pdf, "", std::slice::from_ref(&m)).unwrap_err().motivo, Motivo::PedidoErrado, "{m:?}");
    }
    // Os botões do formulário não são campos, e o que está escondido continua escondido.
    let campos = formulario(&pdf, "").campos;
    assert!(["enviar", "limpar", "controle"].iter().all(|id| campos.iter().all(|c| c.id != *id)));
}

#[test]
fn a_letra_que_falta_ate_na_archivo_fica_no_valor() {
    let depois = com(&prova("ficha.pdf"), "", &[por("nome", &["Νίκος 🌱"])]);
    assert_eq!(campo(&formulario(&depois, "").campos, "nome").valor, ["Νίκος 🌱"]);
    // Pede a quem abrir que desenhe com as letras dele.
    let doc = abrir(&depois, "");
    let f = doc.get_dictionary(doc.catalog().unwrap().get(b"AcroForm").unwrap().as_reference().unwrap()).unwrap();
    assert_eq!(f.get(b"NeedAppearances").unwrap(), &Object::Boolean(true));
}

#[test]
fn a_copia_leva_o_que_ainda_nao_foi_gravado() {
    let ficha = prova("ficha.pdf");
    let faltam = [nota("a"), por("nome", &["João"]), por("turno", &["tarde"])];
    for (levar, notas) in [(Levar::Todas, 1), (Levar::Nenhuma, 0), (Levar::Estas(vec!["outra".into()]), 0)] {
        let copia = copiar(&ficha, "", &levar, &faltam).unwrap();
        assert!(copia.ficaram.is_empty());
        let lido = ler(&copia.pdf, "").unwrap();
        assert_eq!(lido.anotacoes.len(), notas, "{levar:?}");
        assert_eq!(campo(&lido.formulario.campos, "nome").valor, ["João"]);
        assert_eq!(campo(&lido.formulario.campos, "turno").valor, ["tarde"]);
        assert_eq!(lido.formulario.campos.len(), formulario(&ficha, "").campos.len());
    }
    // Um campo que este PDF não tem fica de fora, e os outros vão.
    let copia = copiar(&ficha, "", &Levar::Todas, &[por("nome", &["João"]), por("sumiu", &["x"])]).unwrap();
    assert_eq!(copia.ficaram, ["sumiu"]);
    assert_eq!(campo(&formulario(&copia.pdf, "").campos, "nome").valor, ["João"]);
}

#[test]
fn a_copia_do_que_nao_deixava_preencher_aceita() {
    for nome in ["so-preenche.pdf", "nem-preenche.pdf", "assinado-com-campos.pdf", "certificado-que-preenche.pdf", "certificado-com-campo-trancado.pdf", "direitos-do-adobe.pdf"] {
        let pdf = da_oficina(nome);
        let livre = formulario(&pdf, "").campos.iter().rfind(|c| !c.so_leitura).unwrap().id.clone();
        let copia = copiar(&pdf, "", &Levar::Todas, &[por(&livre, &["Ação"])]).unwrap();
        let lido = ler(&copia.pdf, "").unwrap();
        assert_eq!(campo(&lido.formulario.campos, &livre).valor, ["Ação"], "{nome}");
        assert_eq!(lido.formulario.recusa, None, "{nome}");
        // Se dava para preencher no próprio arquivo, a cópia não solta mais nada: anotar continua proibido.
        let so_acrescentou = ["so-preenche.pdf", "certificado-que-preenche.pdf", "certificado-com-campo-trancado.pdf"].contains(&nome);
        assert_eq!(lido.recusa.is_some(), so_acrescentou, "{nome}");
        assert_eq!(copia.pdf.starts_with(&pdf), so_acrescentou, "{nome}");
    }
}
