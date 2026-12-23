// @vitest-environment node
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import type { Giro } from "../contratos/pdf.ts";
import { paraTrechos } from "./trechos.ts";

const palavra = (texto: string, x1: number) => ({ texto, x1, y1: 100, x2: x1 + 80, y2: 130, certeza: 90 });

describe("as palavras viram a camada de texto", () => {
  it("em cada giro, cai onde o PDF.js diz que aquele ponto da tela está", async () => {
    // giradas.pdf tem as páginas em 0, 90, 180 e 270 graus.
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(new URL("../../testes/pdfs/giradas.pdf", import.meta.url))) }).promise;
    const giros: number[] = [];
    for (const numero of [1, 2, 3, 4]) {
      const p = await pdf.getPage(numero);
      const tela = p.getViewport({ scale: 2 });
      const semGiro = p.getViewport({ scale: 1, rotation: 0 });
      const giro = p.rotate as Giro;
      giros.push(giro);
      const pagina = { numero, largura: semGiro.width, altura: semGiro.height, giro };
      const [trecho] = paraTrechos([{ linhas: [{ palavras: [palavra("a", 40)] }] }], { largura: tela.width, altura: tela.height }, pagina);
      const [ax, ay] = tela.convertToPdfPoint(40, 100);
      const [bx, by] = tela.convertToPdfPoint(120, 130);
      expect(trecho!.quadro.x1).toBeCloseTo(Math.min(ax, bx), 4);
      expect(trecho!.quadro.y1).toBeCloseTo(Math.min(ay, by), 4);
      expect(trecho!.quadro.x2).toBeCloseTo(Math.max(ax, bx), 4);
      expect(trecho!.quadro.y2).toBeCloseTo(Math.max(ay, by), 4);
    }
    expect(giros).toEqual([0, 90, 180, 270]);
    await pdf.loadingTask.destroy();
  });

  it("marca o fim da linha e não cola uma palavra na outra", () => {
    const pagina = { numero: 1, largura: 600, altura: 800, giro: 0 as const };
    const trechos = paraTrechos([{ linhas: [{ palavras: [palavra("bom", 0), palavra("dia", 100)] }] }], { largura: 600, altura: 800 }, pagina);
    expect(trechos.map((t) => [t.texto, t.fimDaLinha])).toEqual([
      ["bom ", false],
      ["dia", true],
    ]);
  });
});
