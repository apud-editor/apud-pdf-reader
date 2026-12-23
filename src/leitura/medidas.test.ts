import { describe, expect, it } from "vitest";
import type { Giro, Pagina } from "../contratos/pdf.ts";
import { pontoNaPagina, pontoNaTela, quadroNaPagina, quadroNaTela, tamanhoNaTela } from "./medidas.ts";

const pagina = (giro: Giro, mais: Partial<Pagina> = {}): Pagina => ({ numero: 1, largura: 600, altura: 800, giro, ...mais });
/** O canto de baixo, à esquerda, da página sem giro: para onde ele vai na tela quando ela gira a favor do relógio. */
const CANTO: Record<Giro, { x: number; y: number }> = { 0: { x: 0, y: 1600 }, 90: { x: 0, y: 0 }, 180: { x: 1200, y: 0 }, 270: { x: 1600, y: 1200 } };

describe.each([0, 90, 180, 270] as const)("página girada em %i graus", (giro) => {
  it("troca a largura e a altura só quando está deitada", () => {
    const t = tamanhoNaTela(pagina(giro), 2);
    expect(t).toEqual(giro % 180 ? { largura: 1600, altura: 1200 } : { largura: 1200, altura: 1600 });
  });

  it("põe o canto do papel onde a pessoa o vê", () => {
    const p = pontoNaTela(pagina(giro), 2, { x: 0, y: 0 });
    expect(p.x).toBeCloseTo(CANTO[giro].x);
    expect(p.y).toBeCloseTo(CANTO[giro].y);
  });

  it("vai para a tela e volta ao mesmo ponto, também numa página recortada e com outra unidade", () => {
    const p = pagina(giro, { origem: { x: -30, y: 45 }, unidade: 2.5 });
    const volta = pontoNaPagina(p, 1.37, pontoNaTela(p, 1.37, { x: 123.4, y: 321 }));
    expect(volta.x).toBeCloseTo(123.4);
    expect(volta.y).toBeCloseTo(321);
  });

  it("o quadro continua em pé, dentro da folha, e volta igual", () => {
    const p = pagina(giro, { origem: { x: 10, y: 20 } });
    const q = { x1: 110, y1: 220, x2: 210, y2: 250 };
    const c = quadroNaTela(p, 2, q);
    expect([c.width, c.height]).toEqual(giro % 180 ? [60, 200] : [200, 60]);
    const t = tamanhoNaTela(p, 2);
    expect(c.left >= 0 && c.top >= 0 && c.left + c.width <= t.largura && c.top + c.height <= t.altura).toBe(true);
    const volta = quadroNaPagina(p, 2, { x: c.left + c.width, y: c.top }, { x: c.left, y: c.top + c.height });
    for (const k of ["x1", "y1", "x2", "y2"] as const) expect(volta[k]).toBeCloseTo(q[k]);
  });
});
