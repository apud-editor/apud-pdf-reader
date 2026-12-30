// O arquivo do Excel, escrito à mão: é um zip com meia dúzia de XMLs. Só tem o que uma tabela de PDF precisa.
import { strToU8, zipSync } from "fflate";
import { VAZIA, type CelulaDaPlanilha, type TabelaDaPlanilha } from "./tabelas.ts";
import { ehQuando } from "./valores.ts";

const TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CABECA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** Em letras. Um texto maior que isto quebra em várias linhas dentro da célula. */
const MAIS_LARGA = 50;

interface Aba {
  nome: string;
  linhas: (CelulaDaPlanilha | null)[][];
  /** Quantas linhas ficam paradas quando se rola. */
  paradas: number;
}

export function escreverExcel(tabelas: TabelaDaPlanilha[], juntas = false): Blob {
  const abas = juntas && tabelas.length > 1 ? [empilhar(tabelas)] : daCadaUma(tabelas);
  const estilos = new Estilos();
  const folhas = abas.map((a, i) => folha(a, estilos, i === 0));
  const arquivos: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${NS}" xmlns:r="${RELS}"><sheets>${abas.map((a, i) => `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${abas.length + 1}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": estilos.xml(),
  };
  folhas.forEach((f, i) => (arquivos[`xl/worksheets/sheet${i + 1}.xml`] = f));
  const zip = zipSync(Object.fromEntries(Object.entries(arquivos).map(([nome, x]) => [nome, strToU8(CABECA + x)])), { level: 6 });
  return new Blob([zip as Uint8Array<ArrayBuffer>], { type: TIPO });
}

// ---- As abas ----
const semLegenda = (nome: string) => nome.replace(/^(?:tabela|quadro|table)\s+[\d.]+\s*[-–—.:]?\s*/i, "") || nome;

function daCadaUma(tabelas: TabelaDaPlanilha[]): Aba[] {
  const usados = new Set<string>();
  return tabelas.map((t, i) => ({ nome: nomeDaAba(t.nome ? semLegenda(t.nome) : "", `Tabela ${i + 1}`, usados), linhas: t.linhas, paradas: t.cabecalhos }));
}

/** O Excel não aceita nome vazio, repetido, com mais de 31 letras ou com certos sinais. */
export function nomeDaAba(pedido: string, reserva: string, usados: Set<string>): string {
  const limpo = pedido.replace(/[[\]:*?/\\\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[\s']+|[\s'.,;]+$/g, "");
  const cortar = (n: string, max: number) => (n.length <= max ? n : (n.slice(0, max + 1).replace(/\s+\S*$/, "") || n).slice(0, max).trim());
  const base = cortar(limpo, 31).replace(/'+$/, "") || reserva;
  let nome = base;
  for (let k = 2; usados.has(nome.toLowerCase()) || /^hist(?:ory|órico)$/i.test(nome); k++) nome = `${cortar(base, 31 - ` (${k})`.length)} (${k})`;
  usados.add(nome.toLowerCase());
  return nome;
}

function empilhar(tabelas: TabelaDaPlanilha[]): Aba {
  const linhas = tabelas.flatMap((t, i): (CelulaDaPlanilha | null)[][] => [...(i ? [[]] : []), [{ ...VAZIA, valor: { tipo: "texto", texto: t.nome ?? `Tabela ${i + 1}` }, negrito: true, solta: true }], ...t.linhas]);
  return { nome: "Tabelas", linhas, paradas: 0 };
}

// ---- Uma folha ----
export const letraDa = (c: number): string => (c < 26 ? "" : letraDa(Math.floor(c / 26) - 1)) + String.fromCharCode(65 + (c % 26));

/** Um `Math.max(...)` com cem mil linhas estoura a pilha. */
const maiorDe = <T>(itens: readonly T[], medida: (i: T) => number, minimo = 0) => itens.reduce((m, i) => Math.max(m, medida(i)), minimo);

function folha(aba: Aba, estilos: Estilos, primeira: boolean): string {
  const n = maiorDe(aba.linhas, (l) => l.length, 1);
  const larguras = Array.from({ length: n }, (_, c) => {
    const maior = maiorDe(aba.linhas, (l) => (l[c] && l[c].colunas === 1 && !l[c].solta ? letrasDe(l[c]) * (l[c].negrito ? 1.1 : 1) : 0));
    return Math.min(MAIS_LARGA, Math.max(8, Math.ceil(maior) + 2));
  });
  const juntas: string[] = [];
  const estiloDe = new Map<string, number>();
  const linhas = aba.linhas.map((l, i) => {
    const larguraDe = (k: CelulaDaPlanilha, c: number) => larguras.slice(c, c + k.colunas).reduce((a, b) => a + b, 0);
    const quebra = (k: CelulaDaPlanilha, c: number) => !k.solta && k.valor.tipo === "texto" && (k.valor.texto.includes("\n") || letrasDe(k) > larguraDe(k, c));
    // Uma que quebra deixa a linha alta: as vizinhas começam em cima, com ela.
    const alta = l.some((k, c) => k && (quebra(k, c) || k.linhas > 1));
    const celulas = l.map((k, c) => {
      const onde = `${letraDa(c)}${i + 1}`;
      if (!k) return estiloDe.has(onde) ? `<c r="${onde}" s="${estiloDe.get(onde)}"/>` : "";
      const texto = k.valor.tipo === "texto" ? k.valor.texto : "";
      const s = estilos.numero(k, quebra(k, c), alta);
      if (k.colunas > 1 || k.linhas > 1) {
        juntas.push(`${onde}:${letraDa(c + k.colunas - 1)}${i + k.linhas}`);
        for (let a = 0; a < k.linhas; a++) for (let b = 0; b < k.colunas; b++) estiloDe.set(`${letraDa(c + b)}${i + a + 1}`, s);
      }
      if (k.valor.tipo === "numero") return `<c r="${onde}" s="${s}"><v>${k.valor.numero}</v></c>`;
      if (texto) return `<c r="${onde}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(texto.slice(0, 32_767))}</t></is></c>`;
      return s ? `<c r="${onde}" s="${s}"/>` : "";
    });
    return `<row r="${i + 1}">${celulas.join("")}</row>`;
  });
  const fim = `${letraDa(n - 1)}${Math.max(1, aba.linhas.length)}`;
  const parar = aba.paradas > 0 && aba.paradas < aba.linhas.length ? `<pane ySplit="${aba.paradas}" topLeftCell="A${aba.paradas + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${aba.paradas + 1}" sqref="A${aba.paradas + 1}"/>` : "";
  return (
    `<worksheet xmlns="${NS}"><dimension ref="A1:${fim}"/><sheetViews><sheetView${primeira ? ' tabSelected="1"' : ""} workbookViewId="0">${parar}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${larguras.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join("")}</cols><sheetData>${linhas.join("")}</sheetData>` +
    (juntas.length ? `<mergeCells count="${juntas.length}">${juntas.map((j) => `<mergeCell ref="${j}"/>`).join("")}</mergeCells>` : "") +
    // Os códigos que ficaram como texto não ganham o triângulo verde de aviso.
    `<ignoredErrors><ignoredError sqref="A1:${fim}" numberStoredAsText="1"/></ignoredErrors></worksheet>`
  );
}

/** Quantas letras ela mostra. */
function letrasDe({ valor }: CelulaDaPlanilha): number {
  if (valor.tipo === "vazio") return 0;
  if (valor.tipo === "texto") return Math.max(...valor.texto.split("\n").map((l) => l.length));
  const f = valor.formato.split(";")[0]!;
  if (ehQuando(valor)) return f.length;
  const casas = /0\.(0+)/.exec(f)?.[1]!.length ?? 0;
  const n = f.includes("%") ? valor.numero * 100 : valor.numero;
  const corpo = f === "General" ? String(n) : n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  return corpo.length + [...f.matchAll(/"([^"]*)"/g)].reduce((s, m) => s + m[1]!.length, 0) + (f.includes("%") ? 1 : 0) + (/^\+|;\(/.test(valor.formato) ? 1 : 0);
}

const SINAIS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
/** Sem os caracteres que o XML não aceita. "_x0041_" quer dizer "A" para o Excel: escrito assim no PDF, vai protegido. */
const xml = (t: string) =>
  t.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
    .replace(/[&<>"]/g, (s) => SINAIS[s]!);

// ---- Os estilos: cada combinação uma vez só ----
class Estilos {
  private fontes = new Lista('<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>');
  // Os dois primeiros fundos são do Excel.
  private fundos = new Lista('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>');
  private bordas = new Lista("<border><left/><right/><top/><bottom/><diagonal/></border>");
  private formatos = new Lista();
  private todos = new Lista('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');

  numero(k: CelulaDaPlanilha, quebra: boolean, emCima: boolean): number {
    const fonte = this.fontes.de(`<font>${k.negrito ? "<b/>" : ""}<sz val="11"/>${k.cor ? `<color rgb="FF${k.cor.toUpperCase()}"/>` : ""}<name val="Calibri"/><family val="2"/></font>`);
    const fundo = k.fundo ? this.fundos.de(`<fill><patternFill patternType="solid"><fgColor rgb="FF${k.fundo.toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const lado = (n: string, tem: boolean) => (tem ? `<${n} style="thin"><color rgb="FFBFBFBF"/></${n}>` : `<${n}/>`);
    const { cima, baixo, esquerda, direita } = k.bordas;
    const borda = this.bordas.de(`<border>${lado("left", esquerda)}${lado("right", direita)}${lado("top", cima)}${lado("bottom", baixo)}<diagonal/></border>`);
    const formato = k.valor.tipo === "numero" && k.valor.formato !== "General" ? 164 + this.formatos.de(xml(k.valor.formato)) : k.valor.tipo === "texto" ? 49 : 0;
    // Número já fica à direita, e texto à esquerda, sem ninguém pedir.
    const ladoDela = k.lado === "centro" ? "center" : k.lado === "direita" && k.valor.tipo !== "numero" ? "right" : k.lado === "esquerda" && k.valor.tipo === "numero" ? "left" : null;
    const lugar = ladoDela || quebra || emCima ? `<alignment${ladoDela ? ` horizontal="${ladoDela}"` : ""}${emCima ? ' vertical="top"' : ""}${quebra ? ' wrapText="1"' : ""}/>` : "";
    const usa = (nome: string, n: number) => (n ? ` ${nome}="1"` : "");
    const atributos = `numFmtId="${formato}" fontId="${fonte}" fillId="${fundo}" borderId="${borda}" xfId="0"${usa("applyNumberFormat", formato)}${usa("applyFont", fonte)}${usa("applyFill", fundo)}${usa("applyBorder", borda)}${lugar ? ' applyAlignment="1"' : ""}`;
    return this.todos.de(lugar ? `<xf ${atributos}>${lugar}</xf>` : `<xf ${atributos}/>`);
  }

  xml(): string {
    const f = this.formatos.itens;
    return (
      `<styleSheet xmlns="${NS}">${f.length ? `<numFmts count="${f.length}">${f.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${c}"/>`).join("")}</numFmts>` : ""}` +
      `${this.fontes.xml("fonts")}${this.fundos.xml("fills")}${this.bordas.xml("borders")}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${this.todos.xml("cellXfs")}` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    );
  }
}

class Lista {
  readonly itens: string[];
  private onde: Map<string, number>;
  constructor(...comeco: string[]) {
    this.itens = comeco;
    this.onde = new Map(comeco.map((c, i) => [c, i]));
  }
  de(item: string): number {
    const i = this.onde.get(item) ?? this.itens.push(item) - 1;
    this.onde.set(item, i);
    return i;
  }
  xml = (nome: string) => `<${nome} count="${this.itens.length}">${this.itens.join("")}</${nome}>`;
}
