// @vitest-environment node
import { expect, it } from "vitest";
import { casar } from "./casar.ts";

let semente = 7;
const acaso = (n: number) => (semente = (semente * 48271) % 2147483647) % n;
const lista = (n: number, tipos: number) => Int32Array.from({ length: n }, () => acaso(tipos));

function vale(a: Int32Array, b: Int32Array, par: Int32Array) {
  let antes = -1;
  let quantos = 0;
  par.forEach((j, i) => {
    if (j < 0) return;
    expect(a[i]).toBe(b[j]);
    expect(j).toBeGreaterThan(antes);
    antes = j;
    quantos++;
  });
  return quantos;
}

it("casa só o que é igual, e na mesma ordem", () => {
  for (let n = 0; n < 200; n++) {
    const [a, b] = [lista(acaso(40), 6), lista(acaso(40), 6)];
    vale(a, b, casar(a, b));
  }
});

it("iguais casam por inteiro; vazios, com nada", () => {
  const a = lista(3000, 50);
  expect(vale(a, a, casar(a, a))).toBe(3000);
  expect([...casar(a, new Int32Array())].every((j) => j < 0)).toBe(true);
  expect(casar(new Int32Array(), a)).toHaveLength(0);
});

it("prefere um trecho seguido a palavras soltas", () => {
  // "a b c" está inteiro mais adiante: não se junta um "a" daqui com um "b" dali.
  const [a, b] = [Int32Array.of(7, 1, 2, 3, 8), Int32Array.of(9, 1, 9, 9, 1, 2, 3, 9)];
  expect([...casar(a, b)]).toEqual([-1, 4, 5, 6, -1]);
});

it("num texto comprido, poucas trocas não desarrumam o resto, e a conta é rápida", () => {
  const a = lista(200_000, 4000);
  const b = Int32Array.from(a);
  const trocadas = new Set(Array.from({ length: 300 }, () => acaso(a.length)));
  for (const i of trocadas) b[i] = 9999;
  const comeco = performance.now();
  expect(vale(a, b, casar(a, b))).toBe(a.length - trocadas.size);
  // O pior caso: dois textos do mesmo tamanho sem nada um do outro.
  casar(a, Int32Array.from(a, (_, i) => 10_000 + (i % 4000)));
  expect(performance.now() - comeco).toBeLessThan(8000);
});
