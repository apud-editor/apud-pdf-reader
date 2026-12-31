import { expect, it } from "vitest";
import { corDosVizinhos, CORES, FORCAS } from "./figura.ts";

it("o ponto transparente fica com a cor do visível mais perto, e continua transparente", () => {
  // Um vermelho no canto do alto e um verde no de baixo, à direita, numa folha de 5 × 4 vazia.
  const [largura, altura] = [5, 4];
  const pontos = new Uint8ClampedArray(4 * largura * altura);
  pontos.set([200, 0, 0, 255], 0);
  pontos.set([0, 150, 0, 255], 4 * 19);
  // Este quase não se vê, e a cor dele já se perdeu.
  pontos.set([255, 255, 255, 3], 4 * 1);
  corDosVizinhos(pontos, largura, altura);
  const cor = (x: number, y: number) => [...pontos.slice(4 * (y * largura + x), 4 * (y * largura + x) + 4)];
  expect([cor(1, 0), cor(0, 2), cor(1, 1)]).toEqual([[200, 0, 0, 3], [200, 0, 0, 0], [200, 0, 0, 0]]);
  expect([cor(3, 3), cor(4, 1), cor(3, 2)]).toEqual([[0, 150, 0, 0], [0, 150, 0, 0], [0, 150, 0, 0]]);
  expect([cor(0, 0), cor(4, 3)]).toEqual([[200, 0, 0, 255], [0, 150, 0, 255]]);
});

it("toda transparente, não trava nem inventa cor", () => {
  const pontos = new Uint8ClampedArray(4 * 9);
  corDosVizinhos(pontos, 3, 3);
  expect(pontos.every((p) => p === 0)).toBe(true);
});

/** O contraste entre duas cores, de 1 a 21, como as regras de acessibilidade o contam (WCAG). */
const luz = (cor: readonly number[]) => cor.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contraste = (a: readonly number[], b: readonly number[]) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);

it("o texto preto embaixo da marca se lê em qualquer cor e força, também em preto e branco", () => {
  for (const cor of [...Object.values(CORES), [0, 0, 0]])
    for (const [nome, forca] of Object.entries(FORCAS)) {
      const por_cima = (fundo: number) => cor.map((c) => c * forca + fundo * (1 - forca));
      const minimo = nome === "clara" ? 7 : 4.5;
      if (nome === "forte" && !cor.some(Boolean)) continue;
      expect(contraste(por_cima(0), por_cima(255)), `${cor}, ${nome}`).toBeGreaterThan(minimo);
      const cinza = (c: number[]) => Array(3).fill(0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!);
      expect(contraste(cinza(por_cima(0)), cinza(por_cima(255))), `${cor}, ${nome}, em cinza`).toBeGreaterThan(minimo);
    }
});
