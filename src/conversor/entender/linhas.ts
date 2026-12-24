// Dos pedaços soltos às linhas de texto.
import type { Caixa, Pedaco } from "../ler/tipos.ts";
import { caixaDo, encostam } from "../ler/tipos.ts";

/** Pedaços vizinhos na mesma linha. Uma linha pode ter vários segmentos, com um vão entre eles. */
export interface Segmento extends Caixa {
  pedacos: Pedaco[];
  base: number;
  tamanho: number;
}

export interface Linha extends Caixa {
  pedacos: Pedaco[];
  base: number;
  /** O da maior parte das letras. */
  tamanho: number;
}

export const mediana = (ns: number[]): number => {
  if (!ns.length) return 0;
  const o = [...ns].sort((a, b) => a - b);
  return o[Math.floor((o.length - 1) / 2)]!;
};

/** O valor que mais aparece, contando o peso de cada um. */
export function maisComum<T>(itens: Iterable<[T, number]>): T | undefined {
  const soma = new Map<T, number>();
  for (const [v, peso] of itens) soma.set(v, (soma.get(v) ?? 0) + peso);
  let melhor: T | undefined;
  let maior = -1;
  for (const [v, s] of soma) if (s > maior) [melhor, maior] = [v, s];
  return melhor;
}

export const meio = (n: number) => Math.round(n * 2) / 2;

function resumir(pedacos: Pedaco[]): Linha {
  const tamanho = maisComum(pedacos.map((p) => [meio(p.tamanho), p.texto.length] as [number, number])) ?? 0;
  const doTamanho = pedacos.filter((p) => meio(p.tamanho) === tamanho);
  const base = maisComum((doTamanho.length ? doTamanho : pedacos).map((p) => [Math.round(p.base * 10) / 10, p.texto.length] as [number, number])) ?? pedacos[0]!.base;
  const cs = pedacos.map(caixaDo);
  return { pedacos, base, tamanho, x1: Math.min(...cs.map((c) => c.x1)), y1: Math.min(...cs.map((c) => c.y1)), x2: Math.max(...cs.map((c) => c.x2)), y2: Math.max(...cs.map((c) => c.y2)) };
}

export const fazerLinha = (pedacos: Pedaco[]): Linha => resumir([...pedacos].sort((a, b) => a.xs[0]! - b.xs[0]!));

/** Se um pedaço está na mesma linha de texto: à mesma altura, ou como número pequeno acima ou abaixo dela. */
function mesmaAltura(a: { base: number; tamanho: number }, b: { base: number; tamanho: number }): boolean {
  const [maior, menor] = a.tamanho >= b.tamanho ? [a, b] : [b, a];
  const sobe = maior.base - menor.base;
  if (Math.abs(sobe) <= Math.max(0.8, maior.tamanho * 0.12)) return true;
  return menor.tamanho <= maior.tamanho * 0.85 && sobe > -maior.tamanho * 0.35 && sobe < maior.tamanho * 0.62;
}

export function segmentar(textos: Pedaco[], vao = 1.5): Segmento[] {
  const abertos: { pedacos: Pedaco[]; fim: number; base: number; tamanho: number }[] = [];
  const ordenados = [...textos].sort((a, b) => a.xs[0]! - b.xs[0]! || a.base - b.base);
  for (const p of ordenados) {
    const x = p.xs[0]!;
    let melhor: (typeof abertos)[number] | null = null;
    let perto = Infinity;
    for (const s of abertos) {
      const d = x - s.fim;
      const igual = Math.abs(p.base - s.base) <= Math.max(0.8, Math.max(p.tamanho, s.tamanho) * 0.12);
      const limite = igual ? Math.min(Math.max(p.tamanho, s.tamanho), 2 * Math.min(p.tamanho, s.tamanho)) * vao : Math.max(p.tamanho, s.tamanho) * 0.45;
      if (d > limite || d < -Math.min(p.tamanho, s.tamanho) * 0.8 || !mesmaAltura(p, s)) continue;
      const nota = Math.abs(d) + Math.abs(p.base - s.base) * 2;
      if (nota < perto) [melhor, perto] = [s, nota];
    }
    if (!melhor) abertos.push({ pedacos: [p], fim: p.xs[p.xs.length - 1]!, base: p.base, tamanho: p.tamanho });
    else {
      melhor.pedacos.push(p);
      melhor.fim = Math.max(melhor.fim, p.xs[p.xs.length - 1]!);
      if (p.tamanho > melhor.tamanho * 1.1) [melhor.base, melhor.tamanho] = [p.base, p.tamanho];
    }
  }
  return abertos.map((s) => resumir(s.pedacos)).sort((a, b) => a.base - b.base || a.x1 - b.x1);
}

/** Junta os segmentos que estão lado a lado numa linha só. */
export function emLinhas(segmentos: Segmento[]): Linha[] {
  const linhas: Segmento[][] = [];
  for (const s of [...segmentos].sort((a, b) => a.base - b.base || a.x1 - b.x1)) {
    const l = linhas.find((g) => g.every((o) => o.x2 <= s.x1 + 1 || s.x2 <= o.x1 + 1) && g.some((o) => Math.abs(o.base - s.base) <= Math.max(1, Math.min(o.tamanho, s.tamanho) * 0.45)));
    if (l) l.push(s);
    else linhas.push([s]);
  }
  return linhas.map((g) => fazerLinha(g.flatMap((s) => s.pedacos))).sort((a, b) => a.base - b.base);
}

/** As linhas na ordem em que o PDF as escreveu: é a que vale quando ele diz a estrutura. */
export function linhasNaOrdem(textos: Pedaco[]): Linha[] {
  const linhas: Pedaco[][] = [];
  for (const p of textos) {
    const l = linhas[linhas.length - 1];
    const u = l?.[l.length - 1];
    const referencia = l?.reduce((a, b) => (b.tamanho > a.tamanho ? b : a));
    if (l && u && referencia && mesmaAltura(p, referencia) && p.xs[0]! > u.xs[0]! - 1) l.push(p);
    else linhas.push([p]);
  }
  return linhas.map(resumir);
}

/** A letra grande que abre um capítulo e desce por duas ou três linhas volta para a primeira delas. */
export function arrumarCapitular(textos: Pedaco[]): void {
  for (const g of textos) {
    if (g.texto.length > 2 || !/^["“«]?\p{Lu}$/u.test(g.texto)) continue;
    const c = caixaDo(g);
    const ao = textos.filter((p) => p !== g && p.tamanho < g.tamanho / 1.9 && p.xs[0]! >= c.x2 - 2 && p.xs[0]! < c.x2 + g.tamanho * 0.5 && encostam(caixaDo(p), { ...c, x1: 0, x2: 1e4 }));
    const bases = [...new Set(ao.map((p) => Math.round(p.base)))].sort((a, b) => a - b);
    if (bases.length < 2) continue;
    const primeira = ao.reduce((a, b) => (b.base < a.base ? b : a));
    if (primeira.base < c.y1 || !/^[\p{L}]/u.test(primeira.texto)) continue;
    const l = primeira.tamanho * 0.7;
    g.base = primeira.base;
    g.tamanho = primeira.tamanho;
    g.letra = primeira.letra;
    g.cor = primeira.cor;
    g.xs = g.xs.map((_, i) => primeira.xs[0]! - l + (i * l) / (g.xs.length - 1));
  }
}
