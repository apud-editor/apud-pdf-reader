// A raiz e o somatório no meio da frase, com os pedaços como o PDF.js os entrega de um PDF do LaTeX: a linha de base
// deles é no alto do desenho, e o fim da linha vem marcado onde não há.
import { describe, expect, it } from "vitest";
import { emTrechos, viraTrecho, type Letras, type Pedaco } from "./trechos.ts";

const LETRAS: Letras = {
  texto: { ascent: 0.7, descent: -0.19, fontFamily: "serif" },
  sinais: { ascent: 0.75, descent: -0.19, fontFamily: "serif" },
  grandes: { ascent: 0.04, descent: -0.6, fontFamily: "serif" },
};
const p = (str: string, x: number, y: number, width: number, mais: { tamanho?: number; letra?: string; fim?: boolean } = {}): Pedaco => ({
  str, width, transform: [mais.tamanho ?? 12, 0, 0, mais.tamanho ?? 12, x, y], fontName: mais.letra ?? "texto", hasEOL: !!mais.fim,
});
const quebra = (x: number, y: number): Pedaco => ({ str: "", width: 0, transform: [12, 0, 0, 12, x, y], fontName: "texto", hasEOL: true });
/** As linhas, como quem copia as vê. */
const linhas = (ps: Pedaco[]) => emTrechos(ps, LETRAS).map((t) => t.texto + (t.fimDaLinha ? "\n" : "")).join("").trimEnd().split("\n");

describe("o sinal pendurado", () => {
  it("é da linha em que está, e usa a altura dela", () => {
    const ps = [p("o lado do canteiro,", 85, 620, 100, { fim: true }), quebra(189, 628), p("√", 189, 627.7, 10, { letra: "sinais" }), p("a", 199, 620, 6), p(" = 2,76 m, não muda", 205, 620, 100, { fim: true }), p("durante o ano.", 85, 601, 80)];
    expect(linhas(ps)).toEqual(["o lado do canteiro, √a = 2,76 m, não muda", "durante o ano."]);
    const [antes, raiz] = emTrechos(ps, LETRAS);
    expect([raiz!.quadro.y1, raiz!.quadro.y2]).toEqual([antes!.quadro.y1, antes!.quadro.y2]);
    // O espaço que o PDF.js não pôs ocupa o vão que havia.
    expect(raiz!.quadro.x1).toBeCloseTo(antes!.quadro.x2);
  });

  it("no começo da linha, abre a linha certa, e no fim fica na dela", () => {
    expect(linhas([p("A conta de um lado", 85, 744, 100), quebra(85, 727), p("√", 85, 727.7, 10, { letra: "sinais" }), p("a é pequena", 95, 720, 60)])).toEqual(["A conta de um lado", "√a é pequena"]);
    expect(linhas([p("a soma é ", 85, 620, 50), p("∑", 135, 628, 10, { letra: "grandes", tamanho: 10 }), p("De tarde", 85, 590, 50)])).toEqual(["a soma é ∑", "De tarde"]);
  });

  it("os limites do somatório não partem a frase, e o caractere invisível não vai na cópia", () => {
    const ps = [p("a soma ", 85, 620, 40), p("∑", 125, 628, 10, { letra: "grandes", tamanho: 10 }), p("\ufe01", 135, 628, 0, { letra: "grandes", tamanho: 10, fim: true }), p("N", 135, 625, 6, { tamanho: 8, fim: true }), p("i=1", 135, 617, 10, { tamanho: 8 }), p(" ", 145, 617, 2, { tamanho: 8 }), p("V é grande", 148, 620, 50)];
    expect(linhas(ps)).toEqual(["a soma ∑Ni=1 V é grande"]);
    // A estrutura do PDF conta os trechos por aqui.
    expect(emTrechos(ps, LETRAS)).toHaveLength(ps.filter(viraTrecho).length);
  });
});

it("a fração continua em duas linhas: lado a lado, um meio pareceria doze", () => {
  expect(linhas([p("na forma ", 85, 620, 50), p("1", 135, 625, 4, { tamanho: 8, fim: true }), p("2", 135, 616, 4, { tamanho: 8 }), p(" do lado", 140, 620, 40)])).toEqual(["na forma 1", "2 do lado"]);
});

it("duas linhas seguidas continuam duas, mesmo com um título grande antes", () => {
  expect(linhas([p("A horta", 85, 700, 90, { tamanho: 24 }), p("Uma linha", 85, 670, 60), p("outra linha", 85, 655, 60), p("ao lado", 300, 670, 60)])).toEqual(["A horta", "Uma linha", "outra linha", "ao lado"]);
});
