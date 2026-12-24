import { expect, it } from "vitest";
import { ALCAS, entrePontos, esticar, MENOR, mover, passoDaSeta } from "./quadro-novo.ts";

const FOLHA = { largura: 600, altura: 800 };
const c = { left: 100, top: 100, width: 200, height: 50 };

it("arrastar em qualquer direção marca o mesmo retângulo, e o que passa da folha fica na beirada", () => {
  expect(entrePontos({ x: 300, y: 150 }, { x: 100, y: 100 }, FOLHA)).toEqual(c);
  expect(entrePontos({ x: 500, y: 700 }, { x: 900, y: 2000 }, FOLHA)).toEqual({ left: 500, top: 700, width: 100, height: 100 });
  expect(entrePontos({ x: -20, y: -20 }, { x: 9999, y: 9999 }, FOLHA)).toEqual({ left: 0, top: 0, width: 600, height: 800 });
});

it("mover não muda o tamanho nem sai da folha", () => {
  expect(mover(c, 10, -20, FOLHA)).toEqual({ ...c, left: 110, top: 80 });
  expect(mover(c, 9999, 9999, FOLHA)).toEqual({ ...c, left: 400, top: 750 });
  expect(mover(c, -9999, -9999, FOLHA)).toEqual({ ...c, left: 0, top: 0 });
});

it("são oito alças; o lado oposto não sai do lugar, e a área nunca vira do avesso nem passa da folha", () => {
  expect(ALCAS).toHaveLength(8);
  expect(esticar(c, { x: 1, y: 1 }, 30, 10, FOLHA)).toEqual({ ...c, width: 230, height: 60 });
  expect(esticar(c, { x: -1, y: 0 }, -30, 999, FOLHA)).toEqual({ ...c, left: 70, width: 230 });
  for (const alca of ALCAS)
    for (const d of [-9999, -60, 60, 9999]) {
      const e = esticar(c, alca, d, d, FOLHA);
      expect(e.width).toBeGreaterThanOrEqual(MENOR);
      expect(e.height).toBeGreaterThanOrEqual(MENOR);
      expect(e.left >= 0 && e.top >= 0 && e.left + e.width <= 600 && e.top + e.height <= 800).toBe(true);
      if (alca.x >= 0) expect(e.left).toBe(100);
      if (alca.x <= 0) expect(e.left + e.width).toBeCloseTo(300);
      if (alca.y >= 0) expect(e.top).toBe(100);
      if (alca.y <= 0) expect(e.top + e.height).toBeCloseTo(150);
    }
});

it("a seta anda dez pixels e, com Ctrl, um", () => {
  expect(passoDaSeta({ key: "ArrowLeft", ctrlKey: false })).toEqual({ x: -10, y: 0 });
  expect(passoDaSeta({ key: "ArrowDown", ctrlKey: true })).toEqual({ x: 0, y: 1 });
  expect(passoDaSeta({ key: "a", ctrlKey: false })).toBeNull();
});
