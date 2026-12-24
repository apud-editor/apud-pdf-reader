import { expect, it } from "vitest";
import { clarear, CONTRASTE, contraste, corDoDestaque, corDosPixels, LETRA } from "./cor-da-capa.ts";

const pixels = (...partes: [quantos: number, r: number, g: number, b: number][]) => partes.flatMap(([n, ...cor]) => Array.from({ length: n }, () => [...cor, 255]).flat());
const lida = (css: string) => css.match(/\d+/g)!.map(Number) as unknown as [number, number, number];

it("a letra escura se lê em cima de qualquer cor de capa", () => {
  for (let r = 0; r <= 255; r += 51)
    for (let g = 0; g <= 255; g += 51)
      for (let b = 0; b <= 255; b += 51) expect(contraste(lida(corDoDestaque(pixels([100, r, g, b]))), LETRA)).toBeGreaterThanOrEqual(CONTRASTE);
});

it("não clareia o que já é claro", () => {
  expect(clarear([0xcf, 0xdc, 0xbf])).toEqual([0xcf, 0xdc, 0xbf]);
});

it("escolhe a cor da figura, e não o branco do papel nem o preto da letra", () => {
  expect(corDosPixels(pixels([700, 255, 255, 255], [200, 20, 20, 20], [100, 200, 60, 40]))).toEqual([200, 60, 40]);
});

it("um logotipo pequeno num canto não faz a cor", () => {
  const [r, g, b] = corDosPixels(pixels([990, 255, 255, 255], [10, 255, 0, 0]));
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(10);
});
