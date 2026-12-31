//! Uma letra trocada no nome de um campo faz sumir o que ele traz: o valor de um formulário, um link, um anexo, uma figura. O
//! arquivo continua bem escrito, e nenhum leitor reclama. Aqui se sabe que campos cada coisa pode ter: quando só um cabe no
//! lugar do nome que não existe, ele volta; quando cabe mais de um, a tela diz que algo pode faltar.

use super::exigido::{quase, COMUNS, PARECIDOS};
use super::fora::Fora;
use super::mapa::{e_do_tipo, Mapa};
use crate::cobrir::desenho::{comandos, Valor};
use lopdf::{Dictionary, Object};
use std::collections::{BTreeMap, BTreeSet};

/// O nome de um campo, e o que cabe nele: `t`exto, `@` data, `n`ome, tipo de campo (`f`), número (`#`, ou `0` se só vai até 2), `b` sim ou não, `l`ista,
/// `c`or, `d`icionário, `s` fluxo, `a`ção, a`p`arência, assinatura (`v`), `e` anexos, `g` página. Com `!`, ele não pode faltar.
type Campo = (&'static str, &'static str);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Que {
    Catalogo,
    Pagina,
    Formulario,
    Anotacao,
    /// As cores e a legenda de um campo.
    Aspecto,
    Borda,
    Acao,
    Acoes,
    Nomes,
    /// Uma árvore de nomes, com o que ela guarda.
    Destinos,
    /// Os destinos dos PDFs antigos, cada um com o seu nome.
    Antigos,
    Destino,
    Anexos,
    Programas,
    Rotulos,
    Rotulo,
    Janela,
    Final,
    Trava,
    Cifra,
    Sumario,
    Arquivo,
    Fluxos,
    Sobre,
    Camadas,
    Arranjo,
    Camada,
    Recursos,
    /// Listas em que quem fez o PDF escolhe os nomes.
    Figuras,
    Letras,
    Jeitos,
    Cores,
    Marcas,
    Aparencias,
    Aparencia,
    Figura,
    Parametros,
    Letra,
    Descritor,
    Jeito,
    Cor,
}

const CATALOGO: &[Campo] = &[
    ("Type", "n"), ("Version", "n"), ("Extensions", "d"), ("Pages", "!d"), ("PageLabels", "d"), ("Names", "d"), ("Dests", "d"), ("ViewerPreferences", "d"), ("PageLayout", "n"), ("PageMode", "n"), ("Outlines", "d"), ("Threads", "l"), ("OpenAction", "la"), ("AA", "d"), ("URI", "d"), ("AcroForm", "d"),
    ("Metadata", "s"), ("StructTreeRoot", "d"), ("MarkInfo", "d"), ("Lang", "t"), ("SpiderInfo", "d"), ("OutputIntents", "l"), ("PieceInfo", "d"), ("OCProperties", "d"), ("Perms", "d"), ("Legal", "d"), ("Requirements", "l"), ("Collection", "d"), ("NeedsRendering", "b"), ("DSS", "d"), ("AF", "ld"), ("DPartRoot", "d"),
];
const PAGINA: &[Campo] = &[
    ("Type", "n"), ("Parent", "d"), ("LastModified", "@"), ("Resources", "d"), ("MediaBox", "l"), ("CropBox", "l"), ("BleedBox", "l"), ("TrimBox", "l"), ("ArtBox", "l"), ("BoxColorInfo", "d"), ("Contents", "sl"), ("Rotate", "#"), ("Group", "d"), ("Thumb", "s"), ("B", "l"), ("Dur", "#"), ("Trans", "d"), ("Annots", "l"),
    ("AA", "d"), ("Metadata", "s"), ("PieceInfo", "d"), ("StructParents", "#"), ("ID", "t"), ("PZ", "#"), ("SeparationInfo", "d"), ("Tabs", "n"), ("TemplateInstantiated", "n"), ("PresSteps", "d"), ("UserUnit", "#"), ("VP", "l"), ("AF", "ld"), ("OutputIntents", "l"), ("DPart", "d"), ("Kids", "l"), ("Count", "#"),
];
const FORMULARIO: &[Campo] = &[("Fields", "!l"), ("NeedAppearances", "b"), ("SigFlags", "#"), ("CO", "l"), ("DR", "d"), ("DA", "t"), ("Q", "0"), ("XFA", "sl")];
/// As anotações e os campos do formulário, que muitas vezes são a mesma coisa.
const ANOTACAO: &[Campo] = &[
    ("Type", "n"), ("Subtype", "!n"), ("Rect", "!l"), ("Contents", "t"), ("P", "g"), ("NM", "t"), ("M", "@"), ("F", "#"), ("AP", "p"), ("AS", "n"), ("Border", "l"), ("C", "c"), ("StructParent", "#"), ("OC", "d"), ("AF", "ld"), ("ca", "#"), ("CA", "#"), ("BM", "nl"), ("Lang", "t"), ("Dest", "ltn"), ("A", "a"), ("AA", "d"),
    ("H", "n"), ("PA", "a"), ("QuadPoints", "l"), ("BS", "d"), ("BE", "d"), ("FT", "f"), ("Parent", "d"), ("Kids", "l"), ("T", "t"), ("TU", "t"), ("TM", "t"), ("Ff", "#"), ("V", "tnflv"), ("DV", "tnfl"), ("DA", "t"), ("DR", "d"), ("Q", "0"), ("DS", "t"), ("RV", "ts"), ("Opt", "l"), ("MaxLen", "#"), ("TI", "#"), ("I", "l"),
    ("MK", "d"), ("FS", "td"), ("Popup", "d"), ("Open", "b"), ("Name", "n"), ("State", "t"), ("StateModel", "t"), ("IT", "n"), ("IC", "c"), ("L", "l"), ("LE", "nl"), ("LL", "#"), ("LLE", "#"), ("LLO", "#"), ("Cap", "b"), ("CP", "n"), ("CO", "l"), ("CL", "l"), ("RD", "l"), ("RO", "s"), ("RC", "ts"), ("Subj", "t"),
    ("CreationDate", "@"), ("IRT", "d"), ("RT", "n"), ("ExData", "d"), ("Vertices", "l"), ("InkList", "l"), ("Path", "l"), ("Sy", "n"), ("OverlayText", "t"), ("Repeat", "b"), ("Measure", "d"), ("Lock", "d"), ("SV", "d"), ("Movie", "d"), ("Sound", "s"), ("RichMediaContent", "d"), ("RichMediaSettings", "d"), ("MCID", "#"),
    ("FixedPrint", "d"), ("Rotate", "#"), ("Rotation", "#"), ("PMD", "d"),
];
const ASPECTO: &[Campo] = &[("R", "#"), ("BC", "c"), ("BG", "c"), ("CA", "t"), ("RC", "t"), ("AC", "t"), ("I", "s"), ("RI", "s"), ("IX", "s"), ("IF", "d"), ("TP", "#")];
const BORDA: &[Campo] = &[("Type", "n"), ("W", "#"), ("S", "n"), ("D", "l"), ("I", "#")];
const ACAO: &[Campo] = &[
    ("Type", "n"), ("S", "!n"), ("Next", "ald"), ("D", "!ltn"), ("SD", "l"), ("NewWindow", "b"), ("F", "td"), ("Win", "d"), ("Mac", "d"), ("Unix", "d"), ("URI", "!t"), ("IsMap", "b"), ("N", "!n"), ("JS", "!ts"), ("Fields", "l"), ("Flags", "#"), ("H", "b"), ("T", "tdl"), ("B", "l"), ("OP", "#"), ("AN", "d"), ("R", "d"),
    ("State", "l"), ("PreserveRB", "b"), ("Sound", "s"), ("Volume", "#"), ("Synchronous", "b"), ("Repeat", "b"), ("Mix", "b"), ("Annotation", "d"), ("Operation", "n"), ("CharSet", "n"), ("TA", "d"), ("TI", "#"), ("TV", "d"), ("V", "d"), ("CMD", "d"), ("Trans", "d"), ("Dp", "d"),
];
const NOMES: &[Campo] = &[("Dests", "d"), ("AP", "d"), ("JavaScript", "d"), ("Pages", "d"), ("Templates", "d"), ("IDS", "d"), ("URLS", "d"), ("EmbeddedFiles", "d"), ("AlternatePresentations", "d"), ("Renditions", "d")];
const ARVORE: &[Campo] = &[("Kids", "l"), ("Names", "l"), ("Nums", "l"), ("Limits", "l")];
const SUMARIO: &[Campo] = &[("Type", "n"), ("Title", "t"), ("Parent", "d"), ("Prev", "d"), ("Next", "d"), ("First", "d"), ("Last", "d"), ("Count", "#"), ("Dest", "ltn"), ("A", "a"), ("SE", "d"), ("C", "c"), ("F", "#")];
const ARQUIVO: &[Campo] = &[
    ("Type", "n"), ("FS", "n"), ("F", "!t"), ("UF", "t"), ("DOS", "t"), ("Mac", "t"), ("Unix", "t"), ("ID", "l"), ("V", "b"), ("EF", "e"), ("RF", "d"), ("Desc", "t"), ("CI", "d"), ("Thumb", "s"), ("AFRelationship", "n"), ("EP", "d"), ("Subtype", "n"),
];
const FLUXOS: &[Campo] = &[("F", "!s"), ("UF", "s"), ("DOS", "s"), ("Mac", "s"), ("Unix", "s")];
const SOBRE: &[Campo] = &[("Title", "t"), ("Author", "t"), ("Subject", "t"), ("Keywords", "t"), ("Creator", "t"), ("Producer", "t"), ("CreationDate", "t"), ("ModDate", "t"), ("Trapped", "n")];
const ROTULO: &[Campo] = &[("Type", "n"), ("S", "!n"), ("P", "t"), ("St", "#")];
const JANELA: &[Campo] = &[
    ("HideToolbar", "b"), ("HideMenubar", "b"), ("HideWindowUI", "b"), ("FitWindow", "b"), ("CenterWindow", "b"), ("DisplayDocTitle", "b"), ("NonFullScreenPageMode", "n"), ("Direction", "n"), ("ViewArea", "n"), ("ViewClip", "n"), ("PrintArea", "n"), ("PrintClip", "n"), ("PrintScaling", "n"), ("Duplex", "n"),
    ("PickTrayByPDFSize", "b"), ("PrintPageRange", "l"), ("NumCopies", "#"), ("Enforce", "l"),
];
/// O que se escreve no fim do arquivo, que nos PDFs novos é também o começo de um índice apertado.
const FINAL: &[Campo] = &[
    ("Size", "!#"), ("Prev", "#"), ("Root", "!d"), ("Encrypt", "d"), ("Info", "d"), ("ID", "l"), ("XRefStm", "#"), ("Type", "n"), ("W", "l"), ("Index", "l"), ("Filter", "nl"), ("DecodeParms", "dl"), ("Length", "#"),
];
const TRAVA: &[Campo] = &[
    ("Filter", "!n"), ("SubFilter", "n"), ("V", "!#"), ("R", "!#"), ("Length", "#"), ("O", "!t"), ("U", "!t"), ("OE", "t"), ("UE", "t"), ("P", "!#"), ("Perms", "t"), ("CF", "d"), ("StmF", "n"), ("StrF", "n"), ("EFF", "n"), ("EncryptMetadata", "b"), ("Recipients", "l"),
];
const CIFRA: &[Campo] = &[("Type", "n"), ("CFM", "!n"), ("AuthEvent", "n"), ("Length", "#"), ("Recipients", "l"), ("EncryptMetadata", "b")];
const DESTINO: &[Campo] = &[("D", "!l"), ("SD", "l"), ("S", "n")];
const CAMADAS: &[Campo] = &[("OCGs", "!l"), ("D", "!d"), ("Configs", "l")];
const ARRANJO: &[Campo] = &[("Name", "t"), ("Creator", "t"), ("BaseState", "n"), ("ON", "l"), ("OFF", "l"), ("Intent", "nl"), ("AS", "l"), ("Order", "l"), ("ListMode", "n"), ("RBGroups", "l"), ("Locked", "l")];
const CAMADA: &[Campo] = &[("Type", "!n"), ("Name", "t"), ("Intent", "nl"), ("Usage", "d"), ("OCGs", "ld"), ("P", "n"), ("VE", "l")];
const RECURSOS: &[Campo] = &[("ExtGState", "d"), ("ColorSpace", "d"), ("Pattern", "d"), ("Shading", "d"), ("XObject", "d"), ("Font", "d"), ("ProcSet", "l"), ("ProcSets", "l"), ("Properties", "d")];
const APARENCIAS: &[Campo] = &[("N", "!sd"), ("R", "sd"), ("D", "sd")];
const APARENCIA: &[Campo] = &[
    ("Type", "n"), ("Subtype", "n"), ("FormType", "#"), ("BBox", "!l"), ("Matrix", "l"), ("Resources", "d"), ("Group", "d"), ("Ref", "d"), ("Metadata", "s"), ("PieceInfo", "d"), ("LastModified", "@"), ("StructParent", "#"), ("StructParents", "#"), ("OPI", "d"), ("OC", "d"), ("Name", "n"), ("Length", "#"), ("Filter", "nl"),
    ("DecodeParms", "dl"), ("PatternType", "#"), ("PaintType", "#"), ("TilingType", "#"), ("XStep", "#"), ("YStep", "#"), ("DL", "#"),
];
const FIGURA: &[Campo] = &[
    ("Type", "n"), ("Subtype", "!n"), ("Width", "!#"), ("Height", "!#"), ("ColorSpace", "nl"), ("BitsPerComponent", "#"), ("Intent", "n"), ("ImageMask", "b"), ("Mask", "sl"), ("Decode", "l"), ("Interpolate", "b"), ("Alternates", "l"), ("SMask", "s"), ("SMaskInData", "#"), ("Name", "n"), ("StructParent", "#"), ("ID", "t"),
    ("OPI", "d"), ("Metadata", "s"), ("OC", "d"), ("Length", "#"), ("Filter", "nl"), ("DecodeParms", "dl"), ("Matte", "l"), ("DL", "#"), ("Measure", "d"), ("PtData", "d"),
];
const PARAMETROS: &[Campo] = &[
    ("Type", "n"), ("Name", "n"), ("Predictor", "#"), ("Colors", "#"), ("BitsPerComponent", "#"), ("Columns", "#"), ("EarlyChange", "#"), ("K", "#"), ("EndOfLine", "b"), ("EncodedByteAlign", "b"), ("Rows", "#"), ("EndOfBlock", "b"), ("BlackIs1", "b"), ("DamagedRowsBeforeError", "#"), ("JBIG2Globals", "s"),
    ("ColorTransform", "#"),
];
const LETRA: &[Campo] = &[
    ("Type", "n"), ("Subtype", "!n"), ("Name", "n"), ("BaseFont", "!n"), ("FirstChar", "#"), ("LastChar", "#"), ("Widths", "l"), ("FontDescriptor", "d"), ("Encoding", "nds"), ("ToUnicode", "sn"), ("DescendantFonts", "l"), ("CIDSystemInfo", "d"), ("DW", "#"), ("W", "l"), ("DW2", "l"), ("W2", "l"), ("CIDToGIDMap", "sn"),
    ("FontBBox", "l"), ("FontMatrix", "l"), ("CharProcs", "d"), ("Resources", "d"),
];
const DESCRITOR: &[Campo] = &[
    ("Type", "n"), ("FontName", "n"), ("FontFamily", "t"), ("FontStretch", "n"), ("FontWeight", "#"), ("Flags", "#"), ("FontBBox", "l"), ("ItalicAngle", "#"), ("Ascent", "#"), ("Descent", "#"), ("Leading", "#"), ("CapHeight", "#"), ("XHeight", "#"), ("StemV", "#"), ("StemH", "#"), ("AvgWidth", "#"), ("MaxWidth", "#"), ("MxWidth", "#"),
    ("MissingWidth", "#"), ("FontFile", "s"), ("FontFile2", "s"), ("FontFile3", "s"), ("CharSet", "t"), ("Style", "d"), ("Lang", "n"), ("FD", "d"), ("CIDSet", "s"),
];
const JEITO: &[Campo] = &[
    ("Type", "n"), ("LW", "#"), ("LC", "0"), ("LJ", "0"), ("ML", "#"), ("D", "l"), ("RI", "n"), ("OP", "b"), ("op", "b"), ("OPM", "#"), ("Font", "l"), ("BG", "ds"), ("BG2", "dsn"), ("UCR", "ds"), ("UCR2", "dsn"), ("TR", "dsnl"), ("TR2", "dsnl"), ("HT", "dsn"), ("FL", "#"), ("SM", "#"), ("SA", "b"), ("BM", "nl"),
    ("SMask", "dn"), ("CA", "#"), ("ca", "#"), ("AIS", "b"), ("TK", "b"), ("UseBlackPtComp", "n"), ("HTO", "l"), ("Name", "n"),
];

const ACOES: &[&str] = &["GoTo", "GoToR", "GoToE", "GoToDp", "Launch", "Thread", "URI", "Sound", "Movie", "Hide", "Named", "SubmitForm", "ResetForm", "ImportData", "JavaScript", "SetOCGState", "Rendition", "Trans", "GoTo3DView", "RichMediaExecute"];
const ANOTACOES: &[&str] = &[
    "Text", "Link", "FreeText", "Line", "Square", "Circle", "Polygon", "PolyLine", "Highlight", "Underline", "Squiggly", "StrikeOut", "Stamp", "Caret", "Ink", "Popup", "FileAttachment", "Sound", "Movie", "Widget", "Screen", "PrinterMark", "TrapNet", "Watermark", "3D", "Redact", "Projection", "RichMedia",
];
const CORES: &[&str] = &["DeviceGray", "DeviceRGB", "DeviceCMYK", "ICCBased", "Indexed", "Separation", "DeviceN", "CalRGB", "CalGray", "CalCMYK", "Lab", "Pattern"];
const LETRAS: &[&str] = &["Type0", "Type1", "MMType1", "Type3", "TrueType", "CIDFontType0", "CIDFontType2"];

impl Que {
    fn campos(self) -> &'static [Campo] {
        match self {
            Que::Catalogo => CATALOGO,
            Que::Pagina => PAGINA,
            Que::Formulario => FORMULARIO,
            Que::Anotacao => ANOTACAO,
            Que::Aspecto => ASPECTO,
            Que::Borda => BORDA,
            Que::Acao => ACAO,
            Que::Nomes => NOMES,
            Que::Destinos | Que::Anexos | Que::Programas | Que::Rotulos => ARVORE,
            Que::Destino => DESTINO,
            Que::Rotulo => ROTULO,
            Que::Janela => JANELA,
            Que::Final => FINAL,
            Que::Trava => TRAVA,
            Que::Cifra => CIFRA,
            Que::Sumario => SUMARIO,
            Que::Arquivo => ARQUIVO,
            Que::Fluxos => FLUXOS,
            Que::Sobre => SOBRE,
            Que::Camadas => CAMADAS,
            Que::Arranjo => ARRANJO,
            Que::Camada => CAMADA,
            Que::Recursos => RECURSOS,
            Que::Aparencias => APARENCIAS,
            Que::Aparencia => APARENCIA,
            Que::Figura => FIGURA,
            Que::Parametros => PARAMETROS,
            Que::Letra => LETRA,
            Que::Descritor => DESCRITOR,
            Que::Jeito => JEITO,
            Que::Figuras | Que::Letras | Que::Jeitos | Que::Cores | Que::Marcas | Que::Acoes | Que::Antigos | Que::Cor => &[],
        }
    }

    /// O campo que diz o tipo, e os tipos que há.
    fn tipos(self) -> &'static [(&'static str, &'static [&'static str])] {
        match self {
            Que::Anotacao => &[("Subtype", ANOTACOES), ("FT", &["Btn", "Tx", "Ch", "Sig"])],
            Que::Acao => &[("S", ACOES)],
            Que::Figura => &[("Subtype", &["Image"]), ("ColorSpace", CORES)],
            Que::Aparencia => &[("Subtype", &["Form"])],
            Que::Letra => &[("Subtype", LETRAS)],
            Que::Camada => &[("Type", &["OCG", "OCMD"])],
            Que::Trava => &[("Filter", &["Standard"])],
            Que::Cifra => &[("CFM", &["None", "V2", "AESV2", "AESV3"])],
            Que::Sobre => &[("Trapped", &["True", "False", "Unknown"])],
            Que::Rotulo => &[("S", &["D", "R", "r", "A", "a"])],
            Que::Catalogo => &[("PageMode", &["UseNone", "UseOutlines", "UseThumbs", "FullScreen", "UseOC", "UseAttachments"]), ("PageLayout", &["SinglePage", "OneColumn", "TwoColumnLeft", "TwoColumnRight", "TwoPageLeft", "TwoPageRight"])],
            _ => &[],
        }
    }

    fn filho(self, chave: &[u8]) -> Option<Que> {
        Some(match (self, chave) {
            (Que::Catalogo, b"AcroForm") => Que::Formulario,
            (Que::Catalogo, b"Names") => Que::Nomes,
            (Que::Catalogo, b"Outlines") | (Que::Sumario, b"First" | b"Next" | b"Last") => Que::Sumario,
            (Que::Catalogo, b"OpenAction") | (Que::Anotacao | Que::Sumario, b"A" | b"PA") | (Que::Acao, b"Next") | (Que::Acoes, _) => Que::Acao,
            (Que::Catalogo | Que::Pagina | Que::Anotacao, b"AA") => Que::Acoes,
            (Que::Catalogo, b"PageLabels") => Que::Rotulos,
            (Que::Rotulos, b"Nums") => Que::Rotulo,
            (Que::Catalogo, b"ViewerPreferences") => Que::Janela,
            (Que::Catalogo, b"Dests") => Que::Antigos,
            (Que::Antigos, _) | (Que::Destinos, b"Names") | (Que::Destino, b"D") | (Que::Anotacao | Que::Sumario, b"Dest") | (Que::Acao, b"D") => Que::Destino,
            (Que::Catalogo, b"OCProperties") => Que::Camadas,
            (Que::Catalogo | Que::Pagina | Que::Anotacao, b"AF") | (Que::Anotacao, b"FS") | (Que::Acao, b"F") | (Que::Anexos, b"Names") => Que::Arquivo,
            (Que::Pagina, b"Annots") | (Que::Formulario, b"Fields") | (Que::Anotacao, b"Kids" | b"Popup" | b"Parent") => Que::Anotacao,
            (Que::Pagina | Que::Aparencia | Que::Letra, b"Resources") | (Que::Formulario, b"DR") => Que::Recursos,
            (Que::Nomes, b"Dests") => Que::Destinos,
            (Que::Nomes, b"EmbeddedFiles") => Que::Anexos,
            (Que::Nomes, b"JavaScript") => Que::Programas,
            (Que::Destinos | Que::Anexos | Que::Programas | Que::Rotulos, b"Kids") => self,
            (Que::Programas, b"Names") => Que::Acao,
            (Que::Arquivo, b"EF") => Que::Fluxos,
            (Que::Camadas, b"D" | b"Configs") => Que::Arranjo,
            (Que::Camadas | Que::Camada, b"OCGs") | (Que::Marcas, _) | (Que::Figura | Que::Aparencia | Que::Anotacao, b"OC") => Que::Camada,
            (Que::Recursos, b"ExtGState") => Que::Jeitos,
            (Que::Recursos, b"XObject") => Que::Figuras,
            (Que::Recursos, b"Font") => Que::Letras,
            (Que::Recursos, b"ColorSpace") => Que::Cores,
            (Que::Recursos, b"Properties") => Que::Marcas,
            (Que::Recursos, b"Pattern") | (Que::Aparencias, _) => Que::Aparencia,
            (Que::Anotacao, b"AP") => Que::Aparencias,
            (Que::Anotacao, b"MK") => Que::Aspecto,
            (Que::Anotacao, b"BS" | b"BE") => Que::Borda,
            (Que::Jeitos, _) => Que::Jeito,
            (Que::Figuras, _) | (Que::Figura, b"SMask" | b"Mask") => Que::Figura,
            (Que::Letras, _) | (Que::Letra, b"DescendantFonts") => Que::Letra,
            (Que::Letra, b"FontDescriptor") => Que::Descritor,
            (Que::Cores, _) | (Que::Figura, b"ColorSpace") => Que::Cor,
            (Que::Figura | Que::Aparencia, b"DecodeParms") => Que::Parametros,
            _ => return None,
        })
    }

    /// Um número trocado faz uma letra apontar para outra coisa, e os nomes dessa outra coisa não são os de uma letra.
    fn e_outra(self, d: &Dictionary) -> bool {
        let conhecidos = |que: Que| que.campos().iter().filter(|(certo, _)| *certo != "Type" && d.has(certo.as_bytes())).count();
        let meus = conhecidos(self);
        !self.campos().is_empty() && !matches!(self, Que::Figura | Que::Aparencia) && [Que::Letra, Que::Descritor, Que::Jeito, Que::Pagina, Que::Anotacao, Que::Figura, Que::Aparencia, Que::Catalogo].into_iter().any(|que| conhecidos(que) > meus)
    }

    /// O que a tela diz quando não se sabe que campo era. O que é da página se marca nela.
    fn duvida(self, fora: &mut Fora) {
        match self {
            Que::Sumario => fora.sumario = true,
            Que::Formulario | Que::Aspecto => fora.formulario = true,
            Que::Acao | Que::Destinos | Que::Destino => fora.links = true,
            Que::Anexos | Que::Arquivo | Que::Fluxos => fora.anexos = true,
            Que::Catalogo | Que::Nomes | Que::Programas | Que::Rotulos | Que::Rotulo | Que::Janela | Que::Sobre => fora.resto = true,
            Que::Camadas | Que::Arranjo | Que::Camada => fora.camadas = true,
            _ => {}
        }
    }
}

/// O que se achou.
#[derive(Debug, Default)]
pub struct Achados {
    pub mudou: bool,
    pub fora: Fora,
    /// Onde falta um campo que não se sabe qual é.
    pub faltam: BTreeSet<u32>,
}

/// Como `quase`, mas um nome de uma ou duas letras só pode ter uma trocada.
fn perto(escrito: &[u8], certo: &[u8]) -> bool {
    let trocadas = || escrito.iter().zip(certo).filter(|(a, b)| a != b).count();
    if certo.len() < 3 { escrito.len() == certo.len() && trocadas() == 1 } else { quase(escrito, certo, false) }
}

/// Dos que cabem, o único; de preferência um do mesmo tamanho, porque trocar uma letra é mais comum que perdê-la.
fn unico<T: Copy>(cabem: &[T], tamanho: impl Fn(T) -> usize, escrito: usize) -> Option<T> {
    let iguais: Vec<T> = cabem.iter().copied().filter(|c| tamanho(*c) == escrito).collect();
    match (&iguais[..], cabem) {
        ([um], _) | ([], [um]) => Some(*um),
        _ => None,
    }
}

/// O que diz como se abre um PDF com senha, antes de se abrir o resto. Devolve se algum nome voltou.
pub fn trava(m: &Mapa, d: &mut Dictionary) -> bool {
    let mut achados = Achados::default();
    let mut a = Andar { m, fila: &mut Vec::new(), achados: &mut achados, numero: 0 };
    a.campos(d, Que::Trava);
    a.tipos(d, Que::Trava);
    let mut cifras = Vec::new();
    if let Ok(Object::Dictionary(todas)) = d.get_mut(b"CF") {
        for (nome, c) in todas.iter_mut() {
            cifras.push(nome.clone());
            if let Object::Dictionary(c) = c {
                a.campos(c, Que::Cifra);
                a.tipos(c, Que::Cifra);
            }
        }
    }
    for chave in [b"StmF", b"StrF"] {
        let Ok(Object::Name(nome)) = d.get_mut(chave) else { continue };
        if let ([unica], false) = (&cifras[..], nome == b"Identity" || cifras.contains(nome)) {
            *nome = if perto(nome, b"Identity") { b"Identity".to_vec() } else { unica.clone() };
            achados.mudou = true;
        }
    }
    achados.mudou
}

struct Andar<'m, 'a> {
    m: &'m Mapa<'a>,
    fila: &'m mut Vec<(u32, Que)>,
    achados: &'m mut Achados,
    numero: u32,
}

const FUNDO: usize = 32;
/// Quanto de um desenho se lê à procura dos nomes que ele chama.
const DESENHO: usize = 16 << 20;

pub fn arrumar(m: &mut Mapa) -> Achados {
    let mut achados = Achados::default();
    let mut finais = std::mem::take(&mut m.finais);
    for d in &mut finais {
        Andar { m, fila: &mut Vec::new(), achados: &mut achados, numero: 0 }.campos(d, Que::Final);
    }
    m.finais = finais;
    // O tamanho se acha de novo, mas quem o lê do arquivo tem de adivinhar.
    achados.mudou |= m.coisas.values().any(|c| c.dados.is_some() && c.objeto.as_dict().is_ok_and(|d| !d.has(b"Length")));
    let mut fila: Vec<(u32, Que)> = m.finais.iter().filter_map(|d| d.get(b"Info").ok()?.as_reference().ok()).map(|(n, _)| (n, Que::Sobre)).collect();
    fila.extend(m.coisas.iter().filter_map(|(n, c)| {
        let d = c.objeto.as_dict().ok()?;
        let que = if e_do_tipo(&c.objeto, b"Catalog") || d.has(b"Pages") && !d.has(b"Kids") { Que::Catalogo } else if e_do_tipo(&c.objeto, b"Page") || e_do_tipo(&c.objeto, b"Pages") { Que::Pagina } else { return None };
        Some((*n, que))
    }));
    let mut vistos = BTreeSet::new();
    while let Some((n, que)) = fila.pop() {
        if m.dicionario(n).is_some_and(|d| que.e_outra(d)) || !vistos.insert(n) {
            continue;
        }
        let Some(mut o) = m.coisas.get_mut(&n).map(|c| std::mem::replace(&mut c.objeto, Object::Null)) else { continue };
        Andar { m, fila: &mut fila, achados: &mut achados, numero: n }.passar(&mut o, que, 0);
        m.coisas.get_mut(&n).expect("estava lá").objeto = o;
    }
    destinos(m, &mut achados);
    achados
}

impl Andar<'_, '_> {
    fn passar(&mut self, o: &mut Object, que: Que, fundo: usize) {
        match o {
            _ if fundo > FUNDO => {}
            Object::Reference((n, _)) => self.fila.push((*n, que)),
            Object::Name(_) | Object::Array(_) if que == Que::Cor => self.cor(o, fundo),
            Object::Array(v) if matches!(que, Que::Destino | Que::Acao) && matches!(v.get(1), Some(Object::Name(_))) => self.destino(v),
            Object::Array(v) => v.iter_mut().for_each(|o| self.passar(o, que, fundo + 1)),
            Object::Dictionary(d) => {
                // Uma figura e um desenho se guardam na mesma lista. A letra desenhada à mão tem outros campos, e os do que ela imita.
                let que = match que {
                    Que::Figura if d.has(b"BBox") || !(d.has(b"Width") || d.has(b"Height")) => Que::Aparencia,
                    Que::Aparencia if d.has(b"Width") && d.has(b"Height") => Que::Figura,
                    // Os estados de um botão, que têm o nome que se quiser.
                    Que::Aparencia if !d.has(b"BBox") && !d.has(b"Subtype") && !d.has(b"Length") => {
                        d.iter_mut().for_each(|(_, v)| self.passar(v, Que::Aparencia, fundo + 1));
                        return;
                    }
                    Que::Aparencia if d.has(b"ShadingType") || d.has(b"Shading") => return,
                    outra => outra,
                };
                self.campos(d, que);
                self.tipos(d, que);
                match que {
                    Que::Letra if !d.has(b"FontDescriptor") => self.escolhido(d, b"BaseFont", &COMUNS.map(<[u8]>::to_vec)),
                    // O estado de um botão é um dos desenhos dele.
                    Que::Anotacao => {
                        let desenhos = self.m.campo(d, b"AP").and_then(|a| self.m.campo(a.as_dict().ok()?, b"N")?.as_dict().ok()).filter(|n| !n.has(b"BBox"));
                        if let Some(desenhos) = desenhos {
                            let estados: Vec<Vec<u8>> = desenhos.iter().map(|(c, _)| c.clone()).chain([b"Off".to_vec()]).collect();
                            self.escolhido(d, b"AS", &estados);
                        }
                    }
                    _ => {}
                }
                for (c, v) in d.iter_mut() {
                    if let Some(filho) = que.filho(c) {
                        self.passar(v, filho, fundo + 1);
                    }
                }
            }
            _ => {}
        }
    }

    fn duvidar(&mut self, que: Que, d: &Dictionary) {
        que.duvida(&mut self.achados.fora);
        if que == Que::Anotacao {
            let fora = &mut self.achados.fora;
            if d.has(b"FT") || d.has(b"T") && d.has(b"DA") { fora.formulario = true } else { fora.links = true }
        }
        self.achados.faltam.insert(self.numero);
    }

    fn campos(&mut self, d: &mut Dictionary, que: Que) {
        let campos = que.campos();
        let estranhos: Vec<Vec<u8>> = d.iter().map(|(c, _)| c.clone()).filter(|c| !PARECIDOS.contains(&&c[..]) && !campos.iter().any(|(certo, _)| certo.as_bytes() == &c[..])).collect();
        for estranho in estranhos {
            let Ok(valor) = d.get(&estranho) else { continue };
            let mut cabem: Vec<&Campo> = campos.iter().filter(|(certo, serve)| perto(&estranho, certo.as_bytes()) && !d.has(certo.as_bytes()) && self.serve(valor, serve)).collect();
            if cabem.len() > 1 && cabem.iter().any(|c| c.1.starts_with('!')) {
                cabem.retain(|c| c.1.starts_with('!'));
            }
            if let Some((certo, _)) = unico(&cabem, |c| c.0.len(), estranho.len()) {
                let valor = d.remove(&estranho).expect("estava lá");
                d.set(*certo, valor);
                self.achados.mudou = true;
            } else if !cabem.is_empty() {
                self.duvidar(que, d);
            }
        }
    }

    fn tipos(&mut self, d: &mut Dictionary, que: Que) {
        for (campo, ha) in que.tipos() {
            let Ok(Object::Name(tipo)) = d.get(campo.as_bytes()) else { continue };
            if ha.iter().any(|t| t.as_bytes() == &tipo[..]) {
                continue;
            }
            let cabem: Vec<&&str> = ha.iter().filter(|t| perto(tipo, t.as_bytes())).collect();
            if let Some(certo) = unico(&cabem, |t| t.len(), tipo.len()) {
                d.set(*campo, Object::Name(certo.as_bytes().to_vec()));
                self.achados.mudou = true;
            } else if !cabem.is_empty() {
                self.duvidar(que, d);
            }
        }
    }

    /// O valor de um campo que só pode ser um destes.
    fn escolhido(&mut self, d: &mut Dictionary, chave: &[u8], ha: &[Vec<u8>]) {
        let Ok(Object::Name(nome)) = d.get_mut(chave) else { return };
        let cabem: Vec<&Vec<u8>> = ha.iter().filter(|c| perto(nome, c)).collect();
        if let Some(certo) = unico(&cabem, |c| c.len(), nome.len()).filter(|_| !ha.contains(nome)) {
            *nome = certo.clone();
            self.achados.mudou = true;
        }
    }

    /// Uma página, e o que se vê dela: cada jeito pede tantos números.
    fn destino(&mut self, v: &mut [Object]) {
        const JEITOS: [(&str, usize); 8] = [("XYZ", 3), ("Fit", 0), ("FitH", 1), ("FitV", 1), ("FitR", 4), ("FitB", 0), ("FitBH", 1), ("FitBV", 1)];
        let numeros = v.len() - 2;
        let Some(Object::Name(jeito)) = v.get_mut(1) else { return };
        if JEITOS.iter().any(|(certo, _)| certo.as_bytes() == &jeito[..]) {
            return;
        }
        // Na dúvida entre dois, o link vai à página, que é o que importa.
        let mut cabem = JEITOS.iter().filter(|(certo, _)| perto(jeito, certo.as_bytes()));
        if let Some((certo, _)) = cabem.clone().find(|(_, n)| *n == numeros).or(cabem.next()) {
            *jeito = certo.as_bytes().to_vec();
            self.achados.mudou = true;
        }
    }

    /// Um jeito de dizer cores: um nome, ou uma lista que começa por ele e pode ter outro dentro.
    fn cor(&mut self, o: &mut Object, fundo: usize) {
        match o {
            Object::Name(nome) => {
                let cabem: Vec<&&str> = CORES.iter().filter(|c| perto(nome, c.as_bytes())).collect();
                if let Some(certo) = unico(&cabem, |c| c.len(), nome.len()).filter(|_| !CORES.iter().any(|c| c.as_bytes() == &nome[..])) {
                    *nome = certo.as_bytes().to_vec();
                    self.achados.mudou = true;
                }
            }
            Object::Array(v) if fundo <= FUNDO => {
                if let Some(o) = v.first_mut().filter(|o| o.as_name().is_ok()) {
                    self.cor(o, fundo + 1);
                }
                let dentro = match v.first().and_then(|o| o.as_name().ok()) {
                    Some(b"Indexed" | b"I" | b"Pattern") => 1,
                    Some(b"Separation" | b"DeviceN") => 2,
                    _ => return,
                };
                if let Some(o) = v.get_mut(dentro) {
                    self.passar(o, Que::Cor, fundo + 1);
                }
            }
            _ => {}
        }
    }

    fn serve(&self, o: &Object, que: &str) -> bool {
        let numero = o.as_reference().ok().map(|(n, _)| n);
        let fluxo = |o: &Object| o.as_reference().is_ok_and(|(n, _)| self.m.coisas.get(&n).is_none_or(|c| c.dados.is_some()));
        // O que se perdeu podia ser qualquer coisa.
        let Some(v) = self.m.seguir(o) else { return numero.is_some() };
        que.bytes().any(|c| match (c, v) {
            (b'@', Object::String(t, _)) => t.starts_with(b"D:"),
            (b't', Object::String(..)) | (b'b', Object::Boolean(_)) | (b'l', Object::Array(_)) => true,
            (b'f', Object::Name(n)) => matches!(&n[..], b"Btn" | b"Tx" | b"Ch" | b"Sig"),
            (b'n', Object::Name(n)) => !matches!(&n[..], b"Btn" | b"Tx" | b"Ch" | b"Sig"),
            (b'#', Object::Integer(_) | Object::Real(_)) => true,
            (b'0', Object::Integer(n)) => (0..=2).contains(n),
            (b'c', Object::Array(v)) => v.len() <= 4 && v.iter().all(|o| o.as_float().is_ok()),
            (b's', Object::Dictionary(_)) => fluxo(o),
            (b'g', Object::Dictionary(_)) => e_do_tipo(v, b"Page"),
            (b'd', Object::Dictionary(_)) => !fluxo(o),
            (b'a', Object::Dictionary(d)) => !fluxo(o) && !d.has(b"BBox") && !d.has(b"W") && [&b"S"[..], b"D", b"URI", b"JS"].iter().any(|c| d.has(c)),
            (b'v', Object::Dictionary(d)) => d.has(b"ByteRange") || d.has(b"Filter") && d.has(b"Contents"),
            (b'p', Object::Dictionary(d)) => !fluxo(o) && !d.has(b"S") && !d.has(b"Type") && !d.is_empty() && d.iter().all(|(c, v)| c.len() == 1 && self.m.seguir(v).is_none_or(|v| v.as_dict().is_ok())),
            (b'e', Object::Dictionary(d)) => !d.is_empty() && d.iter().all(|(_, v)| fluxo(v)),
            _ => false,
        })
    }
}

/// Um destino com nome se escreve em dois lugares: onde se diz a que página ele vai, e em cada link que o chama.
fn destinos(m: &mut Mapa, achados: &mut Achados) {
    let nome = |o: &Object| match o {
        Object::Name(n) | Object::String(n, _) => Some(n.clone()),
        _ => None,
    };
    let vai = |o: &Object| o.as_array().is_ok_and(|v| matches!(v.get(1), Some(Object::Name(_)))) || o.as_dict().is_ok_and(|d| d.has(b"D"));
    let (mut ha, mut usados) = (BTreeSet::new(), BTreeSet::new());
    for c in m.coisas.values() {
        let Ok(d) = c.objeto.as_dict() else { continue };
        if e_do_tipo(&c.objeto, b"Catalog") {
            ha.extend(m.campo(d, b"Dests").and_then(|o| o.as_dict().ok()).into_iter().flatten().map(|(c, _)| c.clone()));
        }
        for lista in [Some(d), m.campo(d, b"Names").and_then(|o| o.as_dict().ok()).and_then(|n| m.campo(n, b"Dests")?.as_dict().ok())].into_iter().flatten() {
            if let Some(Object::Array(v)) = m.campo(lista, b"Names") {
                ha.extend(v.chunks_exact(2).filter(|p| m.seguir(&p[1]).is_some_and(vai)).filter_map(|p| nome(&p[0])));
            }
        }
        usados.extend(chamadas(d).into_iter().filter_map(|(d, chave)| nome(d.get(chave).ok()?)));
    }
    let sobram: Vec<&Vec<u8>> = ha.difference(&usados).collect();
    let trocas: BTreeMap<Vec<u8>, Vec<u8>> = usados.difference(&ha).filter_map(|n| {
        let cabem: Vec<&Vec<u8>> = sobram.iter().copied().filter(|c| perto(c, n)).collect();
        Some((n.clone(), unico(&cabem, |c| c.len(), n.len())?.clone()))
    }).collect();
    // Mais de um sem par é jeito de quem fez o arquivo.
    if trocas.len() != 1 {
        return;
    }
    for c in m.coisas.values_mut() {
        let Ok(d) = c.objeto.as_dict_mut() else { continue };
        let troca = |o: &mut Object| if let Object::Name(n) | Object::String(n, _) = o { if let Some(certo) = trocas.get(n) { *n = certo.clone() } };
        if d.has(b"S") {
            d.get_mut(b"D").into_iter().for_each(troca);
        }
        d.get_mut(b"Dest").into_iter().for_each(troca);
        if let Ok(Object::Dictionary(a)) = d.get_mut(b"A") {
            a.get_mut(b"D").into_iter().for_each(troca);
        }
    }
    achados.mudou = true;
}

/// Os destinos que um objeto chama: o de um link, o de uma linha do sumário, o de uma ação.
fn chamadas(d: &Dictionary) -> Vec<(&Dictionary, &'static [u8])> {
    let acao = |d: &Dictionary| d.get(b"S").and_then(Object::as_name).is_ok_and(|s| s == b"GoTo");
    let dentro = d.get(b"A").and_then(Object::as_dict).ok().filter(|a| acao(a));
    [Some((d, &b"Dest"[..])), acao(d).then_some((d, &b"D"[..])), dentro.map(|a| (a, &b"D"[..]))].into_iter().flatten().collect()
}

/// Onde mora uma das listas de uma página: o objeto, e o caminho dentro dele.
type Lugar = (u32, Vec<&'static [u8]>);

fn lugar(m: &Mapa, n: u32, lista: &'static [u8]) -> Option<Lugar> {
    let mut n = n;
    for _ in 0..FUNDO {
        let d = m.dicionario(n)?;
        if d.has(b"Resources") {
            break;
        }
        // As páginas podem herdar as de quem está acima delas.
        n = d.get(b"Parent").and_then(Object::as_reference).ok()?.0;
    }
    let mut caminho: Vec<&'static [u8]> = Vec::new();
    for chave in [&b"Resources"[..], lista] {
        let mut o = m.coisas.get(&n).map(|c| &c.objeto)?;
        for c in &caminho {
            o = o.as_dict().ok()?.get(c).ok()?;
        }
        match o.as_dict().ok()?.get(chave).ok()? {
            Object::Reference((outro, _)) => (n, caminho) = (*outro, Vec::new()),
            Object::Dictionary(_) => caminho.push(chave),
            _ => return None,
        }
    }
    Some((n, caminho))
}

/// Os nomes que um desenho chama, com a lista em que cada um devia estar.
type Chamados = BTreeSet<(&'static [u8], Vec<u8>)>;

fn chamados(b: &[u8]) -> Chamados {
    let mut v = BTreeSet::new();
    for c in comandos(b).map_while(Result::ok) {
        let lista: &'static [u8] = match c.nome {
            b"Do" => b"XObject",
            b"Tf" => b"Font",
            b"gs" => b"ExtGState",
            b"cs" | b"CS" => b"ColorSpace",
            b"scn" | b"SCN" => b"Pattern",
            b"sh" => b"Shading",
            b"BDC" => b"Properties",
            _ => continue,
        };
        let nome = if c.nome == b"Tf" { c.valores.first() } else { c.valores.last() };
        if let Some(Valor::Nome(n)) = nome.filter(|_| c.nome != b"BDC" || c.valores.len() == 2) {
            if c.nome.eq_ignore_ascii_case(b"cs") && CORES.iter().any(|c| c.as_bytes() == &n[..]) {
                continue;
            }
            v.insert((lista, n.clone()));
        }
    }
    v
}

/// O nome de uma letra ou de uma figura é escolhido por quem fez o PDF, e se escreve em dois lugares: na lista da página e no
/// desenho dela. Se um não está na lista, e nela há um quase igual que ninguém chama, é ele.
pub fn ligar(m: &mut Mapa, achados: &mut Achados) {
    let mut quem: Vec<(u32, Vec<u32>)> = Vec::new();
    for (&n, c) in &m.coisas {
        let Ok(d) = c.objeto.as_dict() else { continue };
        if e_do_tipo(&c.objeto, b"Page") {
            let partes = match m.campo(d, b"Contents") {
                Some(Object::Array(v)) => v.iter().filter_map(|o| o.as_reference().ok()).map(|r| r.0).collect(),
                _ => d.get(b"Contents").and_then(Object::as_reference).map(|r| vec![r.0]).unwrap_or_default(),
            };
            quem.push((n, partes));
        } else if c.dados.is_some() && d.has(b"BBox") {
            quem.push((n, vec![n]));
        }
    }
    let lidos = crate::diminuir::em_paralelo(&quem, |(_, partes)| {
        // Um comando pode começar num pedaço e acabar no outro.
        let tudo = partes.iter().filter_map(|n| m.comeco(*n, DESENHO)).fold(Vec::new(), |mut tudo, b| {
            tudo.extend_from_slice(&b);
            tudo.push(b'\n');
            tudo
        });
        Some(chamados(&tudo))
    });
    let chamam: BTreeMap<u32, Chamados> = quem.iter().zip(lidos).filter_map(|((n, _), v)| Some((*n, v?))).collect();
    let tem_lista = |n: &u32| m.dicionario(*n).is_some_and(|d| d.has(b"Resources") || !d.has(b"BBox"));
    let mut usos: BTreeMap<Lugar, BTreeMap<Vec<u8>, Vec<u32>>> = BTreeMap::new();
    for &n in chamam.keys().filter(|n| tem_lista(n)) {
        // Um desenho sem lista usa a de quem o chama.
        let (mut a_ver, mut vistos) = (vec![n], BTreeSet::new());
        while let Some(de) = a_ver.pop() {
            if !vistos.insert(de) {
                continue;
            }
            for (lista, nome) in chamam.get(&de).into_iter().flatten() {
                let Some((onde, caminho)) = lugar(m, n, lista) else { continue };
                let guardado = caminho.iter().try_fold(m.dicionario(onde), |d, c| d.map(|d| d.get(c).and_then(Object::as_dict).ok())).flatten().and_then(|d| d.get(nome).ok()?.as_reference().ok());
                a_ver.extend(guardado.map(|(n, _)| n).filter(|n| *lista == b"XObject" && !tem_lista(n)));
                usos.entry((onde, caminho)).or_default().entry(nome.clone()).or_default().push(n);
            }
        }
    }
    for ((n, caminho), usados) in usos {
        let Some(Ok(mut d)) = m.coisas.get_mut(&n).map(|c| c.objeto.as_dict_mut()) else { continue };
        for c in &caminho {
            let Ok(Object::Dictionary(dentro)) = d.get_mut(c) else { unreachable!("já se passou por aqui") };
            d = dentro;
        }
        let sobram: Vec<Vec<u8>> = d.iter().map(|(c, _)| c.clone()).filter(|c| !usados.contains_key(c)).collect();
        for (nome, paginas) in usados.iter().filter(|(nome, _)| !d.has(nome)).map(|(n, p)| (n.clone(), p)).collect::<Vec<_>>() {
            let cabem: Vec<&Vec<u8>> = sobram.iter().filter(|c| perto(c, &nome) || perto(&nome, c)).collect();
            if let Some(certo) = unico(&cabem, |c| c.len(), nome.len()) {
                let valor = d.get(certo).expect("estava lá").clone();
                d.set(nome, valor);
                achados.mudou = true;
            } else if !cabem.is_empty() {
                achados.faltam.extend(paginas);
            }
        }
    }
}
