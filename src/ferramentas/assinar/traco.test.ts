import { expect, it } from "vitest";
import { iniciais } from "./letras.ts";
import { caminho, longe } from "./traco.ts";

it("o traço passa liso pelos pontos do meio, começa no primeiro e acaba no último", () => {
  const pontos = [0, 10, 20, 30].map((x) => ({ x, y: x % 20 }));
  expect(caminho(pontos)).toBe("M0 0Q10 10 15 5Q20 0 25 5L30 10");
  expect(caminho(pontos.slice(0, 2))).toBe("M0 0L10 10");
});

it("um ponto sozinho é um pingo, e o tremor da mão não conta", () => {
  expect(caminho([{ x: 5, y: 6 }])).toBe("M5 6h.01");
  expect(caminho([])).toBe("");
  expect([longe({ x: 0, y: 0 }, { x: 1, y: 1 }), longe({ x: 0, y: 0 }, { x: 2, y: 1 })]).toEqual([false, true]);
});

it("as iniciais, para a rubrica", () => {
  expect(["Joana Prates", " joana  da Silva Prates ", "Érico", "Maria dos Santos e Souza", ""].map(iniciais)).toEqual(["JP", "JSP", "É", "MSS", ""]);
});
