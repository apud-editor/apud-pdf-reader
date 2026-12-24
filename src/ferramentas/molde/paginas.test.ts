import { expect, it } from "vitest";
import { dizerPaginas, escreverPaginas, lerPaginas } from "./paginas.ts";

const lidas = (texto: string, total = 12) => {
  const { paginas, erro } = lerPaginas(texto, total);
  expect(erro).toBeUndefined();
  return paginas;
};

it("lê o que a pessoa escreve, de vários jeitos", () => {
  expect(lidas("1-3, 7")).toEqual([1, 2, 3, 7]);
  for (const jeito of ["1 - 3 , 7", "1 a 3; 7", "1 até 3 e 7", "1–3 7", "3-1,7,7", "7, 2, 1-3,"]) expect(lidas(jeito), jeito).toEqual([1, 2, 3, 7]);
  expect(lidas("  ")).toEqual([]);
  expect(lidas("12")).toEqual([12]);
});

it("diz o que está errado, sem adivinhar", () => {
  expect(lerPaginas("1-20", 12).erro).toBe("Este PDF vai até a página 12.");
  expect(lerPaginas("2", 1).erro).toBe("Este PDF só tem uma página.");
  expect(lerPaginas("0-3", 12).erro).toBe("A primeira página é a 1.");
  for (const x of ["abc", "1-", "-3", "1-3-5", "1.5"]) expect(lerPaginas(x, 12).erro, x).toBe("Escreva assim: 1-3, 7.");
  // O que deu para entender continua marcado.
  expect(lerPaginas("2, 4-9", 6)).toEqual({ paginas: [2, 4, 5, 6], erro: "Este PDF vai até a página 6." });
  // Um número enorme não trava o programa.
  expect(lerPaginas("1-99999999999", 12).erro).toBeTruthy();
});

it("escreve do jeito mais curto, e o que escreve se lê de volta", () => {
  expect(escreverPaginas([7, 1, 2, 3, 3])).toBe("1-3, 7");
  expect(escreverPaginas([])).toBe("");
  expect(escreverPaginas([4, 5])).toBe("4-5");
  expect(lidas(escreverPaginas([1, 3, 4, 9, 10, 11]))).toEqual([1, 3, 4, 9, 10, 11]);
});

it("diz as páginas numa frase curta", () => {
  const casos: [number[], string][] = [
    [[3], "p. 3"],
    [[2, 1], "p. 1 e 2"],
    [[1, 2, 3, 4], "p. 1 a 4"],
    [[1, 4, 6], "p. 1, 4 e 6"],
    [[1, 2, 3, 7], "p. 1 a 3 e 7"],
    [[1, 3, 5, 7], "p. 1, 3 e mais 2"],
    [[1, 2, 3, 5, 7, 9, 10, 11], "p. 1 a 3, 5 e mais 4"],
  ];
  for (const [paginas, frase] of casos) expect(dizerPaginas(paginas)).toBe(frase);
});
