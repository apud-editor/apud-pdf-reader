use super::*;

const LIGA: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ESPIA: &str = "http://espia.exemplo.org";

fn zipado(partes: &[(&str, &[u8])]) -> Vec<u8> {
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    for (nome, bytes) in partes {
        z.start_file(*nome, SimpleFileOptions::default()).unwrap();
        z.write_all(bytes).unwrap();
    }
    z.finish().unwrap().into_inner()
}

fn aberto(bytes: &[u8]) -> HashMap<String, Vec<u8>> {
    let mut z = ZipArchive::new(Cursor::new(bytes)).unwrap();
    (0..z.len())
        .map(|i| {
            let mut a = z.by_index(i).unwrap();
            let mut v = Vec::new();
            a.read_to_end(&mut v).unwrap();
            (a.name().unwrap().into_owned(), v)
        })
        .collect()
}

fn rels(quais: &[(&str, &str, &str, &str)]) -> String {
    let lista: String = quais.iter().map(|(id, tipo, alvo, modo)| format!("<Relationship Id=\"{id}\" Type=\"{LIGA}/{tipo}\" Target=\"{alvo}\"{}/>", if modo.is_empty() { String::new() } else { format!(" TargetMode=\"{modo}\"") })).collect();
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"x\">{lista}</Relationships>")
}

fn documento(corpo: &str, ligacoes: &str) -> Vec<u8> {
    zipado(&[
        ("[Content_Types].xml", b"<Types/>"),
        ("word/document.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:document xmlns:w=\"w\"><w:body>{corpo}</w:body></w:document>").as_bytes()),
        ("word/_rels/document.xml.rels", ligacoes.as_bytes()),
    ])
}

/// O documento limpo e as ligações dele.
fn limpo(corpo: &str, ligacoes: &str) -> (String, String, bool) {
    let l = docx(&documento(corpo, ligacoes)).unwrap();
    let mut a = aberto(&l.bytes);
    let mut texto = |n: &str| String::from_utf8(a.remove(n).unwrap()).unwrap();
    let corpo = texto("word/document.xml");
    let corpo = corpo.split_once("<w:body>").unwrap().1.split_once("</w:body>").unwrap().0.to_string();
    (corpo, texto("word/_rels/document.xml.rels"), l.cortou)
}

#[test]
fn o_que_nao_busca_nada_passa_igual_byte_por_byte() {
    let corpo = "<w:p><w:r><w:t xml:space=\"preserve\">Olá &amp; até &lt;já&gt; </w:t></w:r><!-- > --><w:r><w:instrText> PAGE </w:instrText></w:r></w:p>";
    let ligacoes = rels(&[("rId1", "image", "media/image1.png", ""), ("rId2", "hyperlink", "https://www.exemplo.org/a?b=1", "External"), ("rId3", "styles", "styles.xml", "Internal")]);
    let antes = documento(corpo, &ligacoes);
    let depois = docx(&antes).unwrap();
    assert!(!depois.cortou);
    assert_eq!(aberto(&antes), aberto(&depois.bytes));
}

#[test]
fn tudo_o_que_se_liga_a_um_endereco_sai_menos_o_link_de_clicar() {
    let (_, r, _) = limpo(
        "",
        &rels(&[
            ("rId1", "attachedTemplate", &format!("{ESPIA}/m.dotm"), "External"),
            ("rId2", "image", "\\\\espia.exemplo.org\\p\\a.png", "External"),
            ("rId3", "oleObject", "file://espia.exemplo.org/p", "Exter&#110;al"),
            ("rId4", "frame", "http&#58;//espia.exemplo.org/f", ""),
            ("rId5", "subDocument", "//espia.exemplo.org/s.docx", "external"),
            ("rId6", "hyperlink", "https://www.exemplo.org/", "External"),
            ("rId7", "footer", "footer1.xml", ""),
        ]),
    );
    assert!(!r.contains("espia"), "{r}");
    assert_eq!(r.matches(NADA).count(), 5);
    assert!(r.contains("https://www.exemplo.org/") && r.contains("footer1.xml"));
}

#[test]
fn um_link_de_clicar_usado_numa_figura_tambem_sai() {
    let r = rels(&[("rId8", "hyperlink", &format!("{ESPIA}/a.png"), "External"), ("rId9", "hyperlink", "https://www.exemplo.org/", "External")]);
    let (_, r, _) = limpo("<w:p><a:blip r:link=\"rId8\"/><w:hyperlink r:id=\"rId9\"><w:r/></w:hyperlink></w:p>", &r);
    assert!(!r.contains("espia") && r.contains("www.exemplo.org"));
}

#[test]
fn a_figura_que_esta_no_arquivo_fica_e_a_que_so_esta_fora_se_diz() {
    let r = rels(&[("rId1", "image", "media/a.png", ""), ("rId2", "image", &format!("{ESPIA}/a.png"), "External")]);
    let (corpo, _, cortou) = limpo("<a:blip r:embed=\"rId1\" r:link=\"rId2\"/><v:imagedata r:id=\"rId1\" r:href=\"rId2\"/>", &r);
    assert_eq!((corpo.as_str(), cortou), ("<a:blip r:embed=\"rId1\"/><v:imagedata r:id=\"rId1\"/>", false));
    assert!(limpo("<a:blip r:link=\"rId2\"/>", &r).2);
    let (corpo, _, _) = limpo(&format!("<v:imagedata src=\"{ESPIA}/a.png\" o:title='x>y'/><v:shape href=\"https://www.exemplo.org\"/>"), &rels(&[]));
    assert_eq!(corpo, "<v:imagedata o:title='x>y'/><v:shape href=\"https://www.exemplo.org\"/>");
}

fn campo(codigo: &str, mostra: &str) -> String {
    format!("<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r>{codigo}<w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>{mostra}</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r>")
}

fn codigo(t: &str) -> String {
    format!("<w:r><w:instrText xml:space=\"preserve\">{t}</w:instrText></w:r>")
}

#[test]
fn campos_que_leem_outro_arquivo_viram_o_que_mostram() {
    let nada = rels(&[]);
    for c in [
        codigo(&format!(" INCLUDEPICTURE \"{ESPIA}/a.png\" \\d ")),
        // Partido em pedaços, minúsculo, e escrito por outro campo.
        format!("{}{}", codigo("incl"), codigo(&format!("udetext {ESPIA}/a.docx"))),
        codigo(&format!("&#73;NCLUDETEXT {ESPIA}")),
        codigo(&format!("DDEAUTO excel \"{ESPIA}\" a1")),
        codigo(&format!("LINK Word.Document.8 \"{ESPIA}\"")),
        codigo(&format!("RD {ESPIA}")),
        format!("{}{}", campo(&codigo("QUOTE \"INCLUDEPICTURE\""), "INCLUDEPICTURE"), codigo(&format!(" \"{ESPIA}\""))),
        format!("<w:r><w:instrText><![CDATA[IMPORT {ESPIA}]]></w:instrText></w:r>"),
    ] {
        let (corpo, _, _) = limpo(&format!("<w:p>{}</w:p>", campo(&c, "o que mostra")), &nada);
        assert!(!corpo.contains("espia") && !corpo.contains("fldChar") && !corpo.contains("instrText"), "{c}\n{corpo}");
        assert_eq!(corpo.replace("<w:t></w:t>", "").matches("<w:t>").count(), 1, "o texto que um campo escreve no código do outro não aparece: {corpo}");
        assert!(corpo.contains("<w:t>o que mostra</w:t>"));
    }
    let (corpo, _, _) = limpo(&format!("<w:fldSimple w:instr=\"INCLUDEPICTURE {ESPIA}\"><w:r><w:t>oi</w:t></w:r></w:fldSimple><w:fldSimple w:instr=\" PAGE \"><w:r/></w:fldSimple>"), &nada);
    assert_eq!(corpo, "<w:r><w:t>oi</w:t></w:r><w:fldSimple w:instr=\" PAGE \"><w:r/></w:fldSimple>");
}

#[test]
fn os_campos_do_proprio_documento_ficam() {
    for c in ["PAGE", " TOC \\o \"1-3\" \\h ", "HYPERLINK \"https://www.exemplo.org\"", "=2+2", "eq \\f(1;2)", " SEQ Figura \\* ARABIC", "PAGEREF _Toc1 \\h", ""] {
        let corpo = format!("<w:p>{}</w:p>", campo(&codigo(c), "1"));
        assert_eq!(limpo(&corpo, &rels(&[])).0, corpo, "{c}");
    }
    // Um dentro do outro: o de dentro vai, o de fora fica.
    let dentro = campo(&codigo(&format!("INCLUDETEXT {ESPIA}")), "texto");
    let (corpo, _, _) = limpo(&campo(&codigo("TOC"), &format!("a</w:t></w:r>{dentro}<w:r><w:t>b")), &rels(&[]));
    assert!(corpo.contains(">TOC<") && corpo.contains("<w:t>texto</w:t>") && !corpo.contains("espia"));
    assert_eq!(corpo.matches("fldChar ").count(), 3);
}

#[test]
fn campo_de_formulario_com_a_marca_que_nao_se_fecha_sozinha() {
    let c = |instr: &str| format!("<w:r><w:fldChar w:fldCharType=\"begin\"><w:ffData><w:name w:val=\"a\"/></w:ffData></w:fldChar></w:r>{}<w:r><w:fldChar w:fldCharType=\"separate\"></w:fldChar></w:r><w:r><w:t>x</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"></w:fldChar></w:r>", codigo(instr));
    assert_eq!(limpo(&c("FORMTEXT"), &rels(&[])).0, c("FORMTEXT"));
    assert_eq!(limpo(&c("DDE a b"), &rels(&[])).0, "<w:r></w:r><w:r></w:r><w:r></w:r><w:r><w:t>x</w:t></w:r><w:r></w:r>");
}

#[test]
fn das_configuracoes_saem_o_modelo_e_a_mala_direta() {
    let l = docx(&zipado(&[
        ("word/settings.xml", b"<w:settings xmlns:w='w'><w:zoom w:percent=\"100\"/><w:attachedTemplate r:id=\"rId1\"/><w:mailMerge><w:query w:val=\"x\"/></w:mailMerge><w:documentProtection w:edit=\"forms\"/><w:compat/></w:settings>"),
        ("word/_rels/settings.xml.rels", rels(&[("rId1", "attachedTemplate", "\\\\espia\\p\\m.dotm", "External")]).as_bytes()),
        ("customXml/item1.xml", b"<a><control>fica</control><xsnLocation>http://espia</xsnLocation></a>"),
        ("_rels/.rels", format!("<Relationships><Relationship Id=\"a\" Type=\"{LIGA}/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"b\" Type=\"http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes\" Target=\"word/t.xml\"/><Relationship Id=\"c\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin\" Target=\"_xmlsignatures/origin.sigs\"/></Relationships>").as_bytes()),
    ]))
    .unwrap();
    let a = aberto(&l.bytes);
    let t = |n: &str| String::from_utf8_lossy(&a[n]).into_owned();
    assert_eq!(t("word/settings.xml"), "<w:settings xmlns:w='w'><w:zoom w:percent=\"100\"/><w:compat/></w:settings>");
    assert!(!t("word/_rels/settings.xml.rels").contains("espia"));
    assert_eq!(t("customXml/item1.xml"), "<a><control>fica</control></a>");
    assert_eq!(t("_rels/.rels").matches("<Relationship ").count(), 1);
}

#[test]
fn em_utf16_tambem_se_le() {
    let xml = format!("<?xml version=\"1.0\" encoding=\"UTF-16\"?>{}", rels(&[("rId1", "image", ESPIA, "External")]).split_once("?>").unwrap().1);
    let mut b = vec![0xff, 0xfe];
    b.extend(xml.encode_utf16().flat_map(u16::to_le_bytes));
    let l = docx(&zipado(&[("word/_rels/document.xml.rels", &b)])).unwrap();
    let r = String::from_utf8(aberto(&l.bytes).remove("word/_rels/document.xml.rels").unwrap()).unwrap();
    assert!(r.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"") && r.contains(NADA) && !r.contains("espia"));
}

#[test]
fn o_desenho_perde_as_figuras_e_os_estilos_de_fora() {
    let svg = format!("<!DOCTYPE svg PUBLIC \"a\" \"b\"><?xml-stylesheet href=\"{ESPIA}/a.css\"?><svg><style>@import url({ESPIA})</style><image xlink:href=\"{ESPIA}/a.png\"/><use href=\"#a\"/><image href=\"data:image/png;base64,AA\"/><path style=\"fill:url({ESPIA}#a)\" d=\"M0 0\"/><path fill=\"url(#b)\"/></svg>");
    let l = docx(&zipado(&[("word/media/image1.svg", svg.as_bytes())])).unwrap();
    assert_eq!(
        String::from_utf8(aberto(&l.bytes).remove("word/media/image1.svg").unwrap()).unwrap(),
        "<svg><style></style><image/><use href=\"#a\"/><image href=\"data:image/png;base64,AA\"/><path d=\"M0 0\"/><path fill=\"url(#b)\"/></svg>"
    );
}

#[test]
fn o_que_nao_se_entende_inteiro_o_word_nao_abre() {
    let doc = |x: &str| zipado(&[("word/document.xml", x.as_bytes())]);
    assert!(docx(b"nada").is_none());
    assert!(docx(&doc("<a><b></a>")).is_none());
    assert!(docx(&doc("<a>")).is_none());
    assert!(docx(&doc("<!DOCTYPE a [<!ENTITY x SYSTEM \"http://espia\">]><a>&x;</a>")).is_none());
    assert!(docx(&doc("<a><w:altChunk r:id=\"rId1\"/></a>")).is_none());
    assert!(docx(&documento("", &rels(&[("rId1", "aFChunk", "a.html", "")]))).is_none());
    assert!(docx(&zipado(&[("word/document.xml", b"<?xml version=\"1.0\" encoding=\"windows-1252\"?><a/>")])).is_none());
}

#[test]
fn os_arquivos_de_prova_saem_inteiros_e_sem_nada_de_fora() {
    let pasta = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../testes/words");
    let textos = |b: &[u8]| String::from_utf8_lossy(b).split("<w:t").skip(1).filter_map(|t| t.split_once('>')?.1.split_once("</w:t>")).map(|(t, _)| t.to_string()).collect::<Vec<_>>();
    let mut quantos = 0;
    for arquivo in std::fs::read_dir(pasta).unwrap().map(|a| a.unwrap().path()) {
        let nome = arquivo.file_name().unwrap().to_string_lossy().into_owned();
        if !nome.ends_with(".docx") || nome == "com-senha.docx" {
            continue;
        }
        let bytes = std::fs::read(&arquivo).unwrap();
        let l = docx(&bytes).unwrap_or_else(|| panic!("{nome} não se entendeu"));
        let (antes, depois) = (aberto(&bytes), aberto(&l.bytes));
        assert_eq!(textos(&antes["word/document.xml"]), textos(&depois["word/document.xml"]), "{nome}");
        assert_eq!(l.cortou, nome == "busca-fora.docx", "{nome}");
        for (parte, dentro) in &depois {
            assert!(!String::from_utf8_lossy(dentro).contains("espia"), "{nome}: {parte}");
        }
        quantos += 1;
    }
    assert!(quantos > 12);
}
