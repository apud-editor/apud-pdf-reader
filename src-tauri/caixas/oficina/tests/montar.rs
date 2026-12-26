//! Montar um PDF novo com páginas de outros: nada do que o original tinha se perde calado, e o que saiu saiu mesmo.

use leitor_oficina::pedidos::{anotar, atender, ler, remontar, Jeito, Pedido};
use leitor_oficina::{Anotacao, Aviso, Falha, Montagem, Motivo, Mudanca, Numero, Oficina, Origem, Pagina};
use lopdf::{decode_text_string, Dictionary, Document, Object, ObjectId};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

fn prova(nome: &str) -> PathBuf {
    let pasta = Path::new(env!("CARGO_MANIFEST_DIR"));
    let daqui = pasta.join("tests/pdfs").join(nome);
    if daqui.exists() { daqui } else { pasta.join("../../../testes/pdfs").join(nome) }
}

fn senha(nome: &str) -> &'static str {
    match nome {
        "so-o-dono-anota.pdf" => "dono",
        n if n == "senha.pdf" || n.starts_with("cifra-") => "vaso",
        _ => "",
    }
}

fn fonte(nome: &str, total: u32) -> Origem {
    Origem { caminho: prova(nome), senha: senha(nome).into(), total, titulo: None, anexos: true }
}

fn com_titulo(nome: &str, total: u32, titulo: &str) -> Origem {
    Origem { titulo: Some(titulo.into()), ..fonte(nome, total) }
}

fn pagina(fonte: usize, numero: u32) -> Pagina {
    Pagina { fonte, numero, giro: 0 }
}

/// Todas as páginas de todas as fontes, em ordem.
fn todas(fontes: Vec<Origem>) -> Montagem {
    let paginas = fontes.iter().enumerate().flat_map(|(i, f)| (1..=f.total).map(move |n| pagina(i, n))).collect();
    Montagem { fontes, paginas, numeros: vec![] }
}

fn algumas(nome: &str, total: u32, quais: &[u32]) -> Montagem {
    Montagem { fontes: vec![fonte(nome, total)], paginas: quais.iter().map(|n| pagina(0, *n)).collect(), numeros: vec![] }
}

/// A montagem em andamento é uma por processo, e os testes correm juntos.
static UM_DE_CADA_VEZ: Mutex<()> = Mutex::new(());

fn montar(m: &Montagem) -> Result<(Vec<Aviso>, Vec<u8>), Falha> {
    let _vez = UM_DE_CADA_VEZ.lock().unwrap_or_else(|e| e.into_inner());
    atender(Pedido::LargarMontagem, Vec::new())?;
    for passo in m.em_passos()? {
        atender(Pedido::Montar { passo }, Vec::new())?;
    }
    let (avisos, bytes) = atender(Pedido::AcabarMontagem { numeros: m.numeros.clone() }, Vec::new())?;
    Ok((serde_json::from_value(avisos).unwrap(), bytes))
}

/// O PDF novo aberto, para olhar por dentro.
struct Novo(Document, Vec<ObjectId>, PathBuf);

fn novo(nome: &str, m: &Montagem) -> Novo {
    let (_, bytes) = montar(m).unwrap_or_else(|e| panic!("{nome}: {e}"));
    let onde = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("montado-{nome}.pdf"));
    std::fs::write(&onde, &bytes).unwrap();
    abrir(onde)
}

fn abrir(onde: PathBuf) -> Novo {
    let doc = Document::load(&onde).unwrap();
    let paginas = doc.page_iter().collect();
    Novo(doc, paginas, onde)
}

impl Novo {
    fn seguir<'a>(&'a self, o: &'a Object) -> &'a Object {
        self.0.dereference(o).map_or(&Object::Null, |(_, o)| o)
    }
    fn campo<'a>(&'a self, d: &'a Dictionary, caminho: &str) -> &'a Object {
        let mut o = &Object::Null;
        let mut d = d;
        for (i, chave) in caminho.split('.').enumerate() {
            if i > 0 {
                let Ok(dentro) = o.as_dict() else { return &Object::Null };
                d = dentro;
            }
            o = d.get(chave.as_bytes()).map_or(&Object::Null, |o| self.seguir(o));
        }
        o
    }
    fn catalogo(&self) -> &Dictionary {
        self.0.catalog().unwrap()
    }
    fn raiz(&self, caminho: &str) -> &Object {
        self.campo(self.catalogo(), caminho)
    }
    fn lista<'a>(&'a self, o: &'a Object) -> Vec<&'a Object> {
        self.seguir(o).as_array().map(|v| v.iter().collect()).unwrap_or_default()
    }
    fn texto(&self, o: &Object) -> String {
        decode_text_string(self.seguir(o)).unwrap_or_default()
    }
    fn dic<'a>(&'a self, o: &'a Object) -> &'a Dictionary {
        self.seguir(o).as_dict().unwrap()
    }
    fn pagina(&self, n: usize) -> &Dictionary {
        self.0.get_dictionary(self.1[n - 1]).unwrap()
    }
    /// A página para onde um destino leva, a partir de 1.
    fn leva_a(&self, destino: &Object) -> Option<usize> {
        let id = self.lista(destino).first()?.as_reference().ok()?;
        self.1.iter().position(|p| *p == id).map(|i| i + 1)
    }
    fn anotacoes(&self, n: usize, tipo: &str) -> Vec<&Dictionary> {
        self.lista(self.campo(self.pagina(n), "Annots")).into_iter().map(|a| self.dic(a)).filter(|a| self.campo(a, "Subtype").as_name().ok() == Some(tipo.as_bytes())).collect()
    }
    /// Os links da página: o número da página, ou o endereço.
    fn links(&self, n: usize) -> Vec<String> {
        let vai = |a: &Dictionary| match self.campo(a, "A.URI") {
            Object::String(s, _) => String::from_utf8_lossy(s).into_owned(),
            _ => [self.campo(a, "Dest"), self.campo(a, "A.D")].iter().find_map(|d| self.leva_a(d)).map_or("nada".into(), |p| p.to_string()),
        };
        self.anotacoes(n, "Link").into_iter().map(vai).collect()
    }
    /// "Título>página", com os de dentro entre colchetes; "+" nos abertos.
    fn sumario(&self) -> String {
        self.itens(self.raiz("Outlines.First"))
    }
    fn itens(&self, primeiro: &Object) -> String {
        let (mut saida, mut agora) = (Vec::new(), primeiro);
        while let Ok(d) = agora.as_dict() {
            let destino = [self.campo(d, "Dest"), self.campo(d, "A.D")].iter().find_map(|o| self.leva_a(o));
            let mut s = self.texto(self.campo(d, "Title")) + &destino.map_or(String::new(), |p| format!(">{p}"));
            let dentro = self.itens(self.campo(d, "First"));
            if !dentro.is_empty() {
                s += &format!("{}[{dentro}]", if self.campo(d, "Count").as_i64().unwrap() > 0 { "+" } else { "" });
            }
            saida.push(s);
            agora = self.campo(d, "Next");
        }
        saida.join(", ")
    }
    fn rotulos(&self) -> Vec<String> {
        let nums = self.lista(self.raiz("PageLabels.Nums"));
        let trechos: BTreeMap<usize, &Dictionary> = nums.chunks(2).map(|p| (p[0].as_i64().unwrap() as usize, self.dic(p[1]))).collect();
        (0..self.1.len()).filter_map(|i| trechos.range(..=i).next_back().map(|(de, d)| {
            let numero = self.campo(d, "St").as_i64().unwrap_or(1) + (i - de) as i64;
            let jeito = String::from_utf8_lossy(self.campo(d, "S").as_name().unwrap()).into_owned();
            format!("{}{jeito}{numero}", self.texto(self.campo(d, "P")))
        })).collect()
    }
    /// Cada campo com o nome completo, as páginas em que aparece e o valor.
    fn campos(&self) -> Vec<String> {
        fn um(n: &Novo, d: &Dictionary, antes: &str, sai: &mut Vec<String>, id: ObjectId) -> Vec<usize> {
            let nome = if d.has(b"T") { format!("{antes}{}", n.texto(n.campo(d, "T"))) } else { antes.trim_end_matches('.').to_string() };
            let mut onde: Vec<usize> = (1..=n.1.len()).filter(|p| n.lista(n.campo(n.pagina(*p), "Annots")).iter().any(|a| a.as_reference().ok() == Some(id))).collect();
            let filhos = n.lista(n.campo(d, "Kids"));
            let com_nome = filhos.iter().any(|k| n.dic(k).has(b"T"));
            for k in filhos {
                assert_eq!(n.dic(k).get(b"Parent").unwrap().as_reference().unwrap(), id, "{nome}");
                let paginas = um(n, n.dic(k), &format!("{nome}."), sai, k.as_reference().unwrap());
                if !n.dic(k).has(b"T") {
                    onde.extend(paginas);
                }
            }
            if d.has(b"T") && !com_nome {
                sai.push(format!("{nome}={} {onde:?}", n.texto(n.campo(d, "V"))));
            }
            onde
        }
        let mut sai = Vec::new();
        for f in self.lista(self.raiz("AcroForm.Fields")) {
            assert!(!self.dic(f).has(b"Parent"));
            um(self, self.dic(f), "", &mut sai, f.as_reference().unwrap());
        }
        sai
    }
    /// A árvore da estrutura: o papel de cada ramo, e de cada pedaço a página. Confere a volta: da página, pelo número
    /// do pedaço, se chega ao mesmo ramo.
    fn estrutura(&self) -> String {
        let numeros = self.arvore(self.raiz("StructTreeRoot.ParentTree"), "Nums");
        let volta: HashMap<i64, &Object> = numeros.iter().map(|(n, o)| (n.as_i64().unwrap(), *o)).collect();
        let raiz = self.catalogo().get(b"StructTreeRoot").unwrap().as_reference().unwrap();
        let mut visitados = 0;
        let s = self.ramos(self.raiz("StructTreeRoot"), raiz, None, &volta, &mut visitados);
        // Nenhum ramo da volta fica de fora da árvore.
        let da_volta: HashSet<ObjectId> = volta.values().flat_map(|o| if let Ok(v) = self.seguir(o).as_array() { v.iter().collect() } else { vec![*o] }).filter_map(|o| o.as_reference().ok()).collect();
        assert!(da_volta.len() <= visitados);
        s
    }
    fn ramos(&self, d: &Object, id: ObjectId, pagina: Option<ObjectId>, volta: &HashMap<i64, &Object>, visitados: &mut usize) -> String {
        *visitados += 1;
        let d = d.as_dict().unwrap();
        let k = d.get(b"K").unwrap_or(&Object::Null);
        let filhos = if let Object::Array(v) = self.seguir(k) { v.iter().collect() } else { vec![k] };
        let da_lista = |pagina: ObjectId, mcid: i64| {
            let n = self.0.get_dictionary(pagina).unwrap().get(b"StructParents").unwrap().as_i64().unwrap();
            assert_eq!(self.lista(volta[&n])[mcid as usize].as_reference().unwrap(), id, "o pedaço {mcid} não volta para o ramo");
            self.1.iter().position(|p| *p == pagina).unwrap() + 1
        };
        let mut sai = Vec::new();
        for f in filhos {
            sai.push(match self.seguir(f) {
                Object::Null => continue,
                Object::Integer(n) => format!("{}", da_lista(pagina.unwrap(), *n)),
                Object::Dictionary(m) if m.has(b"MCID") => format!("{}", da_lista(m.get(b"Pg").unwrap().as_reference().unwrap(), self.campo(m, "MCID").as_i64().unwrap())),
                Object::Dictionary(m) if m.has(b"Obj") => {
                    let n = self.campo(self.dic(self.campo(m, "Obj")), "StructParent").as_i64().unwrap();
                    assert_eq!(volta[&n].as_reference().unwrap(), id);
                    "peça".into()
                }
                o @ Object::Dictionary(e) => {
                    assert_eq!(e.get(b"P").unwrap().as_reference().unwrap(), id);
                    let papel = String::from_utf8_lossy(self.campo(e, "S").as_name().unwrap()).into_owned();
                    let pg = e.get(b"Pg").ok().and_then(|p| p.as_reference().ok()).or(pagina);
                    let dentro = self.ramos(o, f.as_reference().unwrap(), pg, volta, visitados);
                    format!("{papel}({dentro})")
                }
                outro => panic!("{outro:?}"),
            });
        }
        sai.join(" ")
    }
    fn arvore<'a>(&'a self, o: &'a Object, chave: &str) -> Vec<(&'a Object, &'a Object)> {
        let Ok(d) = self.seguir(o).as_dict() else { return vec![] };
        let mut v: Vec<_> = self.lista(self.campo(d, chave)).chunks(2).map(|p| (p[0], p[1])).collect();
        for k in self.lista(self.campo(d, "Kids")) {
            v.extend(self.arvore(k, chave));
        }
        v
    }
    fn nomes(&self, qual: &str) -> Vec<String> {
        self.arvore(self.raiz(&format!("Names.{qual}")), "Names").iter().map(|(n, _)| self.texto(n)).collect()
    }
    /// Todos os bytes do arquivo, com tudo descomprimido.
    fn contem(&self, trecho: &str) -> bool {
        let achou = |b: &[u8]| b.windows(trecho.len()).any(|j| j == trecho.as_bytes());
        fn textos(o: &Object, f: &mut impl FnMut(&[u8])) {
            match o {
                Object::String(s, _) => f(decode_text_string(o).unwrap_or_else(|_| String::from_utf8_lossy(s).into_owned()).as_bytes()),
                Object::Name(n) => f(n),
                Object::Array(v) => v.iter().for_each(|o| textos(o, f)),
                Object::Dictionary(d) => d.iter().for_each(|(_, o)| textos(o, f)),
                Object::Stream(s) => {
                    s.dict.iter().for_each(|(_, o)| textos(o, f));
                    f(&s.get_plain_content().unwrap_or_else(|_| s.content.clone()));
                }
                _ => {}
            }
        }
        let mut sim = false;
        self.0.objects.values().for_each(|o| textos(o, &mut |b| sim |= achou(b)));
        sim
    }
}

/// A página desenhada, com largura e altura.
fn retrato(caminho: &Path, senha: &str, numero: u32, (l, a): (u32, u32)) -> Vec<u8> {
    let pedido = Pedido::Previa { caminho: caminho.into(), senha: senha.into(), numero, largura: l, altura: a, jeito: Jeito { grifos: true, cor: true } };
    atender(pedido, Vec::new()).unwrap().1
}

fn girada(imagem: &[u8], (l, a): (u32, u32), giro: u16) -> Vec<u8> {
    let mut sai = Vec::with_capacity(imagem.len());
    let (nl, na) = if giro.is_multiple_of(180) { (l, a) } else { (a, l) };
    for y in 0..na {
        for x in 0..nl {
            let (ox, oy) = match giro {
                90 => (y, a - 1 - x),
                180 => (l - 1 - x, a - 1 - y),
                270 => (l - 1 - y, x),
                _ => (x, y),
            };
            let i = ((oy * l + ox) * 4) as usize;
            sai.extend_from_slice(&imagem[i..i + 4]);
        }
    }
    sai
}

/// Quantos pontos diferem de um jeito que se vê.
fn diferentes(a: &[u8], b: &[u8]) -> usize {
    assert_eq!(a.len(), b.len());
    a.chunks(4).zip(b.chunks(4)).filter(|(a, b)| a.iter().zip(*b).any(|(x, y)| x.abs_diff(*y) > 60)).count()
}

/// Os que abrem e deixam mudar, com quantas páginas têm.
const QUE_ABREM: &[(&str, u32)] = &[
    ("horta.pdf", 6), ("colunas.pdf", 1), ("escaneado.pdf", 2), ("senha.pdf", 6), ("anotado-em-outro.pdf", 6), ("formulario.pdf", 1), ("cores.pdf", 5), ("giradas.pdf", 6),
    ("pagina-estragada.pdf", 6), ("conteudo-estragado.pdf", 6), ("sem-indice.pdf", 6), ("cortado.pdf", 6), ("assinado.pdf", 1), ("certificado-1.pdf", 1), ("certificado-2.pdf", 1),
    ("certificado-3.pdf", 1), ("trancado-ao-assinar.pdf", 1), ("cifra-40.pdf", 2), ("cifra-128.pdf", 2), ("cifra-aes-128.pdf", 2), ("cifra-aes-128-moderno.pdf", 2),
    ("cifra-aes-256-moderno.pdf", 2), ("cifra-sem-numero.pdf", 2), ("so-o-dono-anota.pdf", 2), ("como-o-word.pdf", 1), ("ficha-preenchida.pdf", 1), ("listas.pdf", 4), ("lixo-antes.pdf", 1),
    ("moderno.pdf", 3), ("para-a-web.pdf", 3), ("pagina-repetida.pdf", 2), ("so-imprime-borrado.pdf", 3), ("inteiro.pdf", 6), ("outro-inteiro.pdf", 6),
];

#[test]
fn as_paginas_saem_iguais_as_do_original() {
    let ao_contrario = |total: u32| (1..=total).rev().map(|n| Pagina { fonte: 0, numero: n, giro: [0, 90, 180, 270][n as usize % 4] }).collect::<Vec<_>>();
    for &(nome, total) in QUE_ABREM {
        // O que só abre depois de remontado se compara com o remontado, que é o que o leitor mostra.
        let original = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("original-{nome}"));
        let bytes = std::fs::read(prova(nome)).unwrap();
        std::fs::write(&original, if nome == "cortado.pdf" { remontar(&bytes, "").unwrap().pdf } else { bytes }).unwrap();
        let inteira = todas(vec![fonte(nome, total)]);
        let virada = Montagem { paginas: ao_contrario(total), ..inteira.clone() };
        for (jeito, m) in [("inteiro", inteira), ("ao-contrario", virada)] {
            let novo = novo(&format!("{jeito}-{nome}"), &m);
            assert_eq!(novo.1.len(), total as usize, "{nome}");
            for (i, p) in m.paginas.iter().enumerate() {
                let tamanho = (240, 300);
                let na_saida = if p.giro % 180 == 0 { tamanho } else { (300, 240) };
                let antes = retrato(&original, senha(nome), p.numero, tamanho);
                let depois = retrato(&novo.2, "", i as u32 + 1, na_saida);
                if antes.is_empty() {
                    assert!(depois.iter().all(|b| *b == 255), "{nome}: a página {} não se lia, e não está em branco", p.numero);
                    continue;
                }
                let antes = girada(&antes, tamanho, p.giro);
                // Virada, a letra pequena cai noutros pontos da tela. Em pé, é igual ponto por ponto.
                let folga = if p.giro == 0 { 0 } else { antes.len() / 4 / 12 };
                let quantos = diferentes(&antes, &depois);
                // O PDFium não vê a anotação que o Word esconde no índice moderno. No novo, ela está à vista.
                if nome == "como-o-word.pdf" {
                    assert!(quantos > 0);
                    continue;
                }
                assert!(quantos <= folga, "{nome}, página {} ({jeito}): {quantos} pontos diferentes", p.numero);
            }
        }
    }
}

#[test]
fn inteiro_nada_se_perde() {
    let n = novo("nada-se-perde", &todas(vec![fonte("inteiro.pdf", 6)]));
    assert_eq!(n.sumario(), "Capítulo um>1+[Parte A>2+[Detalhe>3]], Capítulo dois>4[Parte B>5], Na internet, Anexos[Fim>6]");
    assert_eq!(n.links(1), ["3", "4", "6", "2", "https://exemplo.com.br/horta"]);
    assert_eq!(n.rotulos(), ["r1", "r2", "D1", "D2", "D3", "A-D7"]);
    assert_eq!(n.campos(), ["nome=Jo Horta [1, 4]", "pessoa.idade=41 [2]", "pessoa.cidade=Lages [5]", "total=41 [1]", "limpar= [1]", "sem quadro=so no arquivo []"]);
    assert_eq!(n.lista(n.raiz("AcroForm.CO")).len(), 1);
    assert_eq!(n.estrutura(), "Document(Titulo(1) P(1 2) Link(peça) Titulo(2) Titulo(3) P(3) Table(TR(TH(3)) TR(TD(3) TD())) Titulo(4) P(4) Figure(4) Titulo(5) P(5) Titulo(6) P(6))");
    assert_eq!(n.raiz("StructTreeRoot.RoleMap.Titulo").as_name().unwrap(), b"H1");
    assert_eq!(n.arvore(n.raiz("StructTreeRoot.IDTree"), "Names").len(), 1);
    assert_eq!(n.nomes("Dests"), ["cap2", "fim", "velho"]);
    assert_eq!(n.nomes("EmbeddedFiles"), ["lista.txt"]);
    assert_eq!(n.nomes("JavaScript"), ["contas"]);
    assert_eq!((n.lista(n.raiz("OCProperties.OCGs")).len(), n.lista(n.raiz("OCProperties.D.OFF")).len()), (2, 1));
    assert_eq!(n.texto(n.raiz("Lang")), "pt-BR");
    assert!(n.contem("Terra, adubo e tres vasos de barro, duas vezes") && n.contem("Um quadrado cinza") && n.contem("dc:title"));
    let info = n.dic(n.0.trailer.get(b"Info").unwrap());
    assert_eq!(n.texto(n.campo(info, "Title")), "Caderno da horta");
    assert!(matches!(n.raiz("ViewerPreferences.DisplayDocTitle"), Object::Boolean(true)));
}

#[test]
fn a_pagina_apagada_nao_deixa_rastro() {
    // Sem a 4 e a 5: o que levava a elas some, e o resto fica.
    let n = novo("sem-a-quatro-e-a-cinco", &algumas("inteiro.pdf", 6, &[1, 2, 3, 6]));
    assert_eq!(n.sumario(), "Capítulo um>1+[Parte A>2+[Detalhe>3]], Na internet, Anexos[Fim>4]");
    assert_eq!(n.links(1), ["3", "4", "2", "https://exemplo.com.br/horta"]);
    assert_eq!(n.rotulos(), ["r1", "r2", "D1", "A-D7"]);
    assert_eq!(n.campos(), ["nome=Jo Horta [1]", "pessoa.idade=41 [2]", "total=41 [1]", "limpar= [1]"]);
    assert_eq!(n.estrutura(), "Document(Titulo(1) P(1 2) Link(peça) Titulo(2) Titulo(3) P(3) Table(TR(TH(3)) TR(TD(3) TD())) Titulo(4) P(4))");
    assert_eq!(n.nomes("Dests"), ["fim", "velho"]);
    for rastro in ["SEGREDO", "folha 4", "folha 5", "Lages", "Um quadrado cinza", "Parte B", "Capítulo dois", "cap2"] {
        assert!(!n.contem(rastro), "ainda se acha: {rastro}");
    }
    assert!(n.contem("folha 6"));

    // Só a 4: o capítulo fica, sem a parte que saiu, e o desenho de dentro do desenho leva a imagem dele.
    let n = novo("so-a-quatro", &algumas("inteiro.pdf", 6, &[4]));
    assert_eq!(n.sumario(), "Capítulo dois>1, Na internet");
    assert_eq!(n.campos(), ["nome=Jo Horta [1]"]);
    assert_eq!(n.dic(n.campo(n.pagina(1), "Resources.XObject")).len(), 2);
    assert_eq!(n.estrutura(), "Document(Titulo(1) P(1) Figure(1))");

    // O texto falado do parágrafo contava também o que estava na página 2.
    let n = novo("so-a-um", &algumas("inteiro.pdf", 6, &[1]));
    assert!(!n.contem("duas vezes"));
    assert_eq!(n.links(1), ["https://exemplo.com.br/horta"]);
    assert_eq!(n.estrutura(), "Document(Titulo(1) P(1))");
}

#[test]
fn as_paginas_mudam_de_lugar_e_o_resto_vai_atras() {
    let n = novo("outra-ordem", &algumas("inteiro.pdf", 6, &[4, 5, 6, 1, 2, 3]));
    assert_eq!(n.sumario(), "Capítulo dois>1[Parte B>2], Na internet, Anexos[Fim>3], Capítulo um>4+[Parte A>5+[Detalhe>6]]");
    assert_eq!(n.links(4), ["6", "1", "3", "5", "https://exemplo.com.br/horta"]);
    assert_eq!(n.rotulos(), ["D2", "D3", "A-D7", "r1", "r2", "D1"]);
    assert!(n.estrutura().starts_with("Document(Titulo(1) P(1) Figure(1) Titulo(2)"), "{}", n.estrutura());
}

#[test]
fn dois_pdfs_nao_se_confundem() {
    let n = novo("os-dois", &todas(vec![com_titulo("inteiro.pdf", 6, "Horta"), com_titulo("outro-inteiro.pdf", 6, "Pomar – ação")]));
    let dentro = |de: usize| format!("Capítulo um>{}+[Parte A>{}+[Detalhe>{}]], Capítulo dois>{}[Parte B>{}], Na internet, Anexos[Fim>{}]", de + 1, de + 2, de + 3, de + 4, de + 5, de + 6);
    assert_eq!(n.sumario(), format!("Horta>1[{}], Pomar – ação>7[{}]", dentro(0), dentro(6)));
    assert_eq!(n.links(1), ["3", "4", "6", "2", "https://exemplo.com.br/horta"]);
    assert_eq!(n.links(7), ["9", "10", "12", "8", "https://exemplo.com.br/horta"]);

    // Os campos do segundo ganham outro nome, e os botões dele chamam pelo nome novo.
    let nomes: Vec<String> = n.campos().iter().map(|c| c.split('=').next().unwrap().to_string()).collect();
    assert_eq!(nomes, ["nome", "pessoa.idade", "pessoa.cidade", "total", "limpar", "sem quadro", "nome_2", "pessoa_2.idade", "pessoa_2.cidade", "total_2", "limpar_2", "sem quadro_2"]);
    let limpa = |p: usize| -> Vec<String> {
        let botao = n.anotacoes(p, "Widget").into_iter().find(|w| w.has(b"A")).unwrap();
        n.lista(n.campo(botao, "A.Fields")).iter().map(|f| n.texto(f)).collect()
    };
    assert_eq!((limpa(1), limpa(7)), (vec!["nome".into(), "pessoa.idade".into()], vec!["nome_2".into(), "pessoa_2.idade".into()]));
    // A letra dos campos também: a "Helv" de um é a Helvetica, e a do outro, a Courier.
    let letra = |nome: &str| String::from_utf8_lossy(n.campo(n.dic(n.raiz("AcroForm.DR.Font")), nome).as_dict().unwrap().get(b"BaseFont").unwrap().as_name().unwrap()).into_owned();
    let da = |p: usize| n.texto(n.campo(n.dic(n.campo(n.anotacoes(p, "Widget")[0], "Parent")), "DA"));
    assert_eq!((da(1), letra("Helv")), ("/Helv 11 Tf 0 g".into(), "Helvetica".into()));
    assert_eq!((da(7), letra("Helv_2")), ("/Helv_2 11 Tf 0 g".into(), "Courier".into()));
    // A conta do segundo somaria os campos do primeiro.
    assert_eq!(n.lista(n.raiz("AcroForm.CO")).len(), 1);

    // "Titulo" é o título principal de um e o segundo título do outro.
    assert!(n.estrutura().starts_with("Document(Document(Titulo(1)") && n.estrutura().contains("P(6)) Document(Titulo_2(7) P(7 8)"), "{}", n.estrutura());
    assert_eq!((n.raiz("StructTreeRoot.RoleMap.Titulo").as_name().unwrap(), n.raiz("StructTreeRoot.RoleMap.Titulo_2").as_name().unwrap()), (&b"H1"[..], &b"H2"[..]));
    assert_eq!(n.arvore(n.raiz("StructTreeRoot.IDTree"), "Names").iter().map(|(c, _)| n.texto(c)).collect::<Vec<_>>(), ["planta", "planta_2"]);
    assert_eq!((n.lista(n.raiz("OCProperties.OCGs")).len(), n.lista(n.raiz("OCProperties.D.OFF")).len()), (4, 2));
    assert_eq!(n.nomes("EmbeddedFiles"), ["lista.txt", "lista.txt (2)"]);
    // Só o que tem outra língua a diz.
    assert_eq!(n.texto(n.raiz("Lang")), "pt-BR");
    assert!(n.contem("en-US"));
    // Quem manda agora são os dois: o título e os programas de um não valem para o outro.
    assert!(!n.contem("var x"));
    assert!(n.dic(n.0.trailer.get(b"Info").unwrap()).is_empty());
}

#[test]
fn o_mesmo_pdf_duas_vezes_quase_nao_cresce() {
    let tamanho = |m: &Montagem| montar(m).unwrap().1.len();
    let um = tamanho(&todas(vec![com_titulo("cores.pdf", 5, "Um")]));
    let dois = tamanho(&todas(vec![com_titulo("cores.pdf", 5, "Um"), com_titulo("cores.pdf", 5, "Outro")]));
    assert!(dois < um + um / 20, "{um} e {dois}");
}

#[test]
fn junta_todos_e_nao_passa_da_soma() {
    let todos: Vec<Origem> = QUE_ABREM.iter().map(|(nome, total)| com_titulo(nome, *total, nome)).collect();
    let soma: u64 = todos.iter().map(|f| std::fs::metadata(&f.caminho).unwrap().len()).sum();
    let m = todas(todos);
    let n = novo("todos", &m);
    assert_eq!(n.1.len(), m.paginas.len());
    let tamanho = std::fs::metadata(&n.2).unwrap().len();
    assert!(tamanho <= soma, "{tamanho} de {soma}");
    // Um item por PDF, e nenhum campo com nome repetido.
    assert_eq!(n.raiz("Outlines.Count").as_i64().unwrap(), QUE_ABREM.len() as i64);
    let nomes: Vec<String> = n.lista(n.raiz("AcroForm.Fields")).iter().map(|f| n.texto(n.campo(n.dic(f), "T"))).collect();
    assert_eq!(nomes.iter().collect::<BTreeSet<_>>().len(), nomes.len(), "{nomes:?}");
    n.estrutura();
}

#[test]
fn outro_pdf_entra_no_meio() {
    let mut paginas: Vec<Pagina> = (1..=6).map(|n| pagina(0, n)).collect();
    paginas.insert(3, pagina(1, 1));
    let n = novo("no-meio", &Montagem { fontes: vec![fonte("inteiro.pdf", 6), com_titulo("formulario.pdf", 1, "Ficha")], paginas, numeros: vec![] });
    assert_eq!(n.sumario(), "Capítulo um>1+[Parte A>2+[Detalhe>3]], Ficha>4, Capítulo dois>5[Parte B>6], Na internet, Anexos[Fim>7]");
    assert!(n.contem("Caderno da horta") && n.contem("var x"));
    assert!(n.campos().iter().any(|c| c.starts_with("nome_2=")) && n.campos().iter().any(|c| c.starts_with("aceito=")));
}

#[test]
fn avisa_da_senha_da_assinatura_e_da_pagina_perdida() {
    let avisos = |m: &Montagem| montar(m).unwrap().0;
    assert_eq!(avisos(&todas(vec![com_titulo("horta.pdf", 6, ""), com_titulo("senha.pdf", 6, "")])), [Aviso::SemSenha { fonte: 1 }]);
    assert_eq!(avisos(&todas(vec![fonte("assinado.pdf", 1)])), [Aviso::SemAssinatura { fonte: 0 }]);
    assert_eq!(avisos(&algumas("pagina-estragada.pdf", 6, &[6, 4])), [Aviso::PaginaEmBranco { fonte: 0, pagina: 2 }]);
    assert_eq!(avisos(&algumas("pagina-estragada.pdf", 6, &[1, 2])), []);
    // Da assinatura fica só o desenho: nem o campo, nem o certificado de quem assinou.
    let n = novo("ex-assinado", &todas(vec![fonte("assinado.pdf", 1)]));
    assert_eq!((n.campos(), n.anotacoes(1, "Widget").len()), (vec![], 0));
    assert!(!n.0.objects.values().any(|o| o.as_dict().is_ok_and(|d| d.has(b"ByteRange"))));
}

#[test]
fn recusa_o_que_nao_pode() {
    let motivo = |m: &Montagem| montar(m).unwrap_err().motivo;
    let com_senha = |s: &str| Montagem { fontes: vec![Origem { senha: s.into(), ..fonte("senha.pdf", 6) }], ..todas(vec![fonte("senha.pdf", 6)]) };
    assert_eq!(motivo(&todas(vec![fonte("nao-aceita-mudancas.pdf", 6)])), Motivo::Protegido);
    assert_eq!(motivo(&com_senha("")), Motivo::PedeSenha);
    assert_eq!(motivo(&com_senha("errada")), Motivo::SenhaErrada);
    assert_eq!(motivo(&todas(vec![fonte("estragado.pdf", 1)])), Motivo::Estragado);
    // A tela contou outro número de páginas: melhor parar do que perder uma.
    assert_eq!(motivo(&todas(vec![fonte("horta.pdf", 5)])), Motivo::Estrutura);
    for errada in [algumas("horta.pdf", 6, &[]), algumas("horta.pdf", 6, &[0]), algumas("horta.pdf", 6, &[7]), algumas("horta.pdf", 6, &[2, 2])] {
        assert_eq!(motivo(&errada), Motivo::PedidoErrado);
    }
}

#[test]
fn escreve_os_numeros_no_lugar() {
    let numero = |pagina: u32, x: f64, y: f64, giro: u16| Numero { pagina, texto: "Página 2".into(), x, y, tamanho: 20.0, giro };
    let mut m = todas(vec![fonte("inteiro.pdf", 6)]);
    // A 6 deixa o desenho encolhido pela metade, e a 2 é deitada: nela o texto corre de baixo para cima.
    m.numeros = vec![numero(6, 300.0, 200.0, 0), numero(2, 200.0, 40.0, 90)];
    let n = novo("numerado", &m);
    // Onde há tinta que não havia: esquerda, alto, direita e pé.
    let tinta = |p: u32, l: u32, a: u32| {
        let (antes, depois) = (retrato(&prova("inteiro.pdf"), "", p, (l, a)), retrato(&n.2, "", p, (l, a)));
        let pontos: Vec<(u32, u32)> = (0..l * a).filter(|i| depois[*i as usize * 4].abs_diff(antes[*i as usize * 4]) > 60).map(|i| (i % l, i / l)).collect();
        let (xs, ys): (Vec<u32>, Vec<u32>) = pontos.into_iter().unzip();
        [xs.iter().min(), ys.iter().min(), xs.iter().max(), ys.iter().max()].map(|v| *v.expect("nada escrito") as i64)
    };
    let perto = |a: [i64; 4], b: [i64; 4]| assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 3), "{a:?} e {b:?}");
    // "Página 2" em Helvetica 20 tem 78 pontos de largura; o acento sobe a 15 e o "g" desce 4.
    perto(tinta(6, 400, 380), [301, 165, 377, 184]);
    // Girada no sentido do relógio, (200, 40) está a 40 da esquerda e a 200 do alto.
    perto(tinta(2, 380, 400), [41, 185, 117, 204]);
    assert_eq!(n.sumario(), "Capítulo um>1+[Parte A>2+[Detalhe>3]], Capítulo dois>4[Parte B>5], Na internet, Anexos[Fim>6]");
    let fora = Montagem { numeros: vec![numero(7, 0.0, 0.0, 0)], ..todas(vec![fonte("horta.pdf", 6)]) };
    assert_eq!(montar(&fora).unwrap_err().motivo, Motivo::PedidoErrado);
}

/// Pelo caminho de verdade: noutro processo, com o andamento e o parar.
#[test]
fn da_para_parar_no_meio_e_montar_de_novo() {
    let oficina = Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into());
    let m = todas((0..20).map(|i| com_titulo(if i % 2 == 0 { "horta.pdf" } else { "senha.pdf" }, 6, "Horta")).collect());
    let parar = AtomicBool::new(false);
    let mut andou = Vec::new();
    let parou = oficina.montar(&m, &parar, |n| {
        andou.push(n);
        parar.store(n == 3, Ordering::Relaxed);
    });
    assert_eq!((parou.unwrap_err().motivo, andou), (Motivo::Cancelou, vec![1, 2, 3]));
    // O que ficou pela metade não se mistura com o seguinte.
    let (avisos, bytes) = oficina.montar(&m, &AtomicBool::new(false), |_| {}).unwrap();
    assert_eq!((avisos.len(), Document::load_mem(&bytes).unwrap().get_pages().len()), (10, 120));
    // Um que não abre no meio da lista: a pessoa sabe por quê, e nada sai.
    let mut com_um_ruim = m.clone();
    com_um_ruim.fontes[7].senha = "errada".into();
    assert_eq!(oficina.montar(&com_um_ruim, &AtomicBool::new(false), |_| {}).unwrap_err().motivo, Motivo::SenhaErrada);
}

/// Um arquivo com qualquer pedaço trocado, ou forjado para dar a volta em si mesmo, não derruba nem prende.
#[test]
fn aguenta_arquivo_com_defeito() {
    let pasta = Path::new(env!("CARGO_TARGET_TMPDIR"));
    let original = std::fs::read(prova("inteiro.pdf")).unwrap();
    let mut sorte = 7u32;
    let mut azar = || {
        sorte = sorte.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        (sorte >> 16) as usize
    };
    for vez in 0..150 {
        let mut b = original.clone();
        for _ in 0..1 + vez % 6 {
            // Troca um número por outro: as referências passam a apontar para qualquer lugar.
            let i = (azar() * 7 + azar()) % b.len();
            if let Some(j) = b[i..].iter().position(u8::is_ascii_digit) {
                b[i + j] = b'0' + (azar() % 10) as u8;
            }
        }
        let caminho = pasta.join(format!("defeito-{vez}.pdf"));
        std::fs::write(&caminho, &b).unwrap();
        let m = Montagem { fontes: vec![Origem { caminho: caminho.clone(), ..fonte("inteiro.pdf", 6) }], ..algumas("inteiro.pdf", 6, &[6, 1, 3, 2]) };
        if let Err(f) = montar(&m) {
            assert!(!f.detalhe.contains("parou no meio"), "{vez}: {f}");
        }
        std::fs::remove_file(caminho).unwrap();
    }
}

/// O que a pessoa grifou, comentou e escreveu na página continua dela no PDF novo: o programa o lê igual. E a letra do
/// que se escreveu, que vai dentro de cada PDF, não vai em dobro.
#[test]
fn as_nossas_anotacoes_continuam_nossas() {
    let exemplo = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/contratos/anotacoes.json")).unwrap();
    let mut exemplo: serde_json::Value = serde_json::from_slice(&exemplo).unwrap();
    for a in exemplo.as_array_mut().unwrap() {
        if let Some(p) = a["pagina"].as_u64() {
            a["pagina"] = p.min(6).into();
        }
    }
    let anotado = |nome: &str| {
        let lista: Vec<Anotacao> = serde_json::from_value(exemplo.clone()).unwrap();
        let mut pdf = std::fs::read(prova("horta.pdf")).unwrap();
        pdf.extend(anotar(&pdf, "", &lista.into_iter().map(|anotacao| Mudanca::Por { anotacao }).collect::<Vec<_>>()).unwrap());
        let caminho = Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome);
        std::fs::write(&caminho, &pdf).unwrap();
        (caminho, pdf)
    };
    let (um, bytes) = anotado("anotado-1.pdf");
    let (dois, _) = anotado("anotado-2.pdf");
    let fontes = [um, dois].map(|caminho| Origem { caminho, senha: String::new(), total: 6, titulo: Some("Horta".into()), anexos: true });
    let (_, novo) = montar(&todas(fontes.to_vec())).unwrap();

    // Sem o código, que não pode se repetir, e com a página contada desde o começo de cada um.
    let lidas = |pdf: &[u8]| -> Vec<serde_json::Value> { serde_json::to_value(ler(pdf, "").unwrap()).unwrap()["anotacoes"].as_array().unwrap().clone() };
    let sem_codigo = |lista: &[serde_json::Value], antes: u64| -> BTreeSet<String> {
        // A resposta continua no trecho dela, que no segundo tem outro código.
        let trecho_de = |id: &serde_json::Value| lista.iter().find(|a| a["id"] == *id).unwrap()["trecho"].clone();
        let limpa = |mut a: serde_json::Value| {
            if a.get("respondeA").is_some() {
                a["respondeA"] = trecho_de(&a["respondeA"]);
            }
            a["id"] = "".into();
            if let Some(p) = a["pagina"].as_u64() {
                a["pagina"] = (p - antes).into();
            }
            a.to_string()
        };
        lista.iter().cloned().map(limpa).collect()
    };
    let (era, ficou) = (lidas(&bytes), lidas(&novo));
    assert_eq!(ficou.len(), era.len() * 2);
    let codigos: HashSet<_> = ficou.iter().map(|a| a["id"].to_string()).collect();
    assert_eq!(codigos.len(), ficou.len());
    let (dos_dois, ficou): (Vec<_>, Vec<_>) = ficou.into_iter().partition(|a| a["pagina"].is_null());
    let (do_todo, era): (Vec<_>, Vec<_>) = era.into_iter().partition(|a| a["pagina"].is_null());
    assert_eq!((dos_dois.len(), do_todo.len()), (2, 1));
    let (primeiro, segundo): (Vec<_>, Vec<_>) = ficou.into_iter().partition(|a| a["pagina"].as_u64().unwrap() <= 6);
    assert_eq!(sem_codigo(&primeiro, 0), sem_codigo(&era, 0));
    assert_eq!(sem_codigo(&segundo, 6), sem_codigo(&era, 0));

    // A nota do PDF todo mora na primeira página, mas não é dela: sem a página, a nota continua. Num PDF separado, não.
    let sem_a_primeira = |anexos| {
        let fonte = Origem { titulo: None, anexos, ..fontes[0].clone() };
        lidas(&montar(&Montagem { fontes: vec![fonte], paginas: vec![pagina(0, 5), pagina(0, 4)], numeros: vec![] }).unwrap().1)
    };
    assert_eq!(sem_codigo(&sem_a_primeira(true), 0), sem_codigo(&do_todo, 0));
    assert_eq!(sem_a_primeira(false), Vec::<serde_json::Value>::new());

    let n = Document::load_mem(&novo).unwrap();
    let do_tamanho_dela = |o: &&Object| o.as_stream().is_ok_and(|s| matches!(s.dict.get(b"Length1"), Ok(Object::Integer(75228))));
    assert_eq!(n.objects.values().filter(do_tamanho_dela).count(), 1);
}

/// `respostas.pdf` com uma nota do PDF todo na primeira página, respondida, e a segunda página contada duas vezes.
fn com_respostas(nome: &str) -> PathBuf {
    let original = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/pdfs/respostas.pdf")).unwrap();
    let do_todo: Anotacao = serde_json::from_value(serde_json::json!({
        "tipo": "nota", "id": "do todo", "autor": "", "criadaEm": "2026-12-26T10:00:00Z", "mudadaEm": "2026-12-26T10:00:00Z", "deFora": false,
        "pagina": null, "texto": "Do PDF todo",
    })).unwrap();
    let pdf = [&original[..], &anotar(&original, "", &[Mudanca::Por { anotacao: do_todo }]).unwrap()].concat();
    let mut doc = Document::load_mem(&pdf).unwrap();
    let paginas = doc.get_pages();
    let nota = doc.get_page_annotations(paginas[&1]).unwrap().len();
    assert_eq!(nota, 1);
    let lista = doc.get_dictionary(paginas[&1]).unwrap().get(b"Annots").unwrap().clone();
    let lista = lista.as_array().cloned().unwrap_or_else(|_| doc.get_object(lista.as_reference().unwrap()).unwrap().as_array().unwrap().clone());
    let mut resposta = doc.get_dictionary(lista[0].as_reference().unwrap()).unwrap().clone();
    resposta.remove(b"APUDLeitor");
    resposta.set("NM", lopdf::text_string("a resposta"));
    resposta.set("Contents", lopdf::text_string("Respondida"));
    resposta.set("IRT", lista[0].clone());
    let resposta = doc.add_object(resposta);
    doc.get_dictionary_mut(paginas[&1]).unwrap().set("Annots", vec![lista[0].clone(), resposta.into()]);
    let pai = doc.get_dictionary(paginas[&2]).unwrap().get(b"Parent").unwrap().as_reference().unwrap();
    let d = doc.get_dictionary_mut(pai).unwrap();
    let quantas = d.get(b"Count").unwrap().as_i64().unwrap();
    d.set("Count", quantas + 1);
    d.get_mut(b"Kids").unwrap().as_array_mut().unwrap().push(paginas[&2].into());
    let caminho = Path::new(env!("CARGO_TARGET_TMPDIR")).join(nome);
    doc.save(&caminho).unwrap();
    caminho
}

#[test]
fn cada_resposta_continua_no_comentario_dela() {
    let caminho = com_respostas("respostas-para-montar.pdf");
    let total = ler(&std::fs::read(&caminho).unwrap(), "").unwrap().paginas;
    let fonte = Origem { caminho, senha: String::new(), total, titulo: None, anexos: true };
    // Sem a primeira página, e com a segunda duas vezes.
    let paginas = (2..=total).map(|n| pagina(0, n)).collect();
    let (_, novo) = montar(&Montagem { fontes: vec![fonte], paginas, numeros: vec![] }).unwrap();
    let lidas = serde_json::to_value(ler(&novo, "").unwrap().anotacoes).unwrap();
    let lidas = lidas.as_array().unwrap();
    let ligadas: Vec<(String, String)> = lidas.iter().filter(|a| a.get("respondeA").is_some()).map(|a| {
        let comeco = lidas.iter().find(|b| b["id"] == a["respondeA"]).unwrap();
        if comeco["texto"] != "Do PDF todo" {
            assert_eq!(comeco["pagina"], a["pagina"], "a resposta é da anotação da página dela: {a}");
        }
        let escrito = |a: &serde_json::Value| a.get("texto").or(a.get("trecho")).unwrap().as_str().unwrap().chars().take(8).collect::<String>();
        (escrito(a), escrito(comeco))
    }).collect();
    let quantas = |resposta: &str| ligadas.iter().filter(|(r, _)| r == resposta).count();
    assert_eq!(quantas("Respondi"), 1, "a da nota do PDF todo foi com ela: {ligadas:?}");
    assert_eq!((quantas("Fiz isso"), quantas("Argila, ")), (2, 1), "{ligadas:?}");
}
