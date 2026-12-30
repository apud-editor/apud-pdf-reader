// Um arquivo do Word montado à mão, para os testes: só o que o teste precisa. A letra vai dentro dele, e as contas dão o mesmo
// em qualquer computador.
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ESPACOS = [
  `xmlns:w="${W}" xmlns:r="${R}"`,
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"',
].join(" ");
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const letra = () => new Uint8Array(readFileSync("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf"));

export interface Partes {
  /** O `sectPr` do fim. Sem ele, uma folha de 400 × 400 pontos, com margem de 50: cabem 21 linhas de 12. */
  secao?: string;
  estilos?: string;
  /** Uma nota de rodapé para cada texto, ou para cada corrida pronta; a primeira é a de número 1. */
  notas?: string[];
  /** `rId` e o que ele é: outra parte, com o corpo dela, ou um endereço de fora. */
  ligadas?: Record<string, { tipo: string; corpo?: string | Uint8Array; fora?: string }>;
  ajustes?: string;
  compat?: number;
  /** Quem gravou. "Microsoft Office Word" faz o leitor crer nas marcas de página. */
  por?: string;
}

export const secao = (l = 400, a = 400, m = 50, mais = "", refs = "") =>
  `<w:sectPr>${refs}<w:pgSz w:w="${l * 20}" w:h="${a * 20}"/><w:pgMar w:top="${m * 20}" w:right="${m * 20}" w:bottom="${m * 20}" w:left="${m * 20}" w:header="400" w:footer="400" w:gutter="0"/>${mais}</w:sectPr>`;
export const t = (texto: string, rPr = "") => `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${texto}</w:t></w:r>`;
export const p = (dentro = "", pPr = "") => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${dentro && !dentro.startsWith("<") ? t(dentro) : dentro}</w:p>`;
export const nota = (n: number) => `<w:r><w:footnoteReference w:id="${n}"/></w:r>`;
export const linhas = (n: number, nome = "linha") => Array.from({ length: n }, (_, i) => p(`${nome} ${i + 1}.`)).join("");
export const tabela = (larguras: number[], ...ls: string[]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="${larguras.reduce((s, l) => s + l, 0) * 20}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${larguras.map((l) => `<w:gridCol w:w="${l * 20}"/>`).join("")}</w:tblGrid>${ls.join("")}</w:tbl>`;
export const fila = (casas: string[], trPr = "", tcPr = "") => `<w:tr>${trPr && `<w:trPr>${trPr}</w:trPr>`}${casas.map((c) => `<w:tc>${tcPr && `<w:tcPr>${tcPr}</w:tcPr>`}${c || p()}</w:tc>`).join("")}</w:tr>`;

const EMU = 12_700;
const WPS = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
export const WPG = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup";
const grafico = (uri: string, dentro: string) => `<wp:docPr id="1" name="x"/><a:graphic><a:graphicData uri="${uri}">${dentro}</a:graphicData></a:graphic>`;
/** Uma forma, com texto ou sem. `pintura` e `txbx` trocam o que ela teria. */
export const forma = (texto: string, l: number, a: number, { pintura = '<a:solidFill><a:srgbClr val="FFF2CC"/></a:solidFill>', txbx = texto && `<wps:txbx><w:txbxContent>${texto}</w:txbxContent></wps:txbx>` } = {}) =>
  `<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${l * EMU}" cy="${a * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${pintura}</wps:spPr>${txbx}<wps:bodyPr lIns="36000" tIns="36000" rIns="36000" bIns="36000"/></wps:wsp>`;
export const grupo = (dentro: string, l: number, a: number) =>
  `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${l * EMU}" cy="${a * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${l * EMU}" cy="${a * EMU}"/></a:xfrm></wpg:grpSpPr>${dentro}</wpg:wgp>`;
/** "Alinhado com o texto". */
export const naLinha = (dentro: string, l: number, a: number, uri = WPS) => `<w:r><w:drawing><wp:inline><wp:extent cx="${l * EMU}" cy="${a * EMU}"/>${grafico(uri, dentro)}</wp:inline></w:drawing></w:r>`;
/** Solta na página, a `x` e `y` pontos do canto do papel. */
export const naPagina = (dentro: string, l: number, a: number, x: number, y: number, uri = WPS) =>
  `<w:r><w:drawing><wp:anchor behindDoc="0" relativeHeight="2" distL="0" distR="0"><wp:positionH relativeFrom="page"><wp:posOffset>${x * EMU}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${y * EMU}</wp:posOffset></wp:positionV><wp:extent cx="${l * EMU}" cy="${a * EMU}"/><wp:wrapNone/>${grafico(uri, dentro)}</wp:anchor></w:drawing></w:r>`;
/** Do jeito antigo. */
export const pict = (dentro: string) => `<w:r><w:pict>${dentro}</w:pict></w:r>`;
/** Sem `resultado`, como o Word grava os que ele desenha na hora. */
export const campo = (escrito: string, resultado?: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${escrito} </w:instrText></w:r>${resultado === undefined ? "" : `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${resultado}`}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

export function docx(corpo: string, { secao: fim = secao(), estilos = "", notas, ligadas = {}, ajustes = "", compat = 15, por = "Prova" }: Partes = {}): Uint8Array {
  const arquivos: Record<string, Uint8Array> = {};
  const escrever = (nome: string, texto: string) => void (arquivos[nome] = strToU8(CAB + texto));
  const parte = (nome: string, dentro: string) => `<w:${nome} ${ESPACOS}>${dentro}</w:${nome}>`;
  const relacoes = (r: [string, string, string, boolean?][]) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.map(([id, tipo, alvo, fora]) => `<Relationship Id="${id}" Type="${tipo.includes("/") ? tipo : `${R}/${tipo}`}" Target="${alvo}"${fora ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

  const daqui: [string, string, string, boolean?][] = [["e1", "styles", "styles.xml"], ["e2", "settings", "settings.xml"], ["e3", "fontTable", "fontTable.xml"]];
  for (const [id, { tipo, corpo: dela, fora }] of Object.entries(ligadas)) {
    if (fora !== undefined) daqui.push([id, tipo, fora, true]);
    else {
      const nome = typeof dela === "string" ? `${id}.xml` : `media/${id}.bin`;
      daqui.push([id, tipo, nome]);
      if (typeof dela === "string") escrever(`word/${nome}`, /^<(c|dgm|dsp):/.test(dela) ? dela : parte(tipo === "header" ? "hdr" : "ftr", dela));
      else arquivos[`word/${nome}`] = dela!;
    }
  }
  if (notas) {
    daqui.push(["e4", "footnotes", "footnotes.xml"]);
    escrever("word/footnotes.xml", parte("footnotes", `<w:footnote w:type="separator" w:id="-1">${p("<w:r><w:separator/></w:r>")}</w:footnote>${notas.map((n, i) => `<w:footnote w:id="${i + 1}">${p(`<w:r><w:footnoteRef/></w:r>${n.startsWith("<") ? n : t(` ${n}`)}`)}</w:footnote>`).join("")}`));
  }
  escrever("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  escrever("_rels/.rels", relacoes([["r1", "officeDocument", "word/document.xml"], ["r2", "extended-properties", "docProps/app.xml"]]));
  escrever("docProps/app.xml", `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${por}</Application></Properties>`);
  escrever("word/document.xml", parte("document", `<w:body>${corpo}${fim}</w:body>`));
  escrever("word/_rels/document.xml.rels", relacoes(daqui));
  escrever("word/styles.xml", parte("styles", `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Prova" w:hAnsi="Prova" w:cs="Prova" w:eastAsia="Prova"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${estilos}`));
  escrever("word/settings.xml", parte("settings", `${ajustes}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${compat}"/></w:compat>`));
  escrever("word/fontTable.xml", parte("fonts", '<w:font w:name="Prova"><w:embedRegular r:id="f1" w:fontKey="{00000000-0000-0000-0000-000000000000}"/></w:font>'));
  escrever("word/_rels/fontTable.xml.rels", relacoes([["f1", "font", "fonts/prova.odttf"]]));
  arquivos["word/fonts/prova.odttf"] = letra();
  return zipSync(arquivos, { level: 1 });
}
