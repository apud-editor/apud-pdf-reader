//! Montar um PDF novo com páginas de outros: nada do que o original tinha se perde calado, e o que saiu saiu mesmo.

use leitor_oficina::pedidos::{anotar, atender, ler, remontar, Jeito, Pedido};
use leitor_oficina::{Anotacao, Aviso, Desenho, Falha, Imagem, Lugar, Marca, Montagem, Motivo, Mudanca, Numero, Oficina, Origem, Pagina};
use lopdf::{decode_text_string, dictionary, Dictionary, Document, Object, ObjectId};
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

const NADA_A_MAIS: Montagem = Montagem { fontes: vec![], paginas: vec![], numeros: vec![], imagens: vec![], desenhos: vec![], marca: None };

/// Todas as páginas de todas as fontes, em ordem.
fn todas(fontes: Vec<Origem>) -> Montagem {
    let paginas = fontes.iter().enumerate().flat_map(|(i, f)| (1..=f.total).map(move |n| pagina(i, n))).collect();
    Montagem { fontes, paginas, ..NADA_A_MAIS }
}

fn algumas(nome: &str, total: u32, quais: &[u32]) -> Montagem {
    Montagem { fontes: vec![fonte(nome, total)], paginas: quais.iter().map(|n| pagina(0, *n)).collect(), ..NADA_A_MAIS }
}

/// A montagem em andamento é uma por processo, e os testes correm juntos.
static UM_DE_CADA_VEZ: Mutex<()> = Mutex::new(());

fn montar(m: &Montagem) -> Result<(Vec<Aviso>, Vec<u8>), Falha> {
    let _vez = UM_DE_CADA_VEZ.lock().unwrap_or_else(|e| e.into_inner());
    atender(Pedido::LargarMontagem, Vec::new())?;
    for passo in m.em_passos()? {
        atender(Pedido::Montar { passo }, Vec::new())?;
    }
    let Montagem { numeros, imagens, desenhos, marca, .. } = m.clone();
    let (avisos, bytes) = atender(Pedido::AcabarMontagem { numeros, imagens, desenhos, marca }, Vec::new())?;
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
    let n = novo("no-meio", &Montagem { fontes: vec![fonte("inteiro.pdf", 6), com_titulo("formulario.pdf", 1, "Ficha")], paginas, ..NADA_A_MAIS });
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
    // Também quando ele é o último que se leu, e ainda está na memória.
    assert_eq!(motivo(&todas(vec![fonte("horta.pdf", 6), fonte("horta.pdf", 5)])), Motivo::Estrutura);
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

/// Quem vê a imagem de cabeça para baixo ou espelhada percebe: só o lado esquerdo e o pé dela são cheios.
fn assinatura() -> Imagem {
    let alfa = (0..40 * 20).map(|i| if i % 40 < 8 || i / 40 >= 16 { 255 } else { 0 }).collect();
    Imagem { cor: [29, 47, 92], largura: 40, altura: 20, alfa, cores: None }
}

/// Uma página branca com esta caixa e este giro.
fn folha(giro: i64, [x, y, l, a]: [f64; 4], unidade: f64) -> PathBuf {
    static CONTA: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let mut doc = Document::with_version("1.7");
    let raiz = doc.new_object_id();
    let caixa = |v: [f64; 4]| Object::Array(v.iter().map(|n| Object::Real(*n)).collect());
    let pagina = dictionary! {
        "Type" => "Page", "Parent" => raiz, "MediaBox" => caixa([0.0, 0.0, x + l + 50.0, y + a + 90.0]), "CropBox" => caixa([x, y, x + l, y + a]),
        "Rotate" => giro, "UserUnit" => Object::Real(unidade), "Resources" => Dictionary::new()
    };
    let pagina = doc.add_object(pagina);
    doc.objects.insert(raiz, dictionary! { "Type" => "Pages", "Count" => 1, "Kids" => vec![pagina.into()] }.into());
    let catalogo = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => raiz });
    doc.trailer.set("Root", catalogo);
    let onde = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("folha-{}.pdf", CONTA.fetch_add(1, Ordering::Relaxed)));
    doc.save(&onde).unwrap();
    onde
}

/// Os mesmos exemplos da conta da tela (src/ferramentas/assinar/conta.ts): o que a prévia mostra é o que o PDF desenha.
#[test]
fn a_assinatura_cai_onde_a_previa_mostra() {
    let exemplos: Vec<serde_json::Value> = serde_json::from_slice(&std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/contratos/assinar.json")).unwrap()).unwrap();
    assert!(exemplos.len() > 8);
    for e in exemplos {
        let n = |o: &serde_json::Value| o.as_f64().unwrap_or(0.0);
        let (f, c) = (&e["folha"], &e["caixa"]);
        let giro = n(&f["giro"]) as i64;
        let unidade = f["unidade"].as_f64().unwrap_or(1.0);
        let pdf = folha(giro, [n(&f["origem"]["x"]), n(&f["origem"]["y"]), n(&f["largura"]), n(&f["altura"])], unidade);
        let mut desenho = e["desenho"].clone();
        desenho["pagina"] = 1.into();
        desenho["imagem"] = 0.into();
        let m = Montagem { imagens: vec![assinatura()], desenhos: vec![serde_json::from_value(desenho).unwrap()], ..todas(vec![Origem { caminho: pdf, ..fonte("horta.pdf", 1) }]) };
        let novo = novo("no-lugar", &m);
        // A página em pé, como a pessoa a vê, com um ponto da tela para cada ponto da prévia.
        let (l, a) = (n(&f["largura"]) * unidade, n(&f["altura"]) * unidade);
        let (l, a) = if giro % 180 == 0 { (l as u32, a as u32) } else { (a as u32, l as u32) };
        let vista = retrato(&novo.2, "", 1, (l, a));
        let cor = |x: f64, y: f64| <[u8; 3]>::try_from(&vista[(y as usize * l as usize + x as usize) * 4..][..3]).unwrap();
        let pontos: Vec<(f64, f64)> = (0..l * a).map(|i| (f64::from(i % l), f64::from(i / l))).filter(|(x, y)| cor(*x, *y) != [255; 3]).collect();
        let (xs, ys): (Vec<f64>, Vec<f64>) = pontos.into_iter().unzip();
        let beirada = |v: &[f64]| (v.iter().copied().fold(f64::MAX, f64::min), v.iter().copied().fold(f64::MIN, f64::max) + 1.0);
        let ((esquerda, direita), (alto, pe)) = (beirada(&xs), beirada(&ys));
        let (x, y) = (n(&c["left"]), n(&c["top"]));
        let quer = [x, y, x + n(&c["width"]), y + n(&c["height"])];
        let nome = e["nome"].as_str().unwrap();
        assert!([esquerda, alto, direita, pe].iter().zip(quer).all(|(v, q)| (v - q).abs() <= 1.0), "{nome}: {:?} e {quer:?}", [esquerda, alto, direita, pe]);
        // Em pé e sem espelhar: tinta à esquerda e no pé, e nada no canto do alto, à direita.
        assert_eq!([cor(x + 10.0, y + 10.0), cor(x + 150.0, y + 75.0), cor(x + 150.0, y + 10.0)], [[29, 47, 92], [29, 47, 92], [255; 3]], "{nome}");
    }
}

/// Assina a primeira e a última página de cada um: as outras saem iguais ponto por ponto, nestas só muda o lugar da
/// assinatura, e o que o PDF tem por dentro continua.
#[test]
fn assinar_nao_perde_nada() {
    for (nome, total) in [("horta.pdf", 6), ("giradas.pdf", 6), ("ficha.pdf", 3), ("ficha-preenchida.pdf", 1), ("respostas.pdf", 6), ("senha.pdf", 6), ("escaneado.pdf", 2), ("formulas.pdf", 2), ("inteiro.pdf", 6)] {
        let original = std::fs::read(prova(nome)).unwrap();
        let sem = novo(&format!("sem-assinar-{nome}"), &todas(vec![fonte(nome, total)]));
        let desenho = |pagina| Desenho { pagina, imagem: 0, x: 100.0, y: 200.0, largura: 120.0, altura: 60.0, giro: 0 };
        let m = Montagem { imagens: vec![assinatura()], desenhos: vec![desenho(1), desenho(total)], ..todas(vec![fonte(nome, total)]) };
        let com = novo(&format!("assinado-{nome}"), &m);
        assert_eq!(std::fs::read(prova(nome)).unwrap(), original, "{nome}: o original mudou");
        for n in 1..=total {
            let d = com.pagina(n as usize);
            let caixa: Vec<f64> = com.lista(com.campo(d, if d.has(b"CropBox") { "CropBox" } else { "MediaBox" })).iter().map(|o| com.seguir(o).as_float().unwrap().into()).collect();
            let giro = com.campo(d, "Rotate").as_i64().unwrap_or(0) as u16;
            let (l, a) = ((caixa[2] - caixa[0]).round() as u32, (caixa[3] - caixa[1]).round() as u32);
            let na_vista = if giro % 180 == 0 { (l, a) } else { (a, l) };
            let vista = |p: &Path, s: &str| girada(&retrato(p, s, n, na_vista), na_vista, (360 - giro) % 360);
            let (antes, depois) = (vista(&prova(nome), senha(nome)), vista(&com.2, ""));
            let mudaram: Vec<(u32, u32)> = (0..l * a).filter(|i| antes[*i as usize * 4..][..4] != depois[*i as usize * 4..][..4]).map(|i| (i % l, i / l)).collect();
            if n != 1 && n != total {
                assert!(mudaram.is_empty(), "{nome}, página {n}: {} pontos", mudaram.len());
                continue;
            }
            // Sem o giro, a assinatura fica a 100 da esquerda e a 200 do pé.
            let (x, y) = ((100.0 - caixa[0]) as i64, (caixa[3] - 260.0) as i64);
            let fora = mudaram.iter().filter(|(px, py)| !(x - 1..=x + 121).contains(&i64::from(*px)) || !(y - 1..=y + 61).contains(&i64::from(*py))).count();
            assert_eq!(fora, 0, "{nome}, página {n}: mudou fora da assinatura");
            assert!(mudaram.len() > 1000, "{nome}, página {n}: não há assinatura");
        }
        let miolo = |n: &Novo| {
            let paginas = 1..=n.1.len();
            let marcas = |p: usize| n.lista(n.campo(n.pagina(p), "Annots")).len();
            (n.sumario(), paginas.clone().map(|p| n.links(p)).collect::<Vec<_>>(), n.campos(), paginas.map(marcas).collect::<Vec<_>>(), n.rotulos())
        };
        assert_eq!(miolo(&com), miolo(&sem), "{nome}");
    }
}

/// Os campos se desenham por cima da página: sem cuidado, o fundo de um deles taparia a assinatura.
#[test]
fn a_assinatura_fica_por_cima_dos_campos() {
    // Só o pé do "L": no campo "Assinatura", e um pouco para fora dele. A folga em branco da imagem encosta no campo de cima.
    let pe = Imagem { alfa: (0..40 * 20).map(|i| if i / 40 >= 16 { 255 } else { 0 }).collect(), ..assinatura() };
    let assinada = Desenho { pagina: 1, imagem: 0, x: 200.0, y: 110.0, largura: 200.0, altura: 100.0, giro: 0 };
    let com = novo("campos-assinados", &Montagem { imagens: vec![pe], desenhos: vec![assinada], ..todas(vec![fonte("ficha.pdf", 3)]) });
    let foto = retrato(&com.2, "", 1, (595, 842));
    // Dentro do campo e fora dele, é da cor da tinta, inteira.
    for (x, y) in [(210, 715), (330, 725), (390, 725)] {
        let ponto = &foto[(y * 595 + x) * 4..][..3];
        assert!(ponto.iter().zip([29, 47, 92]).all(|(a, b)| a.abs_diff(b) < 4), "em {x}, {y}: {ponto:?}");
    }
    let antes = ler(&std::fs::read(prova("ficha.pdf")).unwrap(), "").unwrap().formulario.campos;
    let depois = ler(&std::fs::read(&com.2).unwrap(), "").unwrap().formulario.campos;
    assert_eq!(antes.iter().map(|c| (&c.nome, &c.valor)).collect::<Vec<_>>(), depois.iter().map(|c| (&c.nome, &c.valor)).collect::<Vec<_>>());
    let trancou: Vec<_> = antes.iter().zip(&depois).filter(|(a, d)| a.so_leitura != d.so_leitura).map(|(a, _)| a.nome.as_str()).collect();
    assert_eq!(trancou, ["Assinatura"]);
}

/// Uma rubrica em 300 páginas é uma imagem só dentro do arquivo.
#[test]
fn a_rubrica_repetida_entra_uma_vez() {
    let fontes = |quantas: usize| (0..quantas).map(|_| fonte("horta.pdf", 6)).collect::<Vec<_>>();
    let livro = novo("trezentas", &todas(fontes(50)));
    let assinatura = Imagem { cor: [29, 47, 92], largura: 1600, altura: 500, alfa: (0..1600 * 500).map(|i: u32| if i / 1600 % 40 < i % 23 { 200 } else { 0 }).collect(), cores: None };
    let desenhos = (1..=300).map(|pagina| Desenho { pagina, imagem: 0, x: 400.0, y: 30.0, largura: 57.0, altura: 18.0, giro: 0 }).collect();
    let livro = Origem { caminho: livro.2, ..fonte("horta.pdf", 300) };
    let sem = std::fs::metadata(novo("trezentas-sem", &todas(vec![livro.clone()])).2).unwrap().len();
    let comeco = std::time::Instant::now();
    let com = novo("trezentas-com", &Montagem { imagens: vec![assinatura], desenhos, ..todas(vec![livro]) });
    let cresceu = std::fs::metadata(&com.2).unwrap().len() - sem;
    println!("300 páginas: {:?}, mais {cresceu} bytes", comeco.elapsed());
    let largura = |o: &Object| o.as_stream().ok().and_then(|s| s.dict.get(b"Width").ok()?.as_i64().ok());
    assert_eq!(com.0.objects.values().filter(|o| largura(o) == Some(1600)).count(), 1);
    assert!(cresceu < 60_000, "cresceu {cresceu}");
    assert!((1..=300).all(|n| com.dic(com.campo(com.pagina(n), "Resources")).get(b"XObject").is_ok_and(|x| com.dic(x).has(b"Assinatura"))));
}

#[test]
fn recusa_uma_assinatura_errada() {
    let certo = Desenho { pagina: 1, imagem: 0, x: 0.0, y: 0.0, largura: 10.0, altura: 5.0, giro: 0 };
    let com = |imagem: Imagem, desenho: Desenho| montar(&Montagem { imagens: vec![imagem], desenhos: vec![desenho], ..todas(vec![fonte("horta.pdf", 6)]) });
    assert!(com(assinatura(), certo.clone()).is_ok());
    let imagens = [
        Imagem { largura: 0, altura: 0, alfa: vec![], ..assinatura() },
        Imagem { largura: 4001, altura: 1, alfa: vec![0; 4001], ..assinatura() },
        Imagem { alfa: vec![0; 799], ..assinatura() },
    ];
    let desenhos = [
        Desenho { pagina: 0, ..certo.clone() },
        Desenho { pagina: 7, ..certo.clone() },
        Desenho { imagem: 1, ..certo.clone() },
        Desenho { x: f64::NAN, ..certo.clone() },
        Desenho { altura: f64::INFINITY, ..certo.clone() },
        Desenho { largura: 0.0, ..certo.clone() },
        Desenho { giro: 45, ..certo.clone() },
    ];
    let pedidos = imagens.map(|i| com(i, certo.clone())).into_iter().chain(desenhos.map(|d| com(assinatura(), d)));
    for (i, r) in pedidos.enumerate() {
        assert_eq!(r.map(|_| ()).unwrap_err().motivo, Motivo::PedidoErrado, "{i}");
    }
    // Como a interface escreve (src/ponte/montar.ts).
    let pedido = |alfa: &str| serde_json::from_str::<Imagem>(&format!(r#"{{"cor":[1,2,3],"largura":2,"altura":1,"alfa":"{alfa}"}}"#));
    assert_eq!(pedido("AP8=").unwrap().alfa, [0, 255]);
    assert!(pedido("não é").is_err());
}

/// Como a marca aparece na página, para cada ponto dela: `u` da esquerda para a direita e `v` do alto para o pé, de 0 a 1.
fn na_marca((x, y): (f64, f64), (l, a): (f64, f64), previa: &serde_json::Value) -> (f64, f64) {
    let n = |c: &str| previa[c].as_f64().unwrap();
    let (seno, cosseno) = n("graus").to_radians().sin_cos();
    let (dx, dy) = (x - l / 2.0, y - a / 2.0);
    ((dx * cosseno - dy * seno) / n("largura") + 0.5, (dx * seno + dy * cosseno) / n("altura") + 0.5)
}

/// Os mesmos exemplos da conta da tela (src/ferramentas/marca-dagua/conta.ts), todos num PDF só: folhas giradas, deitadas,
/// cortadas, noutra unidade e de tamanhos misturados.
#[test]
fn a_marca_cai_onde_a_previa_mostra() {
    let exemplos: Vec<serde_json::Value> = serde_json::from_slice(&std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/contratos/marca-dagua.json")).unwrap()).unwrap();
    assert!(exemplos.len() > 20);
    let n = |o: &serde_json::Value| o.as_f64().unwrap_or(0.0);
    let unidade = |f: &serde_json::Value| f["unidade"].as_f64().unwrap_or(1.0);
    let folhas = exemplos.iter().map(|e| {
        let f = &e["folha"];
        let pdf = folha(n(&f["giro"]) as i64, [n(&f["origem"]["x"]), n(&f["origem"]["y"]), n(&f["largura"]), n(&f["altura"])], unidade(f));
        Origem { caminho: pdf, ..fonte("horta.pdf", 1) }
    });
    let lugares = exemplos.iter().zip(1..).map(|(e, pagina)| Lugar { pagina, conta: serde_json::from_value(e["conta"].clone()).unwrap() }).collect();
    let novo = novo("marca-no-lugar", &Montagem { marca: Some(Marca { imagem: assinatura(), forca: 0.5, lugares }), ..todas(folhas.collect()) });
    for (e, pagina) in exemplos.iter().zip(1..) {
        let (f, nome) = (&e["folha"], e["nome"].as_str().unwrap());
        let (l, a) = (n(&f["largura"]) * unidade(f), n(&f["altura"]) * unidade(f));
        let (l, a) = if n(&f["giro"]) as i64 % 180 == 0 { (l, a) } else { (a, l) };
        let vista = retrato(&novo.2, "", pagina, (l as u32, a as u32));
        let (mut conferidos, mut com_tinta) = (0, 0);
        for i in 0..l as usize * a as usize {
            let (u, v) = na_marca(((i % l as usize) as f64 + 0.5, (i / l as usize) as f64 + 0.5), (l, a), &e["previa"]);
            // Na beirada, o ponto fica entre uma cor e outra.
            let folga = |v: f64, medida: &str| v * n(&e["previa"][medida]);
            let perto = |v: f64, medida: &str, de: &[f64]| de.iter().any(|b| folga(v - b, medida).abs() < 2.5);
            if perto(u, "largura", &[0.0, 0.2, 1.0]) || perto(v, "altura", &[0.0, 0.8, 1.0]) {
                continue;
            }
            // Em pé e sem espelhar: só o lado esquerdo e o pé dela são cheios.
            let tinta = (0.0..1.0).contains(&u) && (0.0..1.0).contains(&v) && (u < 0.2 || v > 0.8);
            let quer = if tinta { [142, 151, 174] } else { [255; 3] };
            let ponto = &vista[i * 4..][..3];
            assert!(ponto.iter().zip(quer).all(|(p, q)| p.abs_diff(q) < 4), "{nome}: em {}, {} há {ponto:?}, e não {quer:?}", i % l as usize, i / l as usize);
            conferidos += 1;
            com_tinta += usize::from(tinta);
        }
        assert!(conferidos > (l * a * 0.9) as usize && com_tinta > 500, "{nome}: {conferidos}, {com_tinta}");
    }
}

/// Uma marca sem girar, que cabe na menor das folhas de prova.
fn no_meio(pagina: u32) -> Lugar {
    Lugar { pagina, conta: [300.0, 0.0, 0.0, 150.0, 50.0, 100.0] }
}

fn com_marca(m: Montagem, paginas: &BTreeSet<u32>) -> Montagem {
    Montagem { marca: Some(Marca { imagem: assinatura(), forca: 0.2, lugares: paginas.iter().map(|n| no_meio(*n)).collect() }), ..m }
}

/// Os textos de uma página, como a busca e o copiar os leem.
fn textos(caminho: &Path, numero: u32) -> String {
    let documento = Document::load(caminho).unwrap();
    documento.extract_text(&[numero]).unwrap_or_default()
}

/// Com a marca na primeira e na última página: o original não muda, as outras saem iguais, e o texto, os campos, os links e
/// as anotações continuam.
#[test]
fn a_marca_nao_perde_nada() {
    for (nome, total) in [("horta.pdf", 6), ("giradas.pdf", 6), ("ficha.pdf", 3), ("ficha-preenchida.pdf", 1), ("respostas.pdf", 6), ("senha.pdf", 6), ("escaneado.pdf", 2), ("formulas.pdf", 2), ("inteiro.pdf", 6)] {
        let original = std::fs::read(prova(nome)).unwrap();
        let sem = novo(&format!("sem-marca-{nome}"), &todas(vec![fonte(nome, total)]));
        let com = novo(&format!("com-marca-{nome}"), &com_marca(todas(vec![fonte(nome, total)]), &BTreeSet::from([1, total])));
        assert_eq!(std::fs::read(prova(nome)).unwrap(), original, "{nome}: o original mudou");
        for n in 1..=total {
            let (antes, depois) = (retrato(&sem.2, "", n, (500, 700)), retrato(&com.2, "", n, (500, 700)));
            let mudaram = antes.chunks(4).zip(depois.chunks(4)).filter(|(a, b)| a != b).count();
            if n == 1 || n == total {
                assert!(mudaram > 1000, "{nome}, página {n}: a marca não aparece");
                // Clara: nada do que estava lá se apaga.
                assert_eq!(diferentes(&antes, &depois), 0, "{nome}, página {n}");
            } else {
                assert_eq!(mudaram, 0, "{nome}, página {n}");
            }
            assert_eq!(textos(&com.2, n), textos(&sem.2, n), "{nome}, página {n}");
        }
        let miolo = |n: &Novo| {
            let paginas = 1..=n.1.len();
            let marcas = |p: usize| n.lista(n.campo(n.pagina(p), "Annots")).len();
            (n.sumario(), paginas.clone().map(|p| n.links(p)).collect::<Vec<_>>(), n.campos(), paginas.map(marcas).collect::<Vec<_>>(), n.rotulos())
        };
        assert_eq!(miolo(&com), miolo(&sem), "{nome}");
    }
}

/// Ela atravessa a folha: se os campos que toca virassem desenho, como debaixo de uma assinatura, a ficha não se preencheria.
#[test]
fn a_marca_deixa_todos_os_campos_vivos() {
    let com = novo("ficha-com-marca", &com_marca(todas(vec![fonte("ficha.pdf", 3)]), &BTreeSet::from([1, 2, 3])));
    let campos = |onde: &Path| ler(&std::fs::read(onde).unwrap(), "").unwrap().formulario.campos.iter().map(|c| (c.nome.clone(), c.valor.clone(), c.so_leitura)).collect::<Vec<_>>();
    let depois = campos(&com.2);
    assert!(depois.len() > 5);
    assert_eq!(depois, campos(&prova("ficha.pdf")));
}

/// Em 300 páginas, a imagem entra uma vez só.
#[test]
fn a_marca_em_300_paginas_entra_uma_vez() {
    let livro = novo("marca-300", &todas((0..50).map(|_| fonte("horta.pdf", 6)).collect()));
    let livro = Origem { caminho: livro.2, ..fonte("horta.pdf", 300) };
    let sem = std::fs::metadata(novo("marca-300-sem", &todas(vec![livro.clone()])).2).unwrap().len();
    // Do tamanho que o texto tem na tela (figura.ts), com beiradas de letra.
    let imagem = Imagem { largura: 1200, altura: 330, alfa: (0..1200 * 330).map(|i: u32| if (i % 1200 + i / 1200) % 170 < 60 { 255 } else { 0 }).collect(), ..assinatura() };
    let marca = Marca { imagem, forca: 0.2, lugares: (1..=300).map(no_meio).collect() };
    let comeco = std::time::Instant::now();
    let com = novo("marca-300-com", &Montagem { marca: Some(marca), ..todas(vec![livro]) });
    let cresceu = std::fs::metadata(&com.2).unwrap().len() - sem;
    println!("300 páginas: {:?}, mais {cresceu} bytes", comeco.elapsed());
    let largura = |o: &Object| o.as_stream().ok().and_then(|s| s.dict.get(b"Width").ok()?.as_i64().ok());
    assert_eq!(com.0.objects.values().filter(|o| largura(o) == Some(1200)).count(), 1);
    assert!(cresceu < 60_000, "cresceu {cresceu}");
    assert!((1..=300).all(|n| com.dic(com.campo(com.pagina(n), "Resources")).get(b"XObject").is_ok_and(|x| com.dic(x).has(b"Marca"))));
}

/// Um logotipo: cada ponto com a sua cor, e o que é transparente deixa ver a página. Uma foto grande entra em JPEG.
#[test]
fn a_marca_colorida_sai_com_as_cores_dela() {
    for (lado, em) in [(40_u32, "FlateDecode"), (900, "DCTDecode")] {
        // Vermelha à esquerda e azul à direita, com um degradê de verde e um grão que não se comprime; a faixa do alto não se vê.
        let embaralhar = |i: u32| (i ^ (i >> 15)).wrapping_mul(2_246_822_507);
        let grao = |i: u32| if lado > 100 { (embaralhar(embaralhar(i + 1)) >> 27) as u8 } else { 16 };
        let cores = (0..lado * lado).flat_map(|i| if i % lado < lado / 2 { [220 + grao(i), 30, 30] } else { [30, (i / lado * 100 / lado) as u8, 220 + grao(i)] }).collect();
        let imagem = Imagem { cor: [0, 0, 0], largura: lado, altura: lado, alfa: (0..lado * lado).map(|i| if i / lado < lado / 4 { 0 } else { 255 }).collect(), cores: Some(cores) };
        let branca = Origem { caminho: folha(0, [0.0, 0.0, 400.0, 400.0], 1.0), ..fonte("horta.pdf", 1) };
        let lugares = vec![Lugar { pagina: 1, conta: [200.0, 0.0, 0.0, 200.0, 100.0, 100.0] }];
        let n = novo(&format!("marca-colorida-{lado}"), &Montagem { marca: Some(Marca { imagem, forca: 0.5, lugares }), ..todas(vec![branca]) });
        let vista = retrato(&n.2, "", 1, (400, 400));
        let perto = |x: usize, y: usize, quer: [u8; 3]| {
            let ponto = &vista[(y * 400 + x) * 4..][..3];
            assert!(ponto.iter().zip(quer).all(|(p, q)| p.abs_diff(q) < 8), "{lado}: em {x}, {y} há {ponto:?}, e não {quer:?}");
        };
        perto(150, 200, [245, 142, 142]);
        perto(250, 200, [142, 152, 245]);
        perto(250, 290, [142, 175, 245]);
        perto(150, 120, [255; 3]);
        perto(50, 200, [255; 3]);
        let filtro = n.0.objects.values().filter_map(|o| o.as_stream().ok()).find(|s| s.dict.has(b"SMask")).map(|s| String::from_utf8_lossy(s.dict.get(b"Filter").unwrap().as_name().unwrap()).into_owned());
        assert_eq!(filtro.as_deref(), Some(em));
    }
}

/// Uma página de 400 × 400 com este desenho, e com uma camada oculta à mão.
fn com_desenho(desenho: &str) -> PathBuf {
    let onde = folha(0, [0.0, 0.0, 400.0, 400.0], 1.0);
    let mut doc = Document::load(&onde).unwrap();
    let camada = doc.add_object(dictionary! { "Type" => "OCG", "Name" => Object::string_literal("Oculta") });
    let conteudo = doc.add_object(lopdf::Stream::new(Dictionary::new(), desenho.as_bytes().to_vec()));
    let pagina = doc.page_iter().next().unwrap();
    let pagina = doc.get_dictionary_mut(pagina).unwrap();
    pagina.set("Contents", conteudo);
    pagina.set("Resources", dictionary! { "Properties" => dictionary! { "Oc" => camada } });
    doc.catalog_mut().unwrap().set("OCProperties", dictionary! { "OCGs" => vec![camada.into()], "D" => dictionary! { "OFF" => vec![camada.into()] } });
    let onde = onde.with_extension("desenho.pdf");
    doc.save(&onde).unwrap();
    onde
}

/// Um desenho malfeito deixa coisas abertas, ou fecha o que não abriu. O que se põe por cima cai no mesmo lugar que numa
/// página limpa, e o que já se via continua onde estava.
#[test]
fn o_que_vai_por_cima_nao_sai_torto_nem_some_num_desenho_malfeito() {
    let quadro = "1 0 0 rg 20 320 60 60 re f";
    let casos = [
        ("limpo", quadro.to_string()),
        ("Q a mais, e gira", format!("{quadro} Q 0.5 0.2 -0.2 0.5 150 30 cm")),
        ("gira, e Q a mais", format!("0.5 0 0 0.5 10 160 cm Q 1 0 0 rg 20 320 120 120 re f")),
        ("três Q a mais", format!("Q q Q Q {quadro} Q 3 0 0 3 0 0 cm q")),
        ("camada oculta aberta", format!("{quadro} /OC /Oc BDC 0 0 1 rg 200 300 50 50 re f")),
        ("tudo aberto", format!("{quadro} q /OC /Oc BDC q 0.1 0 0 0.1 0 0 cm /P BMC BT")),
    ];
    type Por = fn(Montagem) -> Montagem;
    let jeitos: [(&str, Por); 3] = [
        ("marca", |m| Montagem { marca: Some(Marca { imagem: assinatura(), forca: 0.5, lugares: vec![no_meio(1)] }), ..m }),
        ("número", |m| Montagem { numeros: vec![Numero { pagina: 1, texto: "Página 2".into(), x: 150.0, y: 100.0, tamanho: 30.0, giro: 0 }], ..m }),
        ("assinatura", |m| Montagem { imagens: vec![assinatura()], desenhos: vec![Desenho { pagina: 1, imagem: 0, x: 100.0, y: 60.0, largura: 200.0, altura: 100.0, giro: 0 }], ..m }),
    ];
    for (jeito, por) in jeitos {
        let mut certo = None;
        for (caso, desenho) in &casos {
            let pdf = com_desenho(desenho);
            let antes = retrato(&pdf, "", 1, (400, 400));
            let n = novo("malfeito", &por(todas(vec![Origem { caminho: pdf, ..fonte("horta.pdf", 1) }])));
            let depois = retrato(&n.2, "", 1, (400, 400));
            // Em cima fica o que já havia; embaixo, o que se pôs.
            let (alto, pe) = depois.split_at(400 * 4 * 150);
            assert_eq!(diferentes(&antes[..alto.len()], alto), 0, "{jeito}, {caso}: mudou o que já havia");
            let certo = certo.get_or_insert_with(|| pe.to_vec());
            assert!(diferentes(certo, &vec![255; certo.len()]) > 200, "{jeito}: não aparece");
            assert_eq!(diferentes(certo, pe), 0, "{jeito}, {caso}: fora do lugar");
        }
    }
}

#[test]
fn recusa_uma_marca_errada() {
    let com = |marca: Marca| montar(&Montagem { marca: Some(marca), ..todas(vec![fonte("horta.pdf", 6)]) });
    let certa = Marca { imagem: assinatura(), forca: 0.2, lugares: vec![no_meio(1)] };
    assert!(com(certa.clone()).is_ok());
    let no_lugar = |conta| Marca { lugares: vec![Lugar { pagina: 1, conta }], ..certa.clone() };
    let erradas = [
        Marca { imagem: Imagem { largura: 41, ..assinatura() }, ..certa.clone() },
        Marca { imagem: Imagem { cores: Some(vec![0; 40 * 20]), ..assinatura() }, ..certa.clone() },
        Marca { forca: 0.0, ..certa.clone() },
        Marca { forca: 1.1, ..certa.clone() },
        Marca { forca: f64::NAN, ..certa.clone() },
        Marca { lugares: vec![no_meio(0)], ..certa.clone() },
        Marca { lugares: vec![no_meio(7)], ..certa.clone() },
        no_lugar([f64::NAN, 0.0, 0.0, 1.0, 0.0, 0.0]),
        no_lugar([1.0, 0.0, 0.0, 1.0, f64::INFINITY, 0.0]),
        no_lugar([1.0, 1.0, 1.0, 1.0, 0.0, 0.0]),
    ];
    for (i, m) in erradas.into_iter().enumerate() {
        assert_eq!(com(m).map(|_| ()).unwrap_err().motivo, Motivo::PedidoErrado, "{i}");
    }
    // Como a interface escreve (src/ponte/montar.ts).
    let pedido = r#"{"imagem":{"cor":[0,0,0],"largura":1,"altura":1,"alfa":"/w==","cores":"AQID"},"forca":0.2,"lugares":[{"pagina":1,"conta":[1,0,0,1,0,0]}]}"#;
    assert_eq!(serde_json::from_str::<Marca>(pedido).unwrap().imagem.cores, Some(vec![1, 2, 3]));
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
        lidas(&montar(&Montagem { fontes: vec![fonte], paginas: vec![pagina(0, 5), pagina(0, 4)], ..NADA_A_MAIS }).unwrap().1)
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
    let (_, novo) = montar(&Montagem { fontes: vec![fonte], paginas, ..NADA_A_MAIS }).unwrap();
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
