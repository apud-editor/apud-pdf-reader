// @vitest-environment node
import { describe, expect, it } from "vitest";
import { asDeLinhasIguais, completarLinhas } from "./linhas.ts";
import type { Palavra } from "./palavras.ts";

/** Cada palavra: o texto, onde começa e em que linha está. Uma letra tem cinco pontos de largura. */
const palavras = (...ps: [texto: string, x: number, linha: number][]): Palavra[] =>
  ps.map(([texto, x, linha]) => ({ chave: texto, texto, pagina: 0, caixas: [{ pagina: 0, x1: x, y1: linha * 20, x2: x + texto.length * 5, y2: linha * 20 + 10 }], colada: false, abre: false, letras: true }));
const textos = (ps: readonly Palavra[], quais: ReadonlySet<number>) => [...quais].sort((x, y) => x - y).map((i) => ps[i]!.texto);

describe("a mesma linha, lida em outra ordem", () => {
  it("duas colunas gravadas uma depois da outra, ou linha por linha: nada mudou", () => {
    const a = palavras(["pera", 0, 1], ["uva", 0, 2], ["dois", 200, 1], ["três", 200, 2]);
    const b = palavras(["pera", 0, 1], ["dois", 200, 1], ["uva", 0, 2], ["três", 200, 2]);
    const iguais = asDeLinhasIguais(a, b, [[0]], { par: new Int32Array(a.length).fill(-1), rap: new Int32Array(b.length).fill(-1), contadas: { a: new Uint8Array(a.length), b: new Uint8Array(b.length) } });
    expect([iguais.a.size, iguais.b.size]).toEqual([4, 4]);
  });

  it("o valor que passou à coluna do lado não está na mesma linha", () => {
    const a = palavras(["pera", 0, 1], ["dois", 200, 1], ["uva", 0, 2], ["três", 200, 2]);
    const b = palavras(["pera", 0, 1], ["dois", 240, 1], ["uva", 0, 2], ["três", 200, 2]);
    expect(textos(a, asDeLinhasIguais(a, b, [[0]], { par: new Int32Array(a.length).fill(-1), rap: new Int32Array(b.length).fill(-1), contadas: { a: new Uint8Array(a.length), b: new Uint8Array(b.length) } }).a)).toEqual(["uva", "três"]);
  });
});

describe("a metade que falta da linha", () => {
  const a = palavras(["Entrada", 0, 1], ["Cozinha", 0, 2], ["Saída", 120, 1], ["Sala", 120, 2]);
  const linha = palavras(["Entrada", 0, 1], ["Saída", 120, 1], ["Cozinha", 0, 2], ["Sala", 120, 2]);
  it("casa com a do outro, se a primeira metade casou", () => {
    expect(completarLinhas(a, linha, Int32Array.of(0, 2, -1, -1), Int32Array.of(0, -1, 1, -1))).toEqual([[2, 1], [3, 3]]);
  });
  it("não casa quando ela é outra palavra, ou está em outro lugar", () => {
    const outra = palavras(["Entrada", 0, 1], ["Fundos", 120, 1], ["Cozinha", 0, 2], ["Sala", 160, 2]);
    expect(completarLinhas(a, outra, Int32Array.of(0, 2, -1, -1), Int32Array.of(0, -1, 1, -1))).toEqual([]);
  });
});
