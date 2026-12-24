import { expect, it } from "vitest";
import { acerto, cobertas, papelETinta } from "./fotos.ts";

const folha = { x1: 0, y1: 0, x2: 600, y2: 800 };

function pontos(cor: (i: number) => [number, number, number], total = 10_000) {
  const data = new Uint8ClampedArray(total * 4);
  for (let i = 0; i < total; i++) data.set([...cor(i), 255], i * 4);
  return { data, width: total / 100, height: 100 };
}

it("a página cortada em tiras pelo escâner é uma foto só, e a figura no meio do texto não é a página", () => {
  const tiras = Array.from({ length: 8 }, (_, i) => ({ x1: 0, x2: 600, y1: i * 100, y2: i * 100 + 100 }));
  expect(cobertas(folha, tiras)).toBe(1);
  expect(cobertas(folha, [{ x1: 100, y1: 300, x2: 500, y2: 600 }])).toBeCloseTo(0.25, 1);
});

it("papel com letras é página escaneada; céu, parede e foto escura não são", () => {
  const escaneada = pontos((i) => (i % 12 === 0 ? [60, 58, 55] : [228 + (i % 7), 224 + (i % 5), 214 + (i % 6)]));
  expect(papelETinta(escaneada)).toMatchObject({ papel: expect.closeTo(0.87, 1), tinta: expect.closeTo(0.22, 1) });
  expect(papelETinta(pontos((i) => [i % 256, (i * 7) % 256, (i * 13) % 256]))).toBeNull();
  expect(papelETinta(pontos(() => [90, 150, 230]))).toBeNull();
  expect(papelETinta(pontos((i) => [20 + (i % 9), 20, 20]))).toBeNull();
});

it("o acerto leva o papel ao branco e a tinta ao preto", () => {
  const { luz, contraste } = acerto({ papel: 0.85, tinta: 0.25 });
  // A conta que o CSS faz em `brightness(luz) contrast(contraste)`.
  const passa = (v: number) => (v * luz - 0.5) * contraste + 0.5;
  expect(passa(0.85)).toBeGreaterThanOrEqual(1);
  expect(passa(0.25)).toBeCloseTo(0);
});
