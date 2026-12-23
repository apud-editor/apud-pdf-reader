import { expect, it } from "vitest";
import { posicionar } from "./posicao.ts";

const janela = { width: 1000, height: 600 };
const caixa = (left: number, top: number, w = 32, h = 32) => ({ left, top, right: left + w, bottom: top + h });

it("abre embaixo, com o vão pedido", () => {
  expect(posicionar(caixa(100, 50), { width: 200, height: 100 }, janela)).toEqual({ left: 100, top: 90, lado: "baixo" });
});

it("não cabe embaixo e cabe em cima: abre em cima", () => {
  expect(posicionar(caixa(100, 550), { width: 200, height: 100 }, janela)).toEqual({ left: 100, top: 442, lado: "cima" });
});

it("um submenu que não cabe à direita abre à esquerda", () => {
  expect(posicionar(caixa(800, 100, 150), { width: 252, height: 100 }, janela, { lado: "direita" }).lado).toBe("esquerda");
});

it("nunca sai da janela", () => {
  const { left } = posicionar(caixa(960, 50), { width: 200, height: 100 }, janela);
  expect(left + 200).toBeLessThanOrEqual(992);
});
