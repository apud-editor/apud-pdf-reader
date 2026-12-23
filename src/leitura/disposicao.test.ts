import { describe, expect, it } from "vitest";
import type { Pagina } from "../contratos/pdf.ts";
import { dispor, folhaEm, prender, proximoZoom, quantoCabe, soltar } from "./disposicao.ts";

const paginas: Pagina[] = Array.from({ length: 5 }, (_, i) => ({ numero: i + 1, largura: 600, altura: 800, giro: i === 2 ? 90 : 0 }));

describe("a disposição das folhas", () => {
  const d = dispor(paginas, 1, 1000);
  it("deixa 24 entre elas, no meio da janela", () => {
    expect(d.folhas[0]).toEqual({ left: 200, top: 28, width: 600, height: 800 });
    expect(d.folhas[1]!.top).toBe(852);
    expect(d.folhas[2]).toMatchObject({ left: 100, width: 800, height: 600 });
  });
  it("acha a folha de um ponto, também no vão e fora", () => {
    expect([0, 28, 840, 852, 1e6].map((y) => folhaEm(d, y))).toEqual([0, 0, 0, 1, 4]);
  });
  it("um ponto preso ao papel fica no mesmo lugar dele em outro zoom", () => {
    const perto = dispor(paginas, 3.3, 1000);
    const { x, y } = soltar(perto, prender(d, 350, 1052));
    expect(x - perto.folhas[1]!.left).toBeCloseTo(150 * 3.3, 0);
    expect(y - perto.folhas[1]!.top).toBeCloseTo(200 * 3.3, 0);
  });
  it("ajusta à largura e à página inteira", () => {
    const cabe = quantoCabe(paginas[0]!, { largura: 872, altura: 856 });
    expect(cabe.largura).toBeCloseTo(1);
    expect(cabe.inteira).toBeCloseTo(0.75);
  });
});

it("aumentar e diminuir vão para o zoom redondo mais perto", () => {
  expect([1, 0.87, 1.1, 2, 4].map((z) => proximoZoom(z, 1))).toEqual([1.1, 0.9, 1.2, 2.25, 4.5]);
  expect([1, 0.87, 1.1, 2, 2.25].map((z) => proximoZoom(z, -1))).toEqual([0.9, 0.8, 1, 1.9, 2]);
  expect([proximoZoom(6, 1), proximoZoom(0.1, -1)]).toEqual([6, 0.1]);
});
