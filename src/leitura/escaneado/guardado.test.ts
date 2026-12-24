// @vitest-environment node
import { expect, it } from "vitest";
import type { LinhaLida } from "../../contratos/reconhecer.ts";
import { caixaNaMemoria, TextosGuardados } from "./guardado.ts";

const linha = (texto: string): LinhaLida[] => [{ x: 1, y: 2, angulo: 0, tamanho: 12, palavras: [[texto, 0, 30]] }];
const pdf = (letra: number, tamanho = 9000) => new Uint8Array(tamanho).fill(letra);
let hora = 0;
const novo = (limite?: number) => new TextosGuardados(caixaNaMemoria(), limite, () => ++hora);

it("o mesmo PDF traz de volta o que se leu, e diz se foi tudo", async () => {
  const g = novo();
  expect(await g.temAlgum()).toBe(false);
  const primeira = await g.de(pdf(1), 3);
  await primeira.por(2, linha("tomate"));
  await primeira.por(1, []);
  const outra = await g.de(pdf(1), 3);
  expect(outra.completo).toBe(false);
  expect([...outra.lidas]).toEqual([[2, linha("tomate")], [1, []]]);
  await outra.por(3, linha("vaso"));
  await outra.acabou();
  const depois = await g.de(pdf(1), 3);
  expect(depois.completo).toBe(true);
  expect([...depois.lidas.keys()].sort()).toEqual([1, 2, 3]);
  expect(await g.temAlgum()).toBe(true);
});

it("um grifo, que entra no fim do arquivo, não faz dele outro; uma mudança no meio, sim", async () => {
  const g = novo();
  await (await g.de(pdf(1), 3)).por(1, linha("tomate"));
  const comGrifo = new Uint8Array([...pdf(1), 7, 7, 7]);
  expect((await g.de(comGrifo, 3)).lidas.size).toBe(1);
  const mudado = pdf(1);
  mudado[8000] = 9;
  expect((await g.de(mudado, 3)).lidas.size).toBe(0);
  // Os mesmos bytes, mas o que se acrescentou tirou uma página.
  expect((await g.de(comGrifo, 2)).lidas.size).toBe(0);
  // Uma versão mais curta é outro arquivo.
  expect((await g.de(pdf(1, 8999), 3)).lidas.size).toBe(0);
});

it("passou do limite, saem os que há mais tempo não se abrem, e nunca o que está sendo lido", async () => {
  const g = novo(260);
  await (await g.de(pdf(1), 1)).por(1, linha("um"));
  await (await g.de(pdf(2), 1)).por(1, linha("dois"));
  // O primeiro foi usado de novo: agora o segundo é o mais antigo.
  await g.de(pdf(1), 1);
  const terceiro = await g.de(pdf(3), 4);
  for (const n of [1, 2]) await terceiro.por(n, linha("tres"));
  const cabem = async (letra: number, paginas: number) => (await g.de(pdf(letra), paginas)).lidas.size;
  expect([await cabem(1, 1), await cabem(2, 1), await cabem(3, 4)]).toEqual([1, 0, 2]);
  for (const n of [3, 4]) await terceiro.por(n, linha("muito maior que o limite todo, sozinho"));
  expect([await cabem(1, 1), await cabem(3, 4)]).toEqual([0, 4]);
});
