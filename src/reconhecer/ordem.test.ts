import { describe, expect, it } from "vitest";
import type { Linha } from "../contratos/reconhecer.ts";
import { emOrdemDeLeitura } from "./ordem.ts";

/** Uma linha de texto começando em (x, y): palavras de 100 × 40, com 20 de espaço. */
const linha = (texto: string, x: number, y: number): Linha => ({
  palavras: texto.split(" ").map((t, i) => ({ texto: t, x1: x + i * 120, y1: y, x2: x + i * 120 + 100, y2: y + 40, certeza: 90 })),
});

const lido = (paragrafos: Linha[][]) => emOrdemDeLeitura(paragrafos).map((b) => b.linhas.map((l) => l.palavras.map((p) => p.texto).join(" ")).join(" / "));

describe("a ordem de leitura", () => {
  it("lê uma coluna inteira antes da outra, com um título que toma as duas", () => {
    const paragrafos = [
      [linha("d1 d2 d3", 800, 200), linha("d4 d5 d6", 800, 260)],
      [linha("e1 e2 e3", 0, 200), linha("e4 e5 e6", 0, 260)],
      [linha("um título que atravessa a página inteira", 0, 0)],
      [linha("d7 d8 d9", 800, 500)],
      [linha("e7 e8 e9", 0, 400)],
      [linha("rodapé que também atravessa a página toda", 0, 900)],
    ];
    expect(lido(paragrafos)).toEqual([
      "um título que atravessa a página inteira",
      "e1 e2 e3 / e4 e5 e6",
      "e7 e8 e9",
      "d1 d2 d3 / d4 d5 d6",
      "d7 d8 d9",
      "rodapé que também atravessa a página toda",
    ]);
  });

  it("separa as colunas que o Tesseract tiver juntado numa linha só", () => {
    const junta = (a: string, b: string, y: number): Linha => ({ palavras: [...linha(a, 0, y).palavras, ...linha(b, 800, y).palavras] });
    expect(lido([[junta("e1 e2 e3", "d1 d2 d3", 0), junta("e4 e5 e6", "d4 d5 d6", 60)]])).toEqual(["e1 e2 e3 / e4 e5 e6", "d1 d2 d3 / d4 d5 d6"]);
  });

  it("lê a tabela fileira por fileira e baixa a certeza só dela", () => {
    const fileira = (y: number, ...celulas: string[]) => celulas.map((c, i) => [linha(c, i * 500, y)]);
    const blocos = emOrdemDeLeitura([
      [linha("uma frase comum antes da tabela toda", 0, 0)],
      ...fileira(200, "Mês", "Água", "Luz"),
      ...fileira(260, "Maio", "812", "1204"),
    ]);
    const palavras = blocos.flatMap((b) => b.linhas.flatMap((l) => l.palavras));
    expect(palavras.map((p) => p.texto).join(" ")).toBe("uma frase comum antes da tabela toda Mês Água Luz Maio 812 1204");
    expect(palavras.map((p) => p.certeza)).toEqual([...Array(7).fill(90), ...Array(6).fill(50)]);
  });

  it("uma página sem palavras não dá blocos", () => {
    expect(emOrdemDeLeitura([[{ palavras: [] }]])).toEqual([]);
  });
});
