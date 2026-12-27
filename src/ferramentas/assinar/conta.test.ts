import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Caixa } from "../../leitura/medidas.ts";
import type { DesenhoNaPagina } from "../../ponte/montar.ts";
import { ancorar, CANTO, CM, esticar, mudarTamanho, naFolha, noArquivo, nova } from "./conta.ts";

const A4 = { largura: 595, altura: 842 };
const tres = { cor: [0, 0, 0] as const, largura: 900, altura: 300, alfa: new Uint8Array() };
const emCm = ({ left, top, width, height }: Caixa) => [left, top, width, height].map((n) => +(n / CM).toFixed(2));

// Os mesmos exemplos passam pela oficina, que desenha e confere o lugar (src-tauri/caixas/oficina/tests/montar.rs).
const exemplos = JSON.parse(readFileSync("testes/contratos/assinar.json", "utf8")) as { nome: string; folha: Omit<Pagina, "numero">; caixa: Caixa; desenho: Omit<DesenhoNaPagina, "pagina" | "imagem"> }[];
it.each(exemplos.map((e) => [e.nome, e] as const))("o lugar na tela e no arquivo: folha %s", (_, { folha, caixa, desenho }) => {
  expect(noArquivo({ ...folha, numero: 3 }, caixa)).toEqual({ pagina: 3, ...desenho });
});

it("a assinatura nasce com 6 cm, a rubrica com 2, e nenhuma sai da folha", () => {
  const meio = { x: 300, y: 400 };
  const assinatura = nova(tres, "assinatura", meio, A4);
  expect(emCm(assinatura).slice(2)).toEqual([6, 2]);
  expect([assinatura.left + assinatura.width / 2, assinatura.top + assinatura.height / 2]).toEqual([300, 400]);
  expect(emCm(nova(tres, "rubrica", meio, A4)).slice(2)).toEqual([2, 0.67]);
  expect(nova(tres, "assinatura", { x: 0, y: 0 }, A4)).toMatchObject({ left: 0, top: 0 });
  // Uma folha menor que ela: cabe inteira.
  expect(nova(tres, "assinatura", { x: 50, y: 50 }, { largura: 100, altura: 100 }).width).toBe(100);
});

it("o tamanho vai de 1 cm à largura da folha, sempre na proporção", () => {
  let c = nova(tres, "assinatura", { x: 300, y: 400 }, A4);
  for (let i = 0; i < 30; i++) c = mudarTamanho(c, true, A4);
  expect([c.left, c.width, c.width / c.height]).toEqual([0, 595, expect.closeTo(3)]);
  for (let i = 0; i < 60; i++) c = mudarTamanho(c, false, A4);
  expect([emCm(c)[2], c.width / c.height]).toEqual([1, expect.closeTo(3)]);
});

it("puxar um canto não mexe no canto oposto, e para na beirada da folha", () => {
  const c = { left: 200, top: 300, width: 150, height: 50 };
  const cantos = [-1, 1].flatMap((x) => [-1, 1].map((y) => ({ x, y }) as { x: -1 | 1; y: -1 | 1 }));
  for (const canto of cantos) {
    const oposto = (d: Caixa) => [canto.x > 0 ? d.left : d.left + d.width, canto.y > 0 ? d.top : d.top + d.height];
    for (const [dx, dy] of [[30 * canto.x, 10 * canto.y], [900 * canto.x, 0], [-900 * canto.x, -900 * canto.y]] as const) {
      const d = esticar(c, canto, dx, dy, A4);
      expect(oposto(d).map(Math.round)).toEqual(oposto(c));
      expect(d.width / d.height).toBeCloseTo(3);
      expect(d.width).toBeGreaterThanOrEqual(CM - 1e-9);
      expect(Math.min(d.left, d.top)).toBeGreaterThanOrEqual(-1e-9);
      expect(d.left + d.width).toBeLessThanOrEqual(595 + 1e-9);
    }
  }
  expect(esticar(c, { x: 1, y: 1 }, 30, 10, A4).width).toBeCloseTo(180);
});

it("a rubrica das outras páginas fica a 1 cm das beiradas em folha de qualquer tamanho", () => {
  for (const folha of [A4, { largura: 842, altura: 595 }, { largura: 300, altura: 400 }]) {
    const c = naFolha(CANTO, tres, folha);
    expect(emCm({ ...c, left: folha.largura - c.left - c.width, top: folha.altura - c.top - c.height })).toEqual([1, 1, 2, 0.67]);
  }
  // Levada para perto do alto, à esquerda, ela fica lá em todas.
  const levada = ancorar({ left: 40, top: 30, width: 90, height: 30 }, A4);
  expect(naFolha(levada, tres, { largura: 842, altura: 595 })).toEqual({ left: 40, top: 30, width: 90, height: 30 });
  // Numa folha em que não cabe naquele lugar, encosta.
  expect(naFolha({ ...levada, deLado: 280 }, tres, { largura: 300, altura: 400 }).left).toBe(210);
});
