import { describe, expect, it } from "vitest";
import type { Foto } from "../conversor/ler/index.ts";
import { faltasExatas, letrasSoltas, mesmaLetra, parecenca } from "./foto.ts";

const L = 60;
const papel = (cor = 255): Foto => ({ largura: L, altura: L, densidade: 1, pontos: new Uint8Array(L * L).fill(cor) });
/** Cada ponto: onde está, e o quanto escurece. */
const com = (f: Foto, pontos: readonly (readonly [x: number, y: number, quanto: number])[]): Foto => {
  const saida = { ...f, pontos: f.pontos.slice() };
  for (const [x, y, quanto] of pontos) saida.pontos[y * L + x] = Math.max(0, saida.pontos[y * L + x]! - quanto);
  return saida;
};

describe("duas páginas do mesmo programa", () => {
  it("três pontos um pouco mais claros são do navegador, que às vezes desenha assim a mesma curva", () => {
    expect(faltasExatas(papel(), com(papel(), [[21, 21, 44], [22, 21, 6], [20, 22, 4]]), null, 0, 0)).toEqual([]);
  });
  it("o rabinho da vírgula, uma cor quase igual e um carimbo claro aparecem", () => {
    expect(faltasExatas(papel(), com(papel(), [[21, 21, 90]]), null, 0, 0)).toHaveLength(1);
    expect(faltasExatas(papel(), com(papel(), [20, 21, 22, 23, 24].map((x) => [x, 21, 20] as const)), null, 0, 0)).toHaveLength(1);
    const claro = Array.from({ length: 25 }, (_, k) => [20 + (k % 5), 20 + Math.floor(k / 5), 5] as const);
    expect(faltasExatas(papel(), com(papel(), claro), null, 0, 0).length).toBeGreaterThan(0);
  });
});

describe("a letra que outro programa mexeu um nadinha", () => {
  const caixa = (largura: number, altura = 11.64) => ({ x1: 0, y1: 0, x2: largura, y2: altura });
  it("é a mesma, e diz-se que andou", () => {
    expect(mesmaLetra(caixa(40), caixa(40.3))).toBe(true);
    expect(letrasSoltas(caixa(40), caixa(40.3))).toBe(true);
    expect(letrasSoltas(caixa(40), caixa(40))).toBe(false);
  });
  it("a palavra em negrito não é", () => {
    expect(mesmaLetra(caixa(40), caixa(42))).toBe(false);
    expect(letrasSoltas(caixa(40), caixa(42))).toBe(false);
  });
});

describe("a palavra de uma folha escaneada duas vezes", () => {
  // Letras de mentira: riscos em pé, em lugares que dizem que letra é.
  const palavra = (riscos: readonly number[], x: number, y: number, cor: number) => com(papel(cor), riscos.flatMap((r) => Array.from({ length: 10 }, (_, k) => [x + r, y + k, 180] as const)));
  const CAIXA = { x1: 10, y1: 10, x2: 32, y2: 20 };
  const antes = palavra([0, 3, 5, 9, 14, 16, 20], 10, 10, 250);
  it("é a mesma num papel mais escuro e um pouco fora do lugar", () => {
    expect(parecenca(antes, CAIXA, palavra([0, 3, 5, 9, 14, 16, 20], 12, 11, 225), 0, 0)).toBeGreaterThan(0.95);
  });
  it("outra palavra, ou nenhuma, não é", () => {
    expect(parecenca(antes, CAIXA, palavra([1, 2, 7, 11, 12, 18, 21], 10, 10, 250), 0, 0)).toBeLessThan(0.7);
    expect(parecenca(antes, CAIXA, papel(250), 0, 0)).toBe(0);
  });
});
