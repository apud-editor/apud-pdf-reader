// A ordem de leitura. O Tesseract devolve parágrafos; aqui eles são postos na ordem em que uma pessoa leria
// (uma coluna inteira antes da outra), e as tabelas são reconhecidas para sair com a certeza baixa.
// Tudo aqui trabalha na imagem já arrumada, em que as linhas estão deitadas.
import type { Bloco, Linha, Palavra } from "../contratos/reconhecer.ts";
import type { Caixa } from "./imagem.ts";

/** A maior certeza de uma palavra de tabela: a ordem dela não é de confiar. */
export const CERTEZA_NA_TABELA = 50;

function caixaDe(itens: readonly Caixa[]): Caixa {
  return {
    x1: Math.min(...itens.map((i) => i.x1)),
    y1: Math.min(...itens.map((i) => i.y1)),
    x2: Math.max(...itens.map((i) => i.x2)),
    y2: Math.max(...itens.map((i) => i.y2)),
  };
}

function alturaDoMeio(linhas: readonly Linha[]): number {
  const alturas = linhas.map((l) => caixaDe(l.palavras).y2 - caixaDe(l.palavras).y1).sort((a, b) => a - b);
  return alturas[alturas.length >> 1] ?? 0;
}

/** Corta uma linha onde há um vão grande demais para ser espaço entre palavras: eram duas colunas ou duas células. */
function cortar(linha: Linha, altura: number): Linha[] {
  const partes: Linha[] = [];
  let atual: Palavra[] = [];
  for (const p of linha.palavras) {
    const antes = atual[atual.length - 1];
    if (antes && p.x1 - antes.x2 > altura * 1.8) {
      partes.push({ palavras: atual });
      atual = [];
    }
    atual.push(p);
  }
  if (atual.length) partes.push({ palavras: atual });
  return partes;
}

interface Unidade extends Caixa {
  linhas: Linha[];
}

const unidade = (linhas: Linha[]): Unidade => ({ linhas, ...caixaDe(linhas.flatMap((l) => l.palavras)) });

/** Separa de um parágrafo os pedaços que ficam lado a lado. */
function emColunas(linhas: Linha[]): Unidade[] {
  const grupos: Unidade[] = [];
  for (const linha of linhas) {
    const c = caixaDe(linha.palavras);
    const i = grupos.findIndex((g) => c.x1 < g.x2 && c.x2 > g.x1);
    if (i < 0) grupos.push(unidade([linha]));
    else grupos[i] = unidade([...grupos[i]!.linhas, linha]);
  }
  return grupos;
}

interface Fileira extends Caixa {
  partes: Linha[];
}

/** Junta o que está na mesma altura da página. */
function fileiras(partes: Linha[]): Fileira[] {
  const saida: Fileira[] = [];
  const caixas = partes.map((l) => ({ linha: l, ...caixaDe(l.palavras) })).sort((a, b) => a.y1 + a.y2 - (b.y1 + b.y2));
  for (const c of caixas) {
    const ultima = saida[saida.length - 1];
    const meio = (c.y1 + c.y2) / 2;
    if (ultima && meio < ultima.y2 && meio > ultima.y1) {
      ultima.partes.push(c.linha);
      Object.assign(ultima, caixaDe([ultima, c]));
    } else {
      saida.push({ partes: [c.linha], x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 });
    }
  }
  for (const f of saida) f.partes.sort((a, b) => a.palavras[0]!.x1 - b.palavras[0]!.x1);
  return saida;
}

/**
 * Tabela: duas fileiras seguidas, ou mais, com três células curtas ou mais. Cada uma vira um bloco só,
 * lido fileira por fileira.
 */
function separarTabelas(partes: Linha[], altura: number): { tabelas: Unidade[]; dentro: Set<Palavra> } {
  const tabular = (f: Fileira) => f.partes.length >= 3 && f.partes.reduce((n, p) => n + p.palavras.length, 0) <= f.partes.length * 4;
  const tabelas: Unidade[] = [];
  const dentro = new Set<Palavra>();
  let atual: Fileira[] = [];
  const fechar = () => {
    if (atual.length >= 2) {
      const linhas = atual.map((f) => ({ palavras: f.partes.flatMap((p) => p.palavras) }));
      for (const l of linhas) for (const p of l.palavras) dentro.add(p);
      tabelas.push(unidade(linhas));
    }
    atual = [];
  };
  for (const f of fileiras(partes)) {
    const antes = atual[atual.length - 1];
    if (!tabular(f) || (antes && f.y1 - antes.y2 > altura * 3)) fechar();
    if (tabular(f)) atual.push(f);
  }
  fechar();
  return { tabelas, dentro };
}

/** Os grupos separados por um vão no eixo dado, na ordem. */
function faixas<T extends Caixa>(itens: T[], eixo: "x" | "y", vao: number): T[][] {
  const de = eixo === "x" ? "x1" : "y1";
  const ate = eixo === "x" ? "x2" : "y2";
  const saida: T[][] = [];
  let fim = -Infinity;
  for (const item of [...itens].sort((a, b) => a[de] - b[de])) {
    if (item[de] - fim > vao || !saida.length) saida.push([]);
    saida[saida.length - 1]!.push(item);
    fim = Math.max(fim, item[ate]);
  }
  return saida;
}

/**
 * Corta a página em colunas sempre que um vão a atravessa de cima a baixo. Onde não atravessa (um título que
 * toma a largura toda), corta em faixas deitadas, juntando as seguidas que ainda dividem as mesmas colunas.
 */
function ordenar<T extends Caixa>(itens: T[], vao: number): T[] {
  if (itens.length < 2) return itens;
  const colunas = faixas(itens, "x", vao);
  if (colunas.length > 1) return colunas.flatMap((c) => ordenar(c, vao));
  const deitadas = faixas(itens, "y", 0);
  if (deitadas.length === 1) return [...itens].sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const grupos: T[][] = [];
  for (const faixa of deitadas) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && faixas([...ultimo, ...faixa], "x", vao).length > 1) ultimo.push(...faixa);
    else grupos.push([...faixa]);
  }
  // Se todas voltaram a um grupo só, há colunas, e o corte de cima já teria achado.
  return grupos.flatMap((g) => ordenar(g, vao));
}

export function emOrdemDeLeitura(paragrafos: readonly Linha[][]): Bloco[] {
  const todas = paragrafos.flat().filter((l) => l.palavras.length);
  const altura = alturaDoMeio(todas);
  const cortados = paragrafos.map((p) => p.filter((l) => l.palavras.length).flatMap((l) => cortar(l, altura)));
  const { tabelas, dentro } = separarTabelas(cortados.flat(), altura);
  const unidades = cortados.flatMap((p) => emColunas(p.filter((l) => !dentro.has(l.palavras[0]!))));
  return ordenar([...unidades, ...tabelas], altura * 0.8).map((u) => ({
    linhas: u.linhas.map((l) => ({
      palavras: l.palavras.map((p) => (dentro.has(p) ? { ...p, certeza: Math.min(p.certeza, CERTEZA_NA_TABELA) } : p)),
    })),
  }));
}
