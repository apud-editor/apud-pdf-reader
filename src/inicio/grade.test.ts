import { expect, it } from "vitest";
import { colunasEm, faixaVisivel, linhasDe, lugarDe } from "./grade.ts";

it("cabem as mesmas colunas do protótipo", () => {
  expect(colunasEm(1092, "miniaturas")).toBe(6);
  expect(colunasEm(656, "miniaturas")).toBe(3);
  expect(colunasEm(100, "miniaturas")).toBe(1);
  expect(colunasEm(1092, "lista")).toBe(1);
});

it("a primeira e a última coluna encostam nas beiradas", () => {
  expect(lugarDe(0, 1092, "miniaturas")).toEqual({ x: 0, y: 0 });
  expect(lugarDe(5, 1092, "miniaturas")).toEqual({ x: 942, y: 0 });
  expect(lugarDe(6, 1092, "miniaturas")).toEqual({ x: 0, y: 308 });
});

it("com milhares de PDFs, só os de perto da vista existem", () => {
  const { de, ate } = faixaVisivel(100_000, 900, 6, "miniaturas");
  expect(ate - de).toBeLessThan(50);
  expect(lugarDe(de, 1092, "miniaturas").y).toBeLessThan(100_000);
  expect(lugarDe(ate, 1092, "miniaturas").y).toBeGreaterThan(100_900);
  expect(linhasDe(13, 6)).toBe(3);
});
