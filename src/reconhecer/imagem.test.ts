import { describe, expect, it } from "vitest";
import { caixaNaOriginal, clarearFundo, paraCinza, paraPgm, semRiscos, tamanhoGirado, tirarPontinhos, type Cinza } from "./imagem.ts";

const imagem = (largura: number, altura: number, tom: number): Cinza => ({ largura, altura, dados: new Uint8Array(largura * altura).fill(tom) });

function pintar(c: Cinza, x: number, y: number, l: number, a: number, tom: number) {
  for (let j = y; j < y + a; j++) c.dados.fill(tom, j * c.largura + x, j * c.largura + x + l);
}

describe("as contas sobre a imagem", () => {
  it("leva a caixa de volta ao lugar na imagem original", () => {
    const original = { largura: 300, altura: 200 };
    const caixa = { x1: 10, y1: 20, x2: 50, y2: 30 };
    expect(caixaNaOriginal(caixa, original, 0)).toEqual(caixa);
    // Girada um quarto de volta, a imagem arrumada mede 200 × 300, e o (10, 20) dela era o (20, 190).
    expect(tamanhoGirado(original, 90)).toEqual({ largura: 200, altura: 300 });
    expect(caixaNaOriginal(caixa, original, 90)).toEqual({ x1: 20, y1: 150, x2: 30, y2: 190 });
    expect(caixaNaOriginal(caixa, original, 180)).toEqual({ x1: 250, y1: 170, x2: 290, y2: 180 });
  });

  it("leva a branco o papel sujo e sombreado e guarda a escrita", () => {
    const c = imagem(600, 600, 140);
    pintar(c, 300, 0, 300, 600, 220);
    pintar(c, 100, 100, 40, 6, 30);
    const clara = clarearFundo(c).dados;
    expect(clara[50 * 600 + 50]).toBe(255);
    expect(clara[50 * 600 + 550]).toBe(255);
    expect(clara[102 * 600 + 110]!).toBeLessThan(80);
  });

  it("apaga os pontinhos soltos e não o ponto final", () => {
    const c = imagem(3500, 100, 255);
    pintar(c, 10, 10, 3, 3, 0);
    pintar(c, 30, 10, 5, 5, 0);
    tirarPontinhos(c);
    expect(c.dados[11 * 3500 + 11]).toBe(255);
    expect(c.dados[12 * 3500 + 32]).toBe(0);
  });

  it("tira riscos e grades da cópia que serve para achar o lado de cima", () => {
    const c = imagem(1200, 1200, 255);
    pintar(c, 100, 100, 3, 900, 0);
    pintar(c, 100, 600, 700, 3, 0);
    pintar(c, 300, 300, 20, 30, 0);
    const limpa = semRiscos(c).dados;
    expect(limpa[500 * 1200 + 101]).toBe(255);
    expect(limpa[601 * 1200 + 500]).toBe(255);
    expect(limpa[310 * 1200 + 310]).toBe(0);
    // A original fica como estava: os riscos continuam na página que o Tesseract lê.
    expect(c.dados[500 * 1200 + 101]).toBe(0);
  });

  it("o que é transparente vira papel, e o PGM leva os pontos como estão", () => {
    const cinza = paraCinza(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]), 2, 1);
    expect([...cinza.dados]).toEqual([255, 0]);
    expect([...paraPgm(cinza)]).toEqual([...new TextEncoder().encode("P5\n2 1\n255\n"), 255, 0]);
  });
});
