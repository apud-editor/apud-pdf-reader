// As letras do LaTeX: o que elas dizem ao PDF nem sempre é o que está desenhado.
import { describe, expect, it } from "vitest";
import { letraDoPdf, traduzir } from "./letras.ts";

const letra = (nome: string) => ({ nome, negrito: false, italico: false, serifa: true, mono: false });

describe("as letras do LaTeX", () => {
  it("o ³ escrito do teclado, que o PDF diz ser 3, continua pequeno; o 3 continua 3", () => {
    expect(traduzir("3", letra("LMRoman12-Regular"), 0xb3)).toBe("³");
    expect(traduzir("3", letra("LMRoman12-Regular"), 0x33)).toBe("3");
    expect(traduzir("3", letra("Calibri"), 0xb3)).toBe("3");
  });

  it("os sinais grandes que o PDF não diz quais são", () => {
    // Sem nome, o PDF.js devolve o próprio número da letra na fonte.
    expect(["P", "Z", "p"].map((c) => traduzir(c, letra("CMEX10"), c.charCodeAt(0)))).toEqual(["∑", "∫", "√"]);
    expect(traduzir("P", letra("CMR10"), 0x50)).toBe("P");
  });

  it("o caractere invisível que só escolhe o desenho não é texto", () => {
    expect(traduzir("∑\ufe01", letra("LMMathExtension10-Regular"))).toBe("∑");
  });

  it("a de contas que se diz de largura fixa não vira letra de máquina de escrever", () => {
    expect(letraDoPdf({ name: "ABCDEF+LMMathSymbols8-Regular", isMonospace: true }).mono).toBe(false);
    expect(letraDoPdf({ name: "ABCDEF+LMMono10-Regular", isMonospace: true }).mono).toBe(true);
  });
});
