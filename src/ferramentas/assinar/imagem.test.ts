import { expect, it } from "vitest";
import { lerGuardada, paraGuardar, recortar } from "./imagem.ts";

const cor = [29, 47, 92] as const;

it("o recorte é rente, e uma folha em branco não é nada", () => {
  // prettier-ignore
  const alfa = [
    0, 0, 0, 0, 0,
    0, 0, 9, 0, 0,
    0, 7, 0, 8, 0,
    0, 0, 0, 0, 0,
  ];
  expect(recortar(alfa, 5, 4, cor)).toEqual({ cor, largura: 3, altura: 2, alfa: Uint8Array.from([0, 9, 0, 7, 0, 8]) });
  expect(recortar(new Uint8Array(20), 5, 4, cor)).toBeNull();
});

it("guardada e lida de novo, é a mesma, e ocupa pouco", () => {
  const alfa = Uint8Array.from({ length: 900 * 300 }, (_, i) => (i % 900 < 860 ? 0 : i % 256));
  const imagem = { cor, largura: 900, altura: 300, alfa };
  const guardada = JSON.parse(JSON.stringify(paraGuardar(imagem))) as unknown;
  expect(lerGuardada(guardada)).toEqual(imagem);
  expect(JSON.stringify(guardada).length).toBeLessThan(alfa.length / 6);
});

it("o que não é uma assinatura inteira não se lê", () => {
  const boa = paraGuardar({ cor, largura: 2, altura: 2, alfa: Uint8Array.from([1, 2, 3, 4]) });
  expect(lerGuardada(boa)).not.toBeNull();
  for (const ruim of [null, undefined, 3, "x", {}, { ...boa, alfa: boa.alfa.slice(4) }, { ...boa, alfa: "é" }, { ...boa, largura: 3 }, { ...boa, largura: 0 }, { ...boa, altura: 1e9 }, { ...boa, cor: [1, 2] }, { ...boa, cor: ["red", 0, 0] }])
    expect(lerGuardada(ruim)).toBeNull();
});
