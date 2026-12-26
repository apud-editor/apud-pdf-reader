// Das linhas ao texto corrido: emenda as palavras cortadas, põe os espaços e guarda a cara de cada trecho.
import { deMatematica } from "../ler/letras.ts";
import type { Pedaco } from "../ler/tipos.ts";
import type { Estilo, Trecho } from "./documento.ts";
import { meio, type Linha } from "./linhas.ts";

/** As palavras do PDF inteiro, para decidir se "guarda-" + "chuva" leva hífen. */
export class Vocabulario {
  #palavras = new Set<string>();
  juntar(texto: string): void {
    for (const m of texto.toLowerCase().matchAll(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu)) this.#palavras.add(m[0]);
  }
  tem(p: string): boolean {
    return this.#palavras.has(p.toLowerCase());
  }
}

const HIFEN = /[-\u2010\u00ad]$/;
const PRONOMES = /^(?:me|te|se|lhe|lhes|nos|vos|o|a|os|as|lo|la|los|las|no|na|nas)$/iu;

const emMaiusculas = (t: string) => t === t.toUpperCase();
const SILABA = /[AEIOUÁÉÍÓÚÂÊÔÃÕÀÜY]/;

/** Como emendar uma palavra cortada no fim da linha: com hífen ou sem. */
export function emendar(antes: string, depois: string, vocabulario: Vocabulario): string {
  const a = antes.match(/([\p{L}\p{M}\d]+)[-\u2010\u00ad]$/u)?.[1];
  const d = depois.match(/^([\p{L}\p{M}\d]+)((?:-[\p{L}\p{M}]+)*)/u);
  const sem = antes.replace(HIFEN, "");
  const com = `${sem}-`;
  if (!a || !d) return com;
  const b = d[1]!;
  // O hífen discreto (U+2010) e o invisível (U+00AD) só existem para cortar palavras.
  if (/[\u2010\u00ad]$/.test(antes)) return vocabulario.tem(`${a}-${b}`) && !vocabulario.tem(a + b) ? com : sem;
  if (/\d$/.test(a) || /^\d/.test(b)) return com;
  // Num título todo em maiúsculas, "CRESCIMEN-" e "TO" são uma palavra; em "PUC-SP" e "Norte-Sul", o hífen é de quem escreveu.
  if (/^\p{Lu}/u.test(b) && !(emMaiusculas(a) && emMaiusculas(b) && (vocabulario.tem(a + b) || (SILABA.test(a) && SILABA.test(b) && b.length > 2)))) return com;
  if (vocabulario.tem(a + b)) return sem;
  if (vocabulario.tem(`${a}-${b}`)) return com;
  if (/^feiras?$/iu.test(b) || /^(?:pré|pós|pró|recém|além|aquém|vice)$/iu.test(a)) return com;
  if (PRONOMES.test(b)) {
    if (/[áéíóúâêô]$/iu.test(a) && /^[ln]?[oa]s?$/iu.test(b)) return com;
    if (/^lhes?$/iu.test(b)) return com;
    if (/^(?:me|te|se|nos|vos)$/iu.test(b) && a.length >= 4 && /(?:[ae]|ou|[ae]m|[aei]r)$/iu.test(a)) return com;
  }
  return sem;
}

export function estiloDo(p: Pedaco, linha: { tamanho: number; base: number }): Estilo {
  // Na letra inclinada das contas, a vírgula de "2,76" é reta.
  const letra = p.letra.italico && deMatematica(p.letra) && !/\p{L}/u.test(p.texto) ? { ...p.letra, italico: false } : p.letra;
  const e: Estilo = { letra, tamanho: meio(p.tamanho), cor: p.cor };
  const sobe = linha.base - p.base;
  // Numa fórmula, até o sinal sobe ou desce com o número. A linha do f′ já é desenhada no alto.
  if (p.tamanho <= linha.tamanho * 0.85 && (p.deFormula ? !/^[′″]+$/.test(p.texto) : /[\p{L}\p{N}*†‡§+−-]/u.test(p.texto))) {
    if (sobe > linha.tamanho * 0.14) e.posicao = "sobre";
    else if (sobe < -linha.tamanho * 0.06) e.posicao = "sob";
    if (e.posicao) e.tamanho = linha.tamanho;
  }
  if (p.sublinhado) e.sublinhado = true;
  if (p.riscado) e.riscado = true;
  if (p.fundo) e.fundo = p.fundo;
  if (p.grifo) e.grifo = p.grifo;
  if (p.sobreFaixa) e.sobreFaixa = true;
  if (p.link) e.link = p.link;
  if (p.comentarios) e.comentarios = p.comentarios;
  return e;
}

export function mesmoEstilo(a: Estilo, b: Estilo): boolean {
  return a.tamanho === b.tamanho && a.cor === b.cor && a.letra.nome === b.letra.nome && a.letra.negrito === b.letra.negrito && a.letra.italico === b.letra.italico && !a.sublinhado === !b.sublinhado && !a.riscado === !b.riscado && a.posicao === b.posicao && a.fundo === b.fundo && a.grifo === b.grifo && !a.sobreFaixa === !b.sobreFaixa && JSON.stringify(a.link) === JSON.stringify(b.link) && a.comentarios?.join() === b.comentarios?.join();
}

export function acrescentar(trechos: Trecho[], texto: string, estilo: Estilo): void {
  if (!texto) return;
  const u = trechos[trechos.length - 1];
  if (u?.tipo === "texto" && mesmoEstilo(u.estilo, estilo)) u.texto += texto;
  else trechos.push({ tipo: "texto", texto, estilo });
}

export function terminaEmEspaco(trechos: Trecho[]): boolean {
  const u = trechos[trechos.length - 1];
  return !u || u.tipo === "tab" || u.tipo === "quebra" || (u.tipo === "texto" && /\s$/.test(u.texto));
}

export interface ComoEscrever {
  vocabulario: Vocabulario;
  /** Diz se depois da linha a pessoa quis quebrar, sem abrir outro parágrafo. */
  quebraDepois?: (i: number) => boolean;
  /** Vão largo dentro da linha vira tabulação. Em texto justificado, os espaços é que esticam: só vale depois do número que abre o parágrafo. */
  tabulacoes?: boolean | "numero";
}

/** O vão dentro da linha a partir do qual ele é uma tabulação, e não um espaço. */
export const vaoDeTabulacao = (l: Linha) => Math.max(l.tamanho * 2.2, 18);

export function escreverLinhas(linhas: Linha[], como: ComoEscrever, em: Trecho[] = []): Trecho[] {
  linhas.forEach((l, i) => {
    let fim: number | null = null;
    l.pedacos.forEach((p, k) => {
      const e = estiloDo(p, l);
      // Sem o desenho, ficam as palavras da fórmula.
      let texto = p.formula && !p.formula.imagem ? p.formula.palavras : p.texto;
      if (p.nota !== undefined) {
        em.push({ tipo: "nota", nota: p.nota });
        fim = p.xs[p.xs.length - 1]!;
        return;
      }
      if (k === 0 && i > 0) {
        const u = em[em.length - 1];
        if (como.quebraDepois?.(i - 1)) em.push({ tipo: "quebra" });
        else if (u?.tipo === "texto" && HIFEN.test(u.texto) && /^[\p{L}\d]/u.test(texto) && /[\p{L}\d][-\u2010\u00ad]$/u.test(u.texto)) {
          const seguinte = l.pedacos.slice(k).map((q) => q.texto).join("");
          u.texto = u.texto.slice(0, -(u.texto.match(/[\p{L}\p{M}\d]+[-\u2010\u00ad]$/u)?.[0].length ?? 1)) + emendar(u.texto.match(/[\p{L}\p{M}\d]+[-\u2010\u00ad]$/u)?.[0] ?? u.texto, seguinte, como.vocabulario);
        } else if (!terminaEmEspaco(em)) espaco(em, e);
      } else if (fim !== null) {
        const vao = p.xs[0]! - fim;
        if ((como.tabulacoes === true || (como.tabulacoes === "numero" && i === 0 && k === 1 && /^[\d.()a-zA-Z]{1,6}\s*$/.test(l.pedacos[0]!.texto))) && vao > vaoDeTabulacao(l)) {
          tirarEspaco(em);
          em.push({ tipo: "tab" });
        } else if (vao > Math.max(p.tamanho, l.tamanho * 0.7) * 0.15 && !terminaEmEspaco(em) && !/^\s/.test(texto)) espaco(em, e);
      }
      fim = p.xs[p.xs.length - 1]!;
      if (p.formula?.imagem) {
        const f = p.formula;
        em.push({ tipo: "formula", imagem: f.imagem!, largura: f.x2 - f.x1, altura: f.y2 - f.y1, desce: f.y2 - p.base, alt: f.palavras, estilo: e });
        return;
      }
      if (terminaEmEspaco(em)) texto = texto.replace(/^\s+/, "");
      // O hífen invisível no meio da linha foi desenhado: é um hífen.
      texto = k === l.pedacos.length - 1 ? texto.replace(/\u00ad(?!$)/g, "-") : texto.replace(/\u00ad/g, "-");
      acrescentar(em, texto, e);
    });
  });
  // Um hífen de corte que sobrou no fim é um hífen comum.
  const u = em[em.length - 1];
  if (u?.tipo === "texto") u.texto = u.texto.replace(/[\u00ad\u2010]$/, "-");
  return em;
}

/** O espaço entre dois trechos fica com o de antes, menos quando o de antes tem sublinhado, grifo ou link. */
function espaco(em: Trecho[], seguinte: Estilo): void {
  const u = em[em.length - 1];
  const enfeitado = (e: Estilo) => !!(e.sublinhado || e.link || e.fundo || e.grifo || e.posicao || e.riscado);
  if (u?.tipo !== "texto" || (enfeitado(u.estilo) && !mesmoEstilo(u.estilo, seguinte))) {
    const { sublinhado: _s, riscado: _r, posicao: _p, fundo: _f, grifo: _g, link: _l, comentarios: _c, ...liso } = seguinte;
    em.push({ tipo: "texto", texto: " ", estilo: enfeitado(seguinte) ? liso : seguinte });
  } else u.texto += " ";
}

function tirarEspaco(em: Trecho[]): void {
  const u = em[em.length - 1];
  if (u?.tipo === "texto") u.texto = u.texto.replace(/\s+$/, "");
}

const PONTILHADO = /\s*(?:[.·…_]\s?){4,}\s*$/;

/** "Introdução ........ 5" vira o texto, uma tabulação pontilhada e o número. */
export function pontilhar(trechos: Trecho[]): boolean {
  const junto = trechos.map((t) => (t.tipo === "texto" ? t.texto : t.tipo === "tab" ? "\t" : t.tipo === "formula" ? "\ufffc" : "\n")).join("");
  const m = junto.match(/^(.*?\S)\s*\t?\s*(?:[.·…_]\s?){4,}\s*\t?\s*([\dIVXLCivxlc]{1,6})\s*$/s);
  if (!m) return false;
  const numero = m[2]!;
  const u = trechos.findLast((t) => t.tipo === "texto" && t.texto.trim());
  if (u?.tipo !== "texto") return false;
  const estiloDoNumero = u.estilo;
  let tirar = junto.length - m[1]!.length;
  while (tirar > 0 && trechos.length) {
    const f = trechos[trechos.length - 1]!;
    const n = f.tipo === "texto" ? f.texto.length : 1;
    if (n <= tirar) trechos.pop();
    else if (f.tipo === "texto") f.texto = f.texto.slice(0, n - tirar);
    tirar -= n;
  }
  const antes = trechos[trechos.length - 1];
  if (antes?.tipo === "texto") antes.texto = antes.texto.replace(PONTILHADO, "");
  trechos.push({ tipo: "tab" });
  acrescentar(trechos, numero, estiloDoNumero);
  return true;
}
