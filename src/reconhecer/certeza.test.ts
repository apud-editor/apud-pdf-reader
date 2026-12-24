import { expect, it } from "vitest";
import { soOQueSeLeu } from "./certeza.ts";

const linha = (...palavras: [string, number][]) => ({ palavras: palavras.map(([texto, certeza]) => ({ texto, certeza, x1: 0, y1: 0, x2: 1, y2: 1 })) });
const ficou = (...linhas: ReturnType<typeof linha>[]) => soOQueSeLeu([{ linhas }]).map((b) => b.linhas.map((l) => l.palavras.map((p) => p.texto).join(" ")));

// Os números são os que o reconhecimento deu em páginas de verdade: impressa, com letra de mão e rabiscada.
it("na linha impressa, fica até a palavra duvidosa; na letra de mão, só o que se leu com certeza", () => {
  expect(ficou(linha(["dele", 96], ["continua", 95], ["no", 90], ["galpão", 32], ["e", 96], ["que", 96], ["o", 88], ["pneu", 70], ["já", 95], ["foi", 94], ["trocado.", 95]))).toEqual([["dele continua no galpão e que o pneu já foi trocado."]]);
  expect(ficou(linha(["dele", 91], ["continua", 0], ["no", 95], ["galpão", 90], ["e", 96], ["que", 95], ["o", 50], ["pneujá", 50], ["doi", 93], ["bocado:", 31]))).toEqual([["dele no galpão e que doi"]]);
});

it("de um rabisco não sai palavra nenhuma", () => {
  expect(ficou(linha(["ANYV", 51], ["NUA", 58], ["YUANDIYU", 0], ["NO", 75], ["UND", 1]), linha(["/L", 55], ["NVIAADO", 6], ["O", 50]))).toEqual([]);
});

it("a tabela, que sai toda com a certeza baixa, fica", () => {
  expect(ficou(linha(["Alface", 50], ["Rúcula", 50], ["Hoitelã", 41], ["Salsa", 50]))).toEqual([["Alface Rúcula Salsa"]]);
});
