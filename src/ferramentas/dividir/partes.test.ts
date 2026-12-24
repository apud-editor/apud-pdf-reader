import { expect, it } from "vitest";
import { cortar, cortesDe, partesDe, type Opcoes } from "./partes.ts";

const pdf = { caminho: "a.pdf", paginas: 7 };
const opcoes = (mais: Partial<Opcoes> = {}): Opcoes => ({ modo: "escolho", cortes: null, cada: 2, ...mais });

it("começa com um corte no meio; um PDF de uma página não tem onde cortar", () => {
  expect(cortesDe({ ...pdf, paginas: 6 }, opcoes())).toEqual([3]);
  expect(partesDe({ ...pdf, paginas: 1 }, opcoes())).toEqual([{ de: 1, ate: 1 }]);
});

it("de tantas em tantas: a última parte leva o que sobra, e nenhuma sai vazia", () => {
  const tantas = (cada: number) => partesDe(pdf, opcoes({ modo: "tantas", cada })).map(({ de, ate }) => `${de}-${ate}`);
  expect(tantas(2)).toEqual(["1-2", "3-4", "5-6", "7-7"]);
  expect(tantas(7)).toEqual(["1-7"]);
  expect(tantas(1)).toHaveLength(7);
});

it("cada página fica em uma parte, e só em uma", () => {
  for (const cada of [1, 2, 3, 4, 5, 6]) {
    const paginas = partesDe(pdf, opcoes({ modo: "tantas", cada })).flatMap(({ de, ate }) => Array.from({ length: ate - de + 1 }, (_, i) => de + i));
    expect(paginas).toEqual([1, 2, 3, 4, 5, 6, 7]);
  }
});

it("a tesoura põe e tira o corte, a partir do que está na tela", () => {
  let o = opcoes({ modo: "tantas", cada: 3 });
  o = { ...o, ...cortar(pdf, o, 1) };
  expect([o.modo, cortesDe(pdf, o)]).toEqual(["escolho", [1, 3, 6]]);
  o = { ...o, ...cortar(pdf, o, 3) };
  expect(cortesDe(pdf, o)).toEqual([1, 6]);
});

it("os cortes de um PDF não valem para o seguinte", () => {
  const o = { ...opcoes(), ...cortar(pdf, opcoes(), 1) };
  expect(cortesDe({ caminho: "b.pdf", paginas: 4 }, o)).toEqual([2]);
});
