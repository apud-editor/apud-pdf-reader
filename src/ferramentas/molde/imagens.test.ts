import { expect, it } from "vitest";
import type { Trecho } from "../../contratos/pdf.ts";
import { acharImagens } from "./imagens.ts";
import type { Aberto } from "./prateleira.ts";

/** Cada página é quantas letras ela tem e quanto da folha as fotos cobrem. `null` não abre. */
function pdf(...paginas: ([letras: number, fotos: number] | null)[]) {
  const desenhadas: number[] = [];
  const aberto: Aberto = {
    paginas: paginas.length,
    pagina: async (numero) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async (n) => void desenhadas.push(n),
    texto: async (n) => {
      if (!paginas[n - 1]) throw new Error("não abre");
      return [{ texto: "a".repeat(paginas[n - 1]![0]) }] as Trecho[];
    },
    // Duas faixas.
    fotos: (n) => [0, 1].map((i) => ({ x1: 0, x2: 600, y1: i * 400, y2: i * 400 + 400 * paginas[n - 1]![1] })),
    fechar: async () => {},
  };
  return { aberto, desenhadas };
}
const parar = new AbortController().signal;

it("são imagem as cobertas de foto e sem texto; a em branco, a com texto e a que não abre, não", async () => {
  const { aberto, desenhadas } = pdf([900, 0], [0, 1], [0, 0], null, [12, 0.9], [900, 1], [0, 0.4]);
  expect(await acharImagens(aberto, parar)).toEqual([2, 5]);
  // Só se desenha o que não tem texto.
  expect(desenhadas).toEqual([2, 3, 5, 7]);
});

it("num livro escaneado não desenha todas para saber", async () => {
  const { aberto, desenhadas } = pdf(...Array.from({ length: 300 }, (): [number, number] => [0, 1]));
  expect(await acharImagens(aberto, parar)).toHaveLength(300);
  expect(desenhadas).toHaveLength(8);
});

it("para quando a pessoa tira o arquivo", async () => {
  await expect(acharImagens(pdf([0, 1]).aberto, AbortSignal.abort())).rejects.toThrow();
});
