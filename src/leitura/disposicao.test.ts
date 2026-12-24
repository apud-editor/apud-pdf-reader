import { describe, expect, it } from "vitest";
import type { Pagina } from "../contratos/pdf.ts";
import { dispor, ENTRE, folhaEm, linhaDaFolha, prender, proximoZoom, quantoCabe, soltar } from "./disposicao.ts";
import { PIXELS_POR_PONTO } from "./medidas.ts";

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
    const cabe = quantoCabe([paginas[0]!], { largura: 872, altura: 856 });
    expect(cabe.largura).toBeCloseTo(1);
    expect(cabe.inteira).toBeCloseTo(0.75);
  });
  it("ajustada à largura, a folha cabe na janela em qualquer tamanho dela: nada rola para o lado", () => {
    const larguras = Array.from({ length: 1700 }, (_, i) => 300 + i);
    const sobram = larguras.filter((largura) => [595.28, 612, 600].some((l) => {
      const folhas = [{ ...paginas[0]!, largura: l }];
      return dispor(folhas, quantoCabe(folhas, { largura, altura: 900 }).largura * PIXELS_POR_PONTO, largura, 1.5).largura !== largura;
    }));
    expect(sobram).toEqual([]);
  });
});

it("aumentar e diminuir vão para o zoom redondo mais perto", () => {
  expect([1, 0.87, 1.1, 2, 4].map((z) => proximoZoom(z, 1))).toEqual([1.1, 0.9, 1.2, 2.25, 4.5]);
  expect([1, 0.87, 1.1, 2, 2.25].map((z) => proximoZoom(z, -1))).toEqual([0.9, 0.8, 1, 1.9, 2]);
  expect([proximoZoom(6, 1), proximoZoom(0.1, -1)]).toEqual([6, 0.1]);
});

describe("duas páginas lado a lado", () => {
  const lado = { juntas: 2, primeiraSozinha: false } as const;
  const comCapa = { juntas: 2, primeiraSozinha: true } as const;

  it("a primeira só fica sozinha quando o PDF pede", () => {
    const linhas = (quantas: number, jeito: typeof lado | typeof comCapa) => Array.from({ length: quantas }, (_, i) => linhaDaFolha(i, quantas, jeito).join("-"));
    expect(linhas(5, lado)).toEqual(["0-1", "0-1", "2-3", "2-3", "4-4"]);
    expect(linhas(6, comCapa)).toEqual(["0-0", "1-2", "1-2", "3-4", "3-4", "5-5"]);
  });

  it("ficam no meio, com o mesmo alto, e a de baixo espera a mais comprida das duas", () => {
    const d = dispor(paginas, 1, 1600, 1, lado);
    const [a, b, deitada, quarta] = d.folhas;
    expect([a!.top, b!.left - a!.left - a!.width]).toEqual([b!.top, ENTRE]);
    expect(a!.left).toBe(d.largura - b!.left - b!.width);
    expect(deitada!.top).toBe(a!.top + 800 + ENTRE);
    expect(quarta!.left - deitada!.left).toBe(800 + ENTRE);
    expect(d.folhas[4]!.top).toBe(deitada!.top + 800 + ENTRE);
  });

  it("a que sobra fica no lugar dela: a capa à direita, a última à esquerda", () => {
    const iguais = paginas.map((p) => ({ ...p, giro: 0 as const })).slice(0, 4);
    const d = dispor(iguais, 1, 1600, 1, comCapa);
    expect(d.folhas[0]!.left).toBe(d.folhas[2]!.left);
    expect(d.folhas[3]!.left).toBe(d.folhas[1]!.left);
  });

  it("acha a folha dos dois lados, e o ponto preso ao papel da direita continua nele", () => {
    const d = dispor(paginas, 1, 1600, 1, lado);
    const direita = d.folhas[1]!;
    expect([folhaEm(d, 300, 100), folhaEm(d, 300, direita.left + 5), folhaEm(d, 300)]).toEqual([0, 1, 0]);
    const perto = dispor(paginas, 2, 1600, 1, lado);
    const { x, y } = soltar(perto, prender(d, direita.left + 100, direita.top + 200));
    expect(x - perto.folhas[1]!.left).toBeCloseTo(200, 0);
    expect(y - perto.folhas[1]!.top).toBeCloseTo(400, 0);
  });

  it("as duas cabem na largura", () => {
    const cabe = quantoCabe([paginas[0]!, paginas[1]!], { largura: 1400, altura: 856 }, 2);
    expect(cabe.largura * 2 * 800 + ENTRE + 72).toBeCloseTo(1400);
  });
});
