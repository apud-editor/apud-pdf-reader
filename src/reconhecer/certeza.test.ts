import { describe, expect, it } from "vitest";
import type { Bloco, Exame, Palavra } from "../contratos/reconhecer.ts";
import { soOQueSeLeu } from "./certeza.ts";
import { anguloDaArrumacao, caixaNaOriginal } from "./imagem.ts";
import { descida, subida } from "./linhas.ts";

const textosDe = (blocos: Bloco[]) => blocos.map((b) => b.linhas.map((l) => l.palavras.map((p) => p.texto).join(" ")));
const linha = (...palavras: [string, number][]) => ({ palavras: palavras.map(([texto, certeza]) => ({ texto, certeza, x1: 0, y1: 0, x2: 1, y2: 1 })) });
const ficou = (...linhas: ReturnType<typeof linha>[]) => textosDe(soOQueSeLeu([{ linhas }]));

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

describe("com as palavras no lugar delas na folha", () => {
  const LETRA = 50;
  const FOLHA = { largura: 2480, altura: 3508 };
  type Escrita = [texto: string, certeza: number, mais?: { sobe?: number; altura?: number; mancha?: number }];

  /** Uma linha escrita a `y` do alto. Quem não diz quanto sobe pousa no risco. `altura` é de uma sujeira, que não é letra; `mancha`, quanto uma pende da palavra. */
  function escrever(y: number, palavras: Escrita[], curva = (_x: number) => 0): { palavras: Palavra[] } {
    let x = 300;
    return {
      palavras: palavras.map(([texto, certeza, { sobe = 0, altura, mancha = 0 } = {}]) => {
        const [x1, risco] = [x, y - sobe + curva(x)];
        const x2 = (x = x1 + texto.length * LETRA * 0.45) - LETRA * 0.25;
        return altura ? { texto, certeza, x1, x2, y1: risco - altura, y2: risco } : { texto, certeza, x1, x2, y1: risco - subida(texto) * LETRA, y2: risco + descida(texto) * LETRA + mancha };
      }),
    };
  }
  /** Quanto a mão sobe ou desce de uma palavra para a outra, em pontos da imagem: menos que um décimo da letra. */
  const MAO = [3, -4, 5, 0, -5, 2, -3, 4, -1, 5, -4, 1];
  const aMao = (palavras: Escrita[]): Escrita[] => palavras.map(([texto, certeza], i) => [texto, certeza, { sobe: MAO[i % MAO.length]! }]);

  // Certezas medidas num livro de 1881: a média destas linhas fica entre 45 e 75.
  const GASTA: Escrita[][] = [
    [["Era", 41], ["um", 52], ["velho", 88], ["capitão-mór", 71], ["da", 93], ["villa,", 64], ["que", 90], ["elle", 62], ["não", 44], ["via.", 80]],
    [["Quando", 67], ["chegàmos", 10], ["a", 90], ["casa", 87], ["minha:", 15], ["Cromwell,", 38], ["porém", 50], ["morreu", 69], ["cedo.", 91]],
    [["os", 74], ["cubas", 46], ["aos", 31], ["pares,", 81], ["onde", 40], ["fôra", 22], ["o", 58], ["lagar.", 48]],
  ];
  const paragrafo = (y: number, linhas: Escrita[][], curva?: (x: number) => number): Bloco => ({ linhas: linhas.map((l, i) => escrever(y + i * 70, l, curva)) });
  const texto = (linhas: Escrita[][]) => linhas.map((l) => l.map(([t]) => t).join(" "));

  it("no livro gasto não some palavra nenhuma, nem numa linha em que quase tudo é duvidoso", () => {
    expect(textosDe(soOQueSeLeu([paragrafo(500, GASTA)]))).toEqual([texto(GASTA)]);
  });

  it("as mesmas palavras, com a mesma certeza, à mão: só o que se leu com certeza", () => {
    expect(textosDe(soOQueSeLeu([paragrafo(500, GASTA.map(aMao))]))).toEqual([["velho capitão-mór da que via."]]);
  });

  it("a folha curva, torta ou de lado continua sendo impressa", () => {
    // Perto da lombada, a linha sobe 90 pontos: quase duas letras.
    const naLombada = (x: number) => -90 * Math.max(0, (x - 900) / 1500) ** 2;
    expect(textosDe(soOQueSeLeu([paragrafo(500, GASTA, naLombada)]))).toEqual([texto(GASTA)]);
    for (const exame of [{ giro: 0, inclinacao: 3.4 }, { giro: 90, inclinacao: -1.2 }, { giro: 180, inclinacao: 0 }, { giro: 270, inclinacao: 0.8 }] satisfies Exame[]) {
      const torta = (b: Bloco): Bloco => ({ linhas: b.linhas.map((l) => ({ palavras: l.palavras.map((p) => ({ ...p, ...caixaNaOriginal(p, FOLHA, anguloDaArrumacao(exame)) })) })) });
      expect(textosDe(soOQueSeLeu([torta(paragrafo(500, GASTA))], exame))).toEqual([texto(GASTA)]);
      expect(textosDe(soOQueSeLeu([torta(paragrafo(500, GASTA.map(aMao)))], exame))).toEqual([["velho capitão-mór da que via."]]);
    }
  });

  it("uma mancha encostada em algumas palavras não faz do impresso um manuscrito", () => {
    const manchada = GASTA.map((l) => l.map(([t, c], i): Escrita => [t, c, i % 4 === 2 ? { mancha: 14 } : {}]));
    expect(textosDe(soOQueSeLeu([paragrafo(500, manchada)]))).toEqual([texto(GASTA)]);
  });

  it("a sujeira no meio da linha impressa sai: ou é baixa demais para ser letra, ou está fora do risco", () => {
    const suja: Escrita[] = [...GASTA[0]!.slice(0, 4), ["À", 11, { altura: 5 }], ...GASTA[0]!.slice(4), ["ada", 4, { sobe: 60, altura: 20 }]];
    expect(textosDe(soOQueSeLeu([paragrafo(500, [suja, ...GASTA.slice(1)])]))).toEqual([texto(GASTA)]);
  });

  it("o bilhete à mão no pé de uma folha impressa: a folha fica inteira, e dele só o que se leu com certeza", () => {
    const bilhete = aMao([["dele", 91], ["continua", 0], ["no", 95], ["galpão", 90], ["e", 96], ["que", 95], ["o", 50], ["pneujá", 50], ["doi", 93], ["bocado:", 31]]);
    expect(textosDe(soOQueSeLeu([paragrafo(500, GASTA), paragrafo(900, [bilhete])]))).toEqual([texto(GASTA), ["dele no galpão e que doi"]]);
  });

  it("numa folha impressa, o título gasto fica, e a mancha ou o rabisco solto sai", () => {
    const soltas: Escrita[][] = [[["CAPITULO", 56], ["III", 43]], [["So", 29]], [["E)", 37], ["BANG!", 24], ["IKO:", 0]]];
    expect(textosDe(soOQueSeLeu([paragrafo(500, GASTA), ...soltas.map((l, i) => paragrafo(900 + i * 200, [l]))]))).toEqual([texto(GASTA), ["CAPITULO III"]]);
  });
});
