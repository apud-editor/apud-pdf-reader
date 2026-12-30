//! Os jeitos conhecidos de mudar um PDF assinado sem estragar a conta da assinatura. Os primeiros, qualquer um que receba
//! o arquivo faz. Nos outros, quem fez o PDF o preparou antes de pedir a assinatura, e o troca depois.

use super::depois::so_assinaturas;
use super::testes::inventadas;
use super::*;
use std::collections::BTreeMap;

/// Põe estes objetos no fim, como outro programa poria.
fn com(pdf: &[u8], mudados: impl FnOnce(&Documento) -> BTreeMap<ObjectId, Object>) -> Vec<u8> {
    let doc = Documento::abrir(pdf, "", false).unwrap();
    [pdf, &doc.final_novo(&mudados(&doc)).unwrap()].concat()
}

fn dic(pares: &[(&str, Object)]) -> Object {
    Object::Dictionary(pares.iter().map(|(k, v)| (k.as_bytes().to_vec(), v.clone())).collect())
}
fn nome(n: &str) -> Object {
    Object::Name(n.as_bytes().to_vec())
}
fn canto(v: [i64; 4]) -> Object {
    Object::Array(v.map(Object::Integer).to_vec())
}

/// A primeira página, com mais este objeto desenhado nela.
fn pondo_na_pagina(doc: &Documento, novo: Object) -> BTreeMap<ObjectId, Object> {
    let id = (doc.proximo_numero().unwrap(), 0);
    let p = doc.paginas()[0];
    let mut pagina = doc.pagina(0).unwrap().clone();
    let mut lista = match doc.campo(&pagina, "Annots") {
        Some(Object::Array(v)) => v.clone(),
        _ => Vec::new(),
    };
    lista.push(Object::Reference(id));
    pagina.set("Annots", Object::Array(lista));
    BTreeMap::from([(p, Object::Dictionary(pagina)), (id, novo)])
}

#[test]
fn quem_recebe_o_pdf_assinado() {
    let certo = std::fs::read("src/verificar/prova/govbr.pdf").unwrap();
    let em_cima = canto([60, 500, 260, 560]);
    let dela = |doc: &Documento| assinaturas(doc).next().map(|(id, v)| (id, doc.dicionario(doc.objeto(id).unwrap()).unwrap().get(b"V").unwrap().clone(), v.clone())).unwrap();
    type Golpe<'a> = Box<dyn Fn(&Documento) -> Object + 'a>;
    let golpes: [(&str, Golpe); 5] = [
        ("um carimbo que diz fazer parte da assinatura", Box::new(|d| {
            dic(&[("Type", nome("Annot")), ("Subtype", nome("Stamp")), ("Rect", em_cima.clone()), ("Parent", Object::Reference(dela(d).0))])
        })),
        ("um desenho que diz ser do campo assinado", Box::new(|d| {
            dic(&[("Type", nome("Annot")), ("Subtype", nome("Widget")), ("Rect", em_cima.clone()), ("Parent", Object::Reference(dela(d).0))])
        })),
        ("outro campo com a mesma assinatura", Box::new(|d| {
            dic(&[("Subtype", nome("Widget")), ("FT", nome("Sig")), ("Rect", em_cima.clone()), ("V", dela(d).1)])
        })),
        ("um carimbo do tempo de mentira, e que se vê", Box::new(|_| {
            let v = dic(&[("Type", nome("DocTimeStamp")), ("SubFilter", nome("ETSI.RFC3161")), ("ByteRange", canto([0, 1, 2, 3]))]);
            dic(&[("Subtype", nome("Widget")), ("FT", nome("Sig")), ("Rect", em_cima.clone()), ("V", v)])
        })),
        ("a assinatura copiada, com outra data", Box::new(|d| {
            let mut v = dela(d).2;
            v.set("M", Object::string_literal("D:20270101000000Z"));
            dic(&[("Subtype", nome("Widget")), ("FT", nome("Sig")), ("Rect", canto([0, 0, 0, 0])), ("V", Object::Dictionary(v))])
        })),
    ];
    for (qual, golpe) in &golpes {
        let b = com(&certo, |d| pondo_na_pagina(d, golpe(d)));
        let doc = Documento::abrir(&b, "", false).unwrap();
        let lidas = verificar(&b, "", &doc, &inventadas());
        assert_eq!((&lidas[0].nome[..], lidas[0].mudou), ("Joana Prates", Some(true)), "{qual}");
    }
    // O carimbo do tempo de verdade não se vê, e não muda nada.
    let b = com(&certo, |d| {
        let v = dic(&[("Type", nome("DocTimeStamp")), ("SubFilter", nome("ETSI.RFC3161")), ("ByteRange", canto([0, 1, 2, 3]))]);
        pondo_na_pagina(d, dic(&[("Subtype", nome("Widget")), ("FT", nome("Sig")), ("Rect", canto([0, 0, 0, 0])), ("V", v)]))
    });
    let lidas = verificar(&b, "", &Documento::abrir(&b, "", false).unwrap(), &inventadas());
    assert_eq!(lidas.iter().map(|a| a.mudou).collect::<Vec<_>>(), [Some(false)]);
}

/// Um PDF pequeno, escrito à mão para caber qualquer malícia.
struct Pdf {
    bytes: Vec<u8>,
    indice: usize,
    maior: u32,
}

impl Pdf {
    fn novo(objetos: &[(u32, &str)], no_fim: &str) -> Self {
        let mut p = Pdf { bytes: b"%PDF-1.7\n".to_vec(), indice: 0, maior: 0 };
        p.mais(objetos, no_fim);
        p
    }

    /// Outra versão no fim do arquivo. Um objeto que começa por "!" é escrito e não entra no índice.
    fn mais(&mut self, objetos: &[(u32, &str)], no_fim: &str) {
        let mut linhas = String::new();
        for (n, o) in objetos {
            if !o.starts_with('!') {
                linhas += &format!("{n} 1\n{:010} 00000 n\r\n", self.bytes.len());
                self.maior = self.maior.max(*n);
            }
            self.bytes.extend(format!("{n} 0 obj\n{}\nendobj\n", o.trim_start_matches('!')).bytes());
        }
        let antes = if self.indice > 0 { format!("/Prev {}", self.indice) } else { String::new() };
        self.indice = self.bytes.len();
        self.bytes.extend(format!("xref\n0 1\n0000000000 65535 f\r\n{linhas}trailer\n<</Root 1 0 R/Size {}{antes}{no_fim}>>\nstartxref\n{}\n%%EOF\n", self.maior + 1, self.indice).bytes());
    }
}

fn desenho(chaves: &str, texto: &str) -> String {
    let c = format!("BT /F1 24 Tf 60 700 Td ({texto}) Tj ET");
    format!("<<{chaves}/Length {}>>\nstream\n{c}\nendstream", c.len())
}

/// O que se assina, o que entra depois, e se é só o que outra assinatura traria.
fn so_isto(catalogo: &str, pagina: &str, antes: &[(u32, &str)], no_fim: &str, depois: &[(u32, &str)]) -> bool {
    let (catalogo, pagina) = (format!("<</Type/Catalog/Pages 2 0 R{catalogo}>>"), format!("<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]{pagina}>>"));
    let mut p = Pdf::novo(&[&[(1, &catalogo[..]), (2, "<</Type/Pages/Count 1/Kids[3 0 R]>>"), (3, &pagina)], antes].concat(), no_fim);
    let fim = p.bytes.len();
    p.mais(depois, no_fim);
    let doc = Documento::abrir(&p.bytes, "", false).unwrap();
    so_assinaturas(&p.bytes, "", fim, &doc, &[])
}

#[test]
fn quem_preparou_o_pdf_antes_de_pedir_a_assinatura() {
    let (cem, mil) = (desenho("", "R$ 100"), desenho("", "R$ 1000"));
    let ficha = |de: &str, para: &str, no_fim: &str, catalogo: &str| so_isto(catalogo, "/Contents 4 0 R", &[(4, de)], no_fim, &[(4, para)]);
    // A ficha do arquivo e os certificados guardados mudam à vontade. Se são também o desenho da página, não.
    assert!(!ficha(&cem, &mil, "", ""), "o desenho trocado");
    assert!(!ficha(&cem, &mil, "/Info 4 0 R", ""), "o desenho como ficha do arquivo");
    assert!(!ficha(&cem, &mil, "", "/DSS 4 0 R"), "o desenho como certificados guardados");
    assert!(!ficha(&cem, &mil, "", "/Metadata 4 0 R"), "o desenho como descrição do arquivo");
    for tipo in ["/Type/Metadata", "/Type/XRef", "/Type/ObjStm/N 0/First 0"] {
        assert!(!ficha(&desenho(tipo, "R$ 100"), &desenho(tipo, "R$ 1000"), "", ""), "o desenho que diz ser {tipo}");
    }
    assert!(so_isto("/DSS 5 0 R/Metadata 6 0 R", "/Contents 4 0 R", &[(4, &cem), (5, "<</Certs[]>>"), (6, &cem), (7, "<</Title(a)>>")], "/Info 7 0 R", &[(5, "<</Certs[]/OCSPs[]>>"), (6, &mil), (7, "<</Title(b)>>")]));

    // Um desenho que faltava e que passa a existir.
    assert!(!so_isto("", "/Contents[4 0 R 5 0 R]", &[(4, &cem)], "", &[(5, &mil)]));
    // Um que se acha no arquivo e que o índice não conta: um leitor que refaz o índice o mostraria.
    let escondido = format!("!{mil}");
    assert!(!so_isto("", "/Contents 4 0 R", &[(4, &cem)], "", &[(4, &escondido)]));
    assert!(!so_isto("", "/Contents 4 0 R", &[(4, &cem)], "", &[(9, &escondido)]));

    // As letras com que se escrevem os campos que já existiam.
    let campos = |antes: &str, depois: &str| so_isto("/AcroForm 5 0 R", "/Contents 4 0 R", &[(4, &cem), (5, antes)], "", &[(5, depois)]);
    assert!(campos("<</Fields[]/DR<</Font<</F1 4 0 R>>>>>>", "<</Fields[]/SigFlags 3/DA(/F1 0 Tf)/DR<</Font<</F1 4 0 R/F2 2 0 R>>>>>>"));
    assert!(!campos("<</Fields[]/DR<</Font<</F1 4 0 R>>>>>>", "<</Fields[]/DR<</Font<</F1 2 0 R>>>>>>"));
    assert!(!campos("<</Fields[]>>", "<</Fields[]/NeedAppearances true>>"));
    assert!(!campos("<</Fields[]/DA(/F1 0 Tf 0 g)>>", "<</Fields[]/DA(/F1 0 Tf 1 g)>>"));

    // O mesmo, escrito de outro jeito, não é mudança.
    assert!(so_isto("", "/Contents 4 0 R/Nota(ab)", &[(4, &cem)], "", &[(3, "<</Type/Page/Parent 2 0 R/MediaBox[0.0 0 595.0 842]/Contents 4 0 R/Nota<6162>>>")]));
}

/// O índice do começo de um PDF feito para a internet passa a valer quando o tamanho confere.
#[test]
fn o_tamanho_que_o_comeco_anuncia() {
    let que_anuncia = |n: usize| {
        let comeco = format!("<</Line#61rized 1/#4C % nota\n {n:07}/H[1 1]/O 3/E 1/N 1/T 1>>");
        Pdf::novo(&[(9, &comeco), (1, "<</Type/Catalog/Pages 2 0 R>>"), (2, "<</Type/Pages/Count 1/Kids[3 0 R]>>"), (3, "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>")], "").bytes
    };
    let fim = que_anuncia(0).len();
    // Com um espaço a mais, o tamanho passaria a ser `fim + 1`.
    for (n, certo) in [(fim, true), (fim + 1, false), (fim + 2, true)] {
        let b = [&que_anuncia(n)[..], b" "].concat();
        assert_eq!(so_assinaturas(&b, "", fim, &Documento::abrir(&b, "", false).unwrap(), &[]), certo, "{n}");
    }
}

/// Dois objetos com o mesmo número no mesmo pacote: há leitores que mostram o último, e os que mostram o que o índice diz.
#[test]
fn o_pacote_com_dois_de_cada() {
    let mut b = b"%PDF-1.7\n".to_vec();
    let mut onde = vec![0u32; 7];
    let (um, outro) = ("[4 0 R] ", "[5 0 R] ");
    let numeros = format!("6 0 6 {} ", um.len());
    let pacote = format!("<</Type/ObjStm/N 2/First {}/Length {}>>\nstream\n{numeros}{um}{outro}\nendstream", numeros.len(), numeros.len() + um.len() + outro.len());
    let objetos = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Count 1/Kids[3 0 R]>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 6 0 R>>", &pacote, &desenho("", "R$ 1000")];
    for (i, o) in objetos.iter().enumerate() {
        onde[i + 1] = b.len() as u32;
        b.extend(format!("{} 0 obj\n{o}\nendobj\n", i + 1).bytes());
    }
    let indice = |b: &mut Vec<u8>, numero: usize, ordem: u16, antes: &str| {
        let aqui = b.len();
        let mut linhas = Vec::new();
        for n in 1..6 {
            linhas.extend([&[1][..], &onde[n].to_be_bytes(), &[0, 0]].concat());
        }
        linhas.extend([&[2][..], &4u32.to_be_bytes(), &ordem.to_be_bytes()].concat());
        b.extend(format!("{numero} 0 obj\n<</Type/XRef/Root 1 0 R/Size 9/W[1 4 2]/Index[1 6]{antes}/Length {}>>\nstream\n", linhas.len()).bytes());
        b.extend(linhas);
        b.extend(format!("\nendstream\nendobj\nstartxref\n{aqui}\n%%EOF\n").bytes());
        aqui
    };
    let primeiro = indice(&mut b, 7, 0, "");
    let fim = b.len();
    for (ordem, certo) in [(0, true), (1, false)] {
        let mut b = b.clone();
        indice(&mut b, 8, ordem, &format!("/Prev {primeiro}"));
        assert_eq!(so_assinaturas(&b, "", fim, &Documento::abrir(&b, "", false).unwrap(), &[]), certo, "{ordem}");
    }
}
