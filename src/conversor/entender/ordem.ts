// A ordem de leitura de uma página: onde o texto está em colunas, e qual vem antes.
import type { Caixa } from "../ler/tipos.ts";
import { altura, juntarTodas, largura } from "../ler/tipos.ts";
import { mediana } from "./linhas.ts";

/** Um segmento de texto, ou um bloco fechado (tabela, figura, quadro). */
export interface Item extends Caixa {
  texto: string | null;
  tamanho: number;
}

export interface Regiao<T extends Item> extends Caixa {
  itens: T[];
  /** Quantas colunas lado a lado há neste pedaço da página, e qual é esta. */
  colunas: number;
  indice: number;
  vao: number;
  /** As colunas têm quase a mesma largura: no Word, viram colunas também. */
  iguais: boolean;
  /** As larguras são diferentes, ou há cor atrás: no Word, ficam lado a lado numa tabela sem bordas. */
  lado?: Lado;
}

export interface Lado {
  /** Quais regiões são do mesmo conjunto. */
  conjunto: number;
  x1: number;
  x2: number;
  /** De onde até onde vai o texto dele. */
  texto: { x1: number; x2: number };
  cor?: string;
}

let conjuntos = 0;

export interface Ordem<T extends Item> {
  regioes: Regiao<T>[];
  /** O desenho da página não deixa certeza de que a ordem é esta. */
  incerta: boolean;
}

interface Faixa<T> {
  y1: number;
  y2: number;
  itens: T[];
}

function emFaixas<T extends Item>(itens: T[]): Faixa<T>[] {
  const faixas: Faixa<T>[] = [];
  for (const i of [...itens].sort((a, b) => a.y1 - b.y1)) {
    const f = faixas[faixas.length - 1];
    if (f && i.y1 < f.y2 - Math.min(altura(i), f.y2 - f.y1) * 0.35) {
      f.itens.push(i);
      f.y2 = Math.max(f.y2, i.y2);
    } else faixas.push({ y1: i.y1, y2: i.y2, itens: [i] });
  }
  return faixas;
}

/** Os vãos em pé que nenhum item atravessa. */
function vaos(itens: Caixa[], menor: number): [number, number][] {
  const o = [...itens].sort((a, b) => a.x1 - b.x1);
  const saida: [number, number][] = [];
  let fim = o[0]?.x2 ?? 0;
  for (const i of o.slice(1)) {
    if (i.x1 - fim >= menor) saida.push([fim, i.x1]);
    fim = Math.max(fim, i.x2);
  }
  return saida;
}

function ehColuna<T extends Item>(itens: T[], larguraDaFolha: number): boolean {
  const c = juntarTodas(itens);
  const linhas = itens.filter((i) => i.texto !== null);
  if (itens.some((i) => i.texto === null && altura(i) > 30)) return largura(c) > larguraDaFolha * 0.12;
  // Coluna de verdade tem linhas de texto corrido; nomes curtos em fila são rótulos ou uma tabela.
  return linhas.length >= 3 && largura(c) > larguraDaFolha * 0.12 && mediana(linhas.map((l) => l.texto!.length)) >= 14 && mediana(linhas.map(largura)) > largura(c) * 0.45;
}

export function ordenar<T extends Item>(itens: T[], larguraDaFolha: number, funda = 0): Ordem<T> {
  if (!itens.length) return { regioes: [], incerta: false };
  const corpo = mediana(itens.filter((i) => i.texto !== null).map((i) => i.tamanho)) || 10;
  const faixas = emFaixas(itens);
  const passo = mediana(faixas.slice(1).map((f, i) => f.y1 - faixas[i]!.y1).filter((d) => d < corpo * 2.5)) || corpo * 1.3;
  const regioes: Regiao<T>[] = [];
  let incerta = false;
  let soltos: T[] = [];
  const fecharSoltos = () => {
    if (soltos.length) regioes.push({ ...juntarTodas(soltos), itens: soltos, colunas: 1, indice: 0, vao: 0, iguais: true });
    soltos = [];
  };
  let i = 0;
  while (i < faixas.length) {
    // Até onde, descendo, sobrevive um vão com texto dos dois lados?
    let fim = -1;
    let melhores: [number, number][] = [];
    let junto: T[] = [];
    for (let j = i; j < faixas.length; j++) {
      junto = [...junto, ...faixas[j]!.itens];
      const v = vaos(junto, Math.max(7, corpo * 0.8));
      if (!v.length && junto.length > 1 && faixas.slice(i, j + 1).some((f) => f.itens.length > 1)) break;
      if (!v.length && j > i + 3) break;
      if (v.length) [fim, melhores] = [j, v];
    }
    if (fim < 0) {
      soltos.push(...faixas[i]!.itens);
      i++;
      continue;
    }
    // Um título ou um parágrafo curto só de um lado, antes ou depois, não faz parte das colunas.
    let de = i;
    let ate = fim;
    const deUmLado = (f: Faixa<T>) => melhores.every(([a, b]) => f.itens.every((k) => k.x2 <= a + 0.5) || f.itens.every((k) => k.x1 >= b - 0.5));
    while (de < ate && deUmLado(faixas[de]!) && (faixas[de]!.itens.some((k) => k.tamanho > corpo * 1.12) || faixas[de + 1]!.y1 - faixas[de]!.y1 > passo * 1.6)) de++;
    let corte = ate + 1;
    for (let k = ate; k > de && deUmLado(faixas[k]!); k--) if (faixas[k]!.y1 - faixas[k - 1]!.y1 > passo * 1.45 || faixas[k]!.itens.some((o) => o.tamanho > corpo * 1.12)) corte = k;
    // Mas o que desce por uma coluna já acabada do outro lado é dela: chega até a borda dela sem passar.
    const rabo = faixas.slice(corte, ate + 1).flatMap((f) => f.itens).filter((o) => o.texto !== null);
    const [fimDaPrimeira, comecoDaUltima] = [melhores[0]![0], melhores[melhores.length - 1]![1]];
    const daColuna = rabo.length >= 2 && (rabo.every((o) => o.x1 >= comecoDaUltima - 0.5) || rabo.filter((o) => o.x2 > fimDaPrimeira - corpo * 2.5 && o.x2 <= fimDaPrimeira + 0.5).length >= 2);
    if (daColuna) corte = ate + 1;
    ate = corte - 1;
    const doGrupo = faixas.slice(de, ate + 1).flatMap((f) => f.itens);
    const divisas = vaos(doGrupo, Math.max(7, corpo * 0.8));
    const colunas: T[][] = [];
    let limite = -Infinity;
    for (const [, b] of [...divisas, [0, Infinity] as [number, number]]) {
      const c = doGrupo.filter((k) => k.x1 >= limite - 0.5 && k.x1 < b - 0.5);
      if (c.length) colunas.push(c);
      limite = b;
    }
    const boas = colunas.length >= 2 && colunas.every((c) => ehColuna(c, larguraDaFolha));
    if (!boas) {
      soltos.push(...faixas[i]!.itens);
      i++;
      continue;
    }
    for (let k = i; k < de; k++) soltos.push(...faixas[k]!.itens);
    fecharSoltos();
    const caixas = colunas.map(juntarTodas);
    const larguras = caixas.map(largura);
    const vao = mediana(caixas.slice(1).map((c, k) => c.x1 - caixas[k]!.x2));
    const iguais = Math.max(...larguras) < Math.min(...larguras) * 1.25;
    const conjunto = ++conjuntos;
    colunas.forEach((c, indice) => {
      const dentro = funda < 4 ? ordenar(c, larguraDaFolha, funda + 1) : { regioes: [], incerta: false };
      if (!iguais) {
        // Lado a lado como na página; o que houver em colunas dentro de um lado fica nele, um depois do outro.
        const [a, b] = [caixas[indice - 1], caixas[indice + 1]];
        const lado: Lado = { conjunto, texto: { x1: caixas[indice]!.x1, x2: caixas[indice]!.x2 }, x1: a ? (a.x2 + caixas[indice]!.x1) / 2 : caixas[indice]!.x1, x2: b ? (caixas[indice]!.x2 + b.x1) / 2 : caixas[indice]!.x2 };
        incerta ||= dentro.regioes.some((r) => r.colunas > 1);
        for (const r of dentro.regioes.length ? dentro.regioes : [{ itens: c }]) regioes.push({ ...caixas[indice]!, itens: r.itens, colunas: colunas.length, indice, vao, iguais, lado });
      } else if (dentro.regioes.some((r) => r.colunas > 1)) {
        incerta = true;
        regioes.push(...dentro.regioes);
      } else regioes.push({ ...caixas[indice]!, itens: c, colunas: colunas.length, indice, vao, iguais });
    });
    i = ate + 1;
  }
  fecharSoltos();
  return { regioes, incerta };
}

/** Numa página com faixas coloridas em pé, são elas que dizem onde é cada lado. */
export function ordenarComPaineis<T extends Item>(itens: T[], larguraDaFolha: number, paineis: (Caixa & { cor: string })[]): Ordem<T> {
  const cortes: number[] = [0];
  for (const x of [...paineis.flatMap((p) => [p.x1, p.x2]), larguraDaFolha].sort((a, b) => a - b)) if (x - cortes[cortes.length - 1]! > 20) cortes.push(Math.min(x, larguraDaFolha));
  if (larguraDaFolha - cortes[cortes.length - 1]! <= 20) cortes[cortes.length - 1] = larguraDaFolha;
  const [y1, y2] = [Math.min(...paineis.map((p) => p.y1)), Math.max(...paineis.map((p) => p.y2))];
  const altos = itens.filter((i) => (i.y1 + i.y2) / 2 < y1);
  const baixos = itens.filter((i) => (i.y1 + i.y2) / 2 > y2);
  const meio = itens.filter((i) => !altos.includes(i) && !baixos.includes(i));
  const atravessa = meio.some((i) => cortes.slice(1, -1).some((x) => i.x1 < x - 4 && i.x2 > x + 4));
  if (cortes.length < 3 || atravessa || !meio.length) return ordenar(itens, larguraDaFolha);
  const conjunto = ++conjuntos;
  const saida: Ordem<T> = { regioes: [], incerta: false };
  const juntar = (o: Ordem<T>) => {
    saida.regioes.push(...o.regioes);
    saida.incerta ||= o.incerta;
  };
  juntar(ordenar(altos, larguraDaFolha));
  cortes.slice(1).forEach((x2, indice) => {
    const x1 = cortes[indice]!;
    const dela = meio.filter((i) => (i.x1 + i.x2) / 2 >= x1 && (i.x1 + i.x2) / 2 < x2);
    if (!dela.length) return;
    const c = juntarTodas(dela);
    const caixa = { ...c, x2: Math.max(c.x2, x2 - Math.max(4, c.x1 - x1)) };
    const cor = paineis.find((p) => p.x1 <= x1 + 4 && p.x2 >= x2 - 4)?.cor;
    const dentro = ordenar(dela, larguraDaFolha, 1);
    saida.incerta ||= dentro.regioes.some((r) => r.colunas > 1);
    for (const r of dentro.regioes) saida.regioes.push({ ...caixa, itens: r.itens, colunas: cortes.length - 1, indice, vao: 0, iguais: false, lado: { conjunto, x1, x2, texto: { x1: caixa.x1, x2: caixa.x2 }, ...(cor ? { cor } : {}) } });
  });
  juntar(ordenar(baixos, larguraDaFolha));
  return saida;
}
