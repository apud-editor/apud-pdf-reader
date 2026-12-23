import { expect, it } from "vitest";
import { amostra } from "./medidor.ts";

it("mede todas as páginas, ou cem espalhadas num PDF comprido", () => {
  expect(amostra(3)).toEqual([1, 2, 3]);
  const de700 = amostra(700);
  expect([de700.length, de700[0], de700.at(-1), new Set(de700).size]).toEqual([100, 1, 700, 100]);
});
