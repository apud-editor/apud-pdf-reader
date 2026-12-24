// @vitest-environment node
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import type { Giro, Pagina } from "../contratos/pdf.ts";
import { arrumar } from "../leitura/texto/linhas.ts";
import { caixaNaOriginal, tamanhoGirado } from "./imagem.ts";
import { emLinhas } from "./linhas.ts";
import { paraTrechos } from "./trechos.ts";

const palavra = (texto: string, x1: number, y1 = 100, x2 = x1 + 80, y2 = y1 + 30) => ({ texto, x1, y1, x2, y2, certeza: 90 });
const lida = (...palavras: ReturnType<typeof palavra>[]) => ({ blocos: [{ linhas: [{ palavras }] }], giro: 0 as Giro, inclinacao: 0 });
const folha: Pagina = { numero: 1, largura: 600, altura: 800, giro: 0 };

describe("as palavras viram a camada de texto", () => {
  it("em cada giro da página, caem onde o PDF.js diz que aquele ponto da tela está", async () => {
    // giradas.pdf tem as páginas em 0, 90, 180 e 270 graus.
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(new URL("../../testes/pdfs/giradas.pdf", import.meta.url))) }).promise;
    const angulos: number[] = [];
    for (const numero of [1, 2, 3, 4]) {
      const p = await pdf.getPage(numero);
      const tela = p.getViewport({ scale: 2 });
      const semGiro = p.getViewport({ scale: 1, rotation: 0 });
      const pagina = { numero, largura: semGiro.width, altura: semGiro.height, giro: p.rotate as Giro };
      const [linha] = emLinhas(lida(palavra("a", 40)), { largura: tela.width, altura: tela.height }, pagina);
      // A linha começa no canto de baixo, à esquerda, da palavra, como se vê na tela.
      const [x, y] = tela.convertToPdfPoint(40, 130) as [number, number];
      expect(Math.hypot(linha!.x - x, linha!.y - y)).toBeLessThan(0.5);
      expect(linha!.palavras).toEqual([["a", 0, 40]]);
      angulos.push(linha!.angulo);
    }
    expect(angulos).toEqual([0, 90, 180, -90]);
    await pdf.loadingTask.destroy();
  });

  it("numa página cortada e com a medida aumentada, contam a partir do canto que aparece", () => {
    const pagina: Pagina = { ...folha, largura: 300, altura: 400, origem: { x: 50, y: 70 }, unidade: 2 };
    const [linha] = emLinhas(lida(palavra("a", 60)), { largura: 600, altura: 800 }, pagina);
    expect(linha).toMatchObject({ x: 80, palavras: [["a", 0, 40]] });
    expect(linha!.y).toBeCloseTo(70 + 400 - 65, 0);
  });

  it("na imagem torta ou virada, a palavra volta para o ângulo dela, com o tamanho que tem", () => {
    const original = { largura: 600, altura: 800 };
    for (const [giro, inclinacao, angulo] of [[0, 3, -3], [0, -5, 5], [90, 0, 90], [180, 2, 178], [270, -4, -86]] as const) {
      const girada = tamanhoGirado(original, giro - inclinacao);
      // Duas palavras deitadas, no meio da imagem arrumada.
      const [mx, my] = [girada.largura / 2, girada.altura / 2];
      const caixas = [palavra("casa", mx - 100, my, mx - 20, my + 10), palavra("rosa", mx, my, mx + 80, my + 10)];
      const palavras = caixas.map((c) => ({ ...c, ...caixaNaOriginal(c, original, giro - inclinacao) }));
      const [linha] = emLinhas({ ...lida(...palavras), giro, inclinacao }, original, folha);
      expect(linha!.angulo).toBe(angulo);
      expect(linha!.palavras[0]![2]).toBeCloseTo(80, 0);
      expect(linha!.palavras[1]![1]).toBeCloseTo(100, 0);
      expect(linha!.palavras[1]![2]).toBeCloseTo(80, 0);
      // "casa" só tem letras baixas: a letra é o dobro do que elas medem.
      expect(linha!.tamanho).toBeCloseTo(20, 0);
      const [texto] = arrumar(paraTrechos([linha!])).linhas;
      expect(texto).toMatchObject({ texto: "casa rosa" });
      expect(texto!.ate - texto!.de).toBeCloseTo(180, 0);
    }
  });

  it("na linha, todas têm a mesma letra e se apoiam no mesmo risco, tenham ou não o que sobe e o que desce", () => {
    // "As uvas" e "pão": a caixa de cada uma tem outra altura.
    const [linha] = emLinhas(lida(palavra("As", 0, 100, 20, 114.2), palavra("uvas", 26, 104.2, 60, 114.2), palavra("pago", 66, 104.2, 100, 118.4)), { largura: 600, altura: 800 }, folha);
    expect(linha!.tamanho).toBeCloseTo(20, 0);
    expect(linha!.y).toBeCloseTo(800 - 114.2, 0);
    const trechos = paraTrechos([linha!]);
    expect(new Set(trechos.map((t) => `${t.quadro.y1} ${t.quadro.y2}`)).size).toBe(1);
  });

  it("marca o fim da linha e não cola uma palavra na outra", () => {
    const linhas = emLinhas(lida(palavra("bom", 0), palavra("dia", 100)), { largura: 600, altura: 800 }, folha);
    expect(paraTrechos(linhas).map((t) => [t.texto, t.quadro.x2, t.fimDaLinha])).toEqual([
      ["bom ", 100, false],
      ["dia", 180, true],
    ]);
  });

  it("não repete a palavra que a página já tinha escrita", () => {
    const carimbo = { x1: 90, y1: 600, x2: 200, y2: 720 };
    expect(emLinhas(lida(palavra("bom", 0), palavra("dia", 100)), { largura: 600, altura: 800 }, folha, [carimbo])[0]!.palavras).toEqual([["bom", 0, 80]]);
  });
});
