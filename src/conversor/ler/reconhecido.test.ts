import { expect, it } from "vitest";
import type { Linha } from "../../contratos/reconhecer.ts";
import { desentortar, emPe, paraPedacos } from "./reconhecido.ts";

/** Uma linha como o reconhecimento a mede, em pixels de uma imagem de 300 pontos por polegada. */
const linha = (texto: string, base: number, tamanho: number): Linha => {
  const px = (tamanho * 300) / 72;
  let x = 300;
  return {
    palavras: texto.split(" ").map((t) => {
      const x1 = x;
      x += t.length * px * 0.5;
      const x2 = x;
      x += px * 0.3;
      return { texto: t, x1, x2, y1: base - px * (/[A-Zbdfhklt]/.test(t) ? 0.7 : 0.47), y2: base + (/[gjpqyç,]/.test(t) ? px * 0.21 : 0), certeza: 95 };
    }),
  };
};
const ESCALA = 300 / 72;

it("chega ao tamanho da letra pela altura das palavras, e o que é quase igual fica igual", () => {
  const ps = paraPedacos([{ linhas: [linha("A rega", 300, 22)] }, { linhas: [linha("Regue os vasos de manhã cedo", 500, 12), linha("nas manhãs sem vento nem chuva", 560, 12.8), linha("e nunca ao sol", 620, 11.4)] }], ESCALA);
  const tamanhos = [0, 1].map((b) => new Set(ps.filter((p) => p.lido!.bloco === b).map((p) => p.tamanho)));
  expect([...tamanhos[1]!]).toEqual([12]);
  expect([...tamanhos[0]!]).toEqual([21]);
});

it("põe tudo nas medidas da página, com o espaço entre as palavras", () => {
  const ps = paraPedacos([{ linhas: [linha("vaso de barro", 600, 12)] }], ESCALA);
  expect(ps.map((p) => p.texto)).toEqual(["vaso ", "de ", "barro"]);
  expect(ps[0]!.xs[0]).toBeCloseTo(72);
  expect(ps[0]!.base).toBeCloseTo(144);
  for (const p of ps) expect(p.xs).toHaveLength(p.texto.length + 1);
});

it("uma página sem palavra nenhuma não dá erro", () => {
  expect(paraPedacos([{ linhas: [{ palavras: [] }] }], ESCALA)).toEqual([]);
});

it("a folha escaneada de lado ou de cabeça para baixo fica em pé", () => {
  // Uma imagem de 200 × 100, com uma palavra no canto de cima, à esquerda.
  const blocos = [{ linhas: [{ palavras: [{ texto: "vaso", x1: 10, y1: 20, x2: 15, y2: 60, certeza: 90 }] }] }];
  const vira = (giro: 0 | 90 | 180 | 270) => {
    const { x1, y1, x2, y2 } = emPe(blocos, giro, { largura: 200, altura: 100 })[0]!.linhas[0]!.palavras[0]!;
    return [x1, y1, x2, y2];
  };
  expect(vira(0)).toEqual([10, 20, 15, 60]);
  expect(vira(90)).toEqual([40, 10, 80, 15]);
  expect(vira(180)).toEqual([185, 40, 190, 80]);
  expect(vira(270)).toEqual([20, 185, 60, 190]);
});

it("numa folha torta, as linhas voltam a começar na mesma margem, e a letra ao tamanho dela", () => {
  // Duas linhas retas, com palavras de 100 × 20, entortadas 3 graus em torno do meio delas.
  const [cos, sen] = [Math.cos(Math.PI / 60), Math.sin(Math.PI / 60)];
  const torta = (x: number, y: number) => {
    const [dx, dy] = [x + 50 - 250, y + 10 - 210];
    const [mx, my, l, a] = [250 + dx * cos - dy * sen, 210 + dx * sen + dy * cos, 100 * cos + 20 * sen, 100 * sen + 20 * cos];
    return { texto: "vasos", x1: mx - l / 2, x2: mx + l / 2, y1: my - a / 2, y2: my + a / 2, certeza: 90 };
  };
  const linhas = [100, 300].map((y) => ({ palavras: [torta(100, y), torta(300, y)] }));
  const retas = desentortar([{ linhas }], 3)[0]!.linhas.map((l) => l.palavras.map((p) => [p.x1, p.y1, p.x2, p.y2].map(Math.round)));
  expect(retas).toEqual([
    [[100, 100, 200, 120], [300, 100, 400, 120]],
    [[100, 300, 200, 320], [300, 300, 400, 320]],
  ]);
  const quase = [{ linhas }];
  expect(desentortar(quase, 0.1)).toBe(quase);
});
