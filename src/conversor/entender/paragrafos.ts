// Das linhas aos parágrafos, quando o PDF não diz onde cada um começa.
import type { Alinhamento } from "./documento.ts";
import { mediana, type Linha } from "./linhas.ts";

export interface Marcador {
  tipo: "sinal" | "numero";
  /** O marcador como está escrito: "•", "3.", "(b)". */
  escrito: string;
  /** Quantas letras do começo da linha são dele, com o espaço. */
  letras: number;
}

/** Um parágrafo com as linhas que o formam, antes de virar texto. */
export interface ParagrafoCru {
  linhas: Linha[];
  marcador: Marcador | null;
  alinhamento: Alinhamento | null;
  /** Da borda da coluna até o texto. */
  esquerda: number;
  primeira: number;
  passo: number | null;
  /** A última linha vai até o fim da coluna: o parágrafo pode continuar adiante. */
  cheio: boolean;
  /** A primeira linha começa mais para dentro que as outras. */
  recuado: boolean;
}

export const SINAIS = "•●○◦▪■□◻❍❖◆◇⬧⬥➢➤►▶▸‣⁃✓✔✗✘➔→⇨∙·○❑❒❐";
const SINAL = new RegExp(`^([${SINAIS}])\\s*`, "u");
const TRACO = /^([-–])\s+(?=\S)/;
const LETRA_O = /^(o)\s+(?=\S)/;
const NUMERO = /^(\(?(?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[.)]|\d{1,3}\s?[-–](?=\s))\s*(?=\S)/;

export const textoDaLinha = (l: Linha) => {
  let t = "";
  let fim: number | null = null;
  for (const p of l.pedacos) {
    if (fim !== null && p.xs[0]! - fim > p.tamanho * 0.15 && !/\s$/.test(t)) t += " ";
    t += p.texto;
    fim = p.xs[p.xs.length - 1]!;
  }
  return t.trim();
};

export function marcadorDa(l: Linha): Marcador | null {
  const t = textoDaLinha(l);
  const s = t.match(SINAL);
  if (s && t.length > s[0].length) return { tipo: "sinal", escrito: s[1]!, letras: s[0].length };
  // O "o" da Courier New é a bolinha vazia do Word.
  const p0 = l.pedacos[0]!;
  const o = p0.texto.trim() === "o" && p0.letra.mono && l.pedacos.length > 1 ? t.match(LETRA_O) : null;
  if (o) return { tipo: "sinal", escrito: "o", letras: o[0].length };
  const d = t.match(TRACO);
  if (d) return { tipo: "sinal", escrito: d[1]!, letras: d[0].length };
  const n = t.match(NUMERO);
  if (n && /[.)–-]$/.test(n[1]!.trim()) && t.length > n[0].length && (/\s$/.test(n[0]) || /[)]$/.test(n[1]!)) && !/^[A-Z]\.\s*[A-Z]\./.test(t)) return { tipo: "numero", escrito: n[1]!.trim(), letras: n[0].length };
  return null;
}

/** A linha abre uma nota de rodapé: um número pequeno, no alto, e o texto. */
export function abreNota(l: Linha): boolean {
  const p = l.pedacos[0]!;
  return l.pedacos.length > 1 && /^\d{1,3}$/.test(p.texto.trim()) && p.tamanho <= l.tamanho * 0.85 && p.base < l.base - l.tamanho * 0.1;
}

/** Onde começa o texto depois do marcador. */
export function xDepoisDoMarcador(l: Linha, letras: number): number {
  let conta = 0;
  let fim: number | null = null;
  for (const p of l.pedacos) {
    if (fim !== null && p.xs[0]! - fim > p.tamanho * 0.15) conta++;
    for (let i = 0; i < p.texto.length; i++) {
      if (conta >= letras && p.texto[i] !== " ") return p.xs[i]!;
      conta++;
    }
    fim = p.xs[p.xs.length - 1]!;
  }
  return l.x1;
}

const larguraDaPrimeira = (l: Linha) => {
  const p = l.pedacos[0]!;
  const n = p.texto.search(/\s/);
  return n < 0 ? (p.xs[p.xs.length - 1]! - p.xs[0]!) : p.xs[n]! - p.xs[0]!;
};
const negrito = (l: Linha) => {
  const total = l.pedacos.reduce((s, p) => s + p.texto.length, 0);
  return l.pedacos.reduce((s, p) => s + (p.letra.negrito ? p.texto.length : 0), 0) > total * 0.85;
};
/** "Introdução ........ 5": cada linha de um sumário é um parágrafo. */
const DE_SUMARIO = /(?:[.·…_]\s?){4,}\s*[\dIVXLCivxlc]{1,6}$/;
const FIM_DE_FRASE = /[.!?:;…][)"”»’]?$/u;

/** A distância normal entre duas linhas seguidas da mesma letra. */
export function passoComum(linhas: Linha[]): number {
  const ds: number[] = [];
  for (let i = 1; i < linhas.length; i++) {
    const [a, b] = [linhas[i - 1]!, linhas[i]!];
    const d = b.base - a.base;
    if (Math.abs(a.tamanho - b.tamanho) <= 0.5 && d > a.tamanho * 0.8 && d < a.tamanho * 2.6) ds.push(d / a.tamanho);
  }
  if (!ds.length) return 1.3;
  ds.sort((a, b) => a - b);
  // Entre parágrafos a distância é maior: vale a menor que se repete.
  for (const d of ds) if (ds.filter((o) => Math.abs(o - d) < 0.06).length >= Math.max(1, ds.length * 0.2)) return mediana(ds.filter((o) => Math.abs(o - d) < 0.08));
  return ds[0]!;
}

export interface Limites {
  x1: number;
  x2: number;
}

export function emParagrafos(linhas: Linha[], limites: Limites, corpo: number, passoDoTexto?: number): ParagrafoCru[] {
  if (!linhas.length) return [];
  const passo = passoDoTexto ?? passoComum(linhas);
  // Primeiro, onde há um espaço maior, muda o tamanho da letra ou começa um item.
  const blocos: Linha[][] = [[linhas[0]!]];
  for (let i = 1; i < linhas.length; i++) {
    const [a, b] = [linhas[i - 1]!, linhas[i]!];
    const d = (b.base - a.base) / Math.max(a.tamanho, b.tamanho);
    const mudou = Math.abs(a.tamanho - b.tamanho) > Math.max(0.6, corpo * 0.07);
    const grande = a.tamanho > corpo * 1.15 && !mudou;
    const folga = grande ? Math.max(passo, 1.2) * 1.3 : passo * 1.22;
    if (d > folga || d < 0.3 || mudou || (negrito(a) !== negrito(b) && (b.x2 < limites.x2 - b.tamanho * 3 || a.x2 < limites.x2 - a.tamanho * 3))) blocos.push([b]);
    else blocos[blocos.length - 1]!.push(b);
  }
  return blocos.flatMap((b) => partirBloco(b, limites, corpo));
}

/** Um endereço, uma assinatura, um verso: linhas de tamanhos diferentes que começam todas com maiúscula ou número. */
export function saoLinhasSoltas(linhas: Linha[]): boolean {
  if (linhas.length < 3) return false;
  const textos = linhas.map(textoDaLinha);
  const fins = linhas.map((l) => l.x2);
  return Math.max(...fins) - Math.min(...fins) > linhas[0]!.tamanho * 1.5 && textos.every((t) => /^["“(]?[\p{Lu}\d]/u.test(t) && !/[-\u2010\u00ad]$/.test(t)) && !textos.every((t) => t === t.toUpperCase());
}

function partirBloco(bloco: Linha[], limites: Limites, corpo: number): ParagrafoCru[] {
  const esq = Math.min(...bloco.map((l) => l.x1));
  const direitas = bloco.map((l) => l.x2);
  const dir = Math.max(...direitas);
  const em = bloco[0]!.tamanho;
  const naEsquerda = bloco.filter((l) => l.x1 - esq < em * 0.6).length;
  const marcadores = bloco.map(marcadorDa);
  const pendente = bloco.length >= 2 && bloco[0]!.x1 - esq < em * 0.6 && bloco.length - naEsquerda >= naEsquerda && !marcadores[0];
  const centrado = bloco.length > 1 && bloco.some((l) => l.x1 - esq > em) && bloco.every((l) => Math.abs((l.x1 + l.x2) / 2 - (bloco[0]!.x1 + bloco[0]!.x2) / 2) < 2.5);
  const titulo = em > corpo * 1.15 || (bloco.length <= 3 && bloco.every(negrito));
  const soltas = !titulo && !centrado && saoLinhasSoltas(bloco);
  const saida: Linha[][] = [[bloco[0]!]];
  let itemAberto = marcadores[0];
  for (let i = 1; i < bloco.length; i++) {
    const [a, b] = [bloco[i - 1]!, bloco[i]!];
    const m = marcadores[i];
    const cabe = dir - a.x2 > larguraDaPrimeira(b) + em * 0.35;
    const cortada = /[\p{L}][-\u2010\u00ad]$/u.test(textoDaLinha(a));
    let abre = (abreNota(b) && !cortada) || DE_SUMARIO.test(textoDaLinha(a));
    if (!abre && m && !cortada) {
      const seguinte = bloco[i + 1];
      const pendura = !!seguinte && seguinte.x1 > b.x1 + em * 0.6;
      abre = (m.tipo === "sinal" && !/[-–]/.test(m.escrito)) || !!itemAberto || cabe || pendura || FIM_DE_FRASE.test(textoDaLinha(a));
      if (/[-–]/.test(m.escrito) && !itemAberto && !cabe && !FIM_DE_FRASE.test(textoDaLinha(a))) abre = false;
    }
    if (soltas) abre = true;
    if (!abre && !cortada && !centrado) {
      if (pendente) abre = b.x1 - esq < em * 0.6 && a.x1 - esq >= em * 0.6;
      else if (!itemAberto && b.x1 - esq > em * 0.7 && naEsquerda > 0 && (a.x1 - esq < em * 0.6 || Math.abs(a.x1 - b.x1) < 1.5)) abre = true;
      if (!abre && cabe && !titulo) abre = true;
      if (!abre && titulo && cabe && FIM_DE_FRASE.test(textoDaLinha(a))) abre = true;
    }
    if (abre) {
      saida.push([b]);
      itemAberto = m;
    } else saida[saida.length - 1]!.push(b);
  }
  return saida.map((ls) => medir(ls, limites, dir));
}

/** O alinhamento e os recuos de um parágrafo já formado. */
export function medir(linhas: Linha[], limites: Limites, dirDoBloco = limites.x2): ParagrafoCru {
  const em = linhas[0]!.tamanho;
  const marcador = marcadorDa(linhas[0]!);
  const doMeio = linhas.slice(1);
  const esqResto = doMeio.length ? Math.min(...doMeio.map((l) => l.x1)) : linhas[0]!.x1;
  const largura = limites.x2 - limites.x1;
  const passos = linhas.slice(1).map((l, i) => l.base - linhas[i]!.base).filter((d) => d > 0);
  let alinhamento: Alinhamento | null = null;
  const lefts = linhas.map((l) => l.x1);
  const rights = linhas.map((l) => l.x2);
  const junto = (ns: number[], f: number) => Math.max(...ns) - Math.min(...ns) <= f;
  const meios = linhas.map((l) => (l.x1 + l.x2) / 2);
  const noMeio = Math.abs(meios[0]! - (limites.x1 + limites.x2) / 2) < Math.max(3, largura * 0.012);
  if (linhas.length === 1) {
    const l = linhas[0]!;
    const sobraE = l.x1 - limites.x1;
    const sobraD = limites.x2 - l.x2;
    if (sobraE > em * 1.5 && sobraD > em * 1.5 && noMeio) alinhamento = "centro";
    else if (sobraE > largura * 0.3 && sobraD < 2) alinhamento = "direita";
    else if (sobraD > em * 1.5) alinhamento = null;
  } else if (!junto(lefts.slice(1), 1.5) && junto(meios, 2.5) && !junto(rights, 2.5)) alinhamento = "centro";
  else if (linhas.length === 2 && Math.abs(lefts[0]! - lefts[1]!) > em && junto(meios, 2) && noMeio) alinhamento = "centro";
  else if (!junto(lefts, em) && junto(rights, 1.5) && linhas.length > 2 && !junto(lefts.slice(1), 2)) alinhamento = "direita";
  else if (linhas.length >= 3 && junto(rights.slice(0, -1), 1.6) && rights[rights.length - 1]! <= rights[0]! + 1.6) alinhamento = "justificado";
  else if (linhas.length === 2 && Math.abs(rights[0]! - limites.x2) < 1.2) alinhamento = null;
  else if (linhas.length >= 3) alinhamento = "esquerda";

  const centro = alinhamento === "centro" || alinhamento === "direita";
  const esquerda = centro ? 0 : Math.max(0, esqResto - limites.x1);
  let primeira = centro ? 0 : linhas[0]!.x1 - esqResto;
  if (Math.abs(primeira) < 2) primeira = 0;
  const ultima = linhas[linhas.length - 1]!;
  return {
    linhas,
    marcador,
    alinhamento,
    esquerda: esquerda < 2 ? 0 : esquerda,
    primeira,
    passo: passos.length ? mediana(passos) / em : null,
    cheio: ultima.x2 > Math.min(limites.x2, Math.max(dirDoBloco, limites.x2 - em * 3)) - em * 2.5,
    recuado: primeira > em * 0.7,
  };
}
