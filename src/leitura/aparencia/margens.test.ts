import { describe, expect, it, vi } from "vitest";
import type { Pagina, PdfAberto } from "../../contratos/pdf.ts";
import { acharTinta, amostraDe, cortar, Medidor, RESPIRO, type Escrito } from "./margens.ts";

/** Uma folha pequena com retângulos de tinta: [x1, y1, x2, y2]. */
function folha(tintas: number[][], [largura, altura] = [100, 140], papel = 255) {
  const data = new Uint8ClampedArray(largura! * altura! * 4).fill(papel);
  for (const [x1, y1, x2, y2] of tintas) for (let y = y1!; y < y2!; y++) for (let x = x1!; x < x2!; x++) data.fill(0, (y * largura! + x) * 4, (y * largura! + x) * 4 + 3);
  return { data, width: largura!, height: altura! };
}

describe("achar o que está escrito", () => {
  it("pega tudo, do número no pé à nota na margem", () => {
    expect(acharTinta(folha([[20, 30, 80, 90]]))).toEqual({ x1: 20, y1: 30, x2: 80, y2: 90 });
    expect(acharTinta(folha([[20, 30, 80, 90], [49, 130, 51, 132], [4, 50, 5, 51]]))).toEqual({ x1: 4, y1: 30, x2: 80, y2: 132 });
  });
  it("o papel amarelado também é papel, e a página em branco é vazia", () => {
    expect(acharTinta(folha([[20, 30, 80, 90]], [100, 140], 235))).toEqual({ x1: 20, y1: 30, x2: 80, y2: 90 });
    expect(acharTinta(folha([]))).toBe("vazia");
  });
  it("na dúvida, não corta: a foto ou a borda escura que chega ao canto da folha", () => {
    expect(acharTinta(folha([[0, 0, 100, 40]]))).toBe("cheia");
    expect(acharTinta(folha([[0, 0, 100, 140]]))).toBe("vazia"); // Toda da mesma cor: não há o que cortar.
    expect(acharTinta(folha([[90, 0, 100, 140]]))).toBe("cheia");
  });
});

describe("o corte comum", () => {
  const paginas = (quantas: number, muda: (n: number) => Partial<Pagina> = () => ({})): Pagina[] =>
    Array.from({ length: quantas }, (_, i) => ({ numero: i + 1, largura: 600, altura: 800, giro: 0 as const, ...muda(i + 1) }));
  const texto = { x1: 92, y1: 92, x2: 508, y2: 708 };
  const escritas = (quantas: number, muda: Record<number, Escrito> = {}) => new Map<number, Escrito>(Array.from({ length: quantas }, (_, i) => [i + 1, muda[i + 1] !== undefined ? muda[i + 1]! : texto]));

  it("deixa um respiro em volta do que está escrito", () => {
    const [p] = cortar(paginas(1), escritas(1));
    expect(p).toMatchObject({ origem: { x: 92 - RESPIRO, y: 92 - RESPIRO }, largura: 416 + 2 * RESPIRO, altura: 616 + 2 * RESPIRO });
  });

  it("as páginas parecidas ficam todas do mesmo tamanho, também a de texto curto, a vazia e a que ainda não se mediu", () => {
    const feitas = escritas(5, { 2: { x1: 92, y1: 500, x2: 300, y2: 708 }, 3: "vazia" });
    feitas.delete(4);
    expect(new Set(cortar(paginas(5), feitas).map((p) => `${p.largura} ${p.altura} ${p.origem?.x} ${p.origem?.y}`)).size).toBe(1);
  });

  it("a página que foge à regra não estraga o corte das outras, e não perde nada", () => {
    const nota = { ...texto, x1: 20 };
    const cortadas = cortar(paginas(7), escritas(7, { 3: nota, 5: null }));
    expect(cortadas[0]!.origem!.x).toBe(72);
    expect(cortadas[2]!.origem!.x).toBe(0);
    expect(cortadas[4]).toMatchObject({ largura: 600, altura: 800 });
  });

  it("nunca corta o que está escrito, em nenhuma página", () => {
    const feitas = new Map<number, Escrito>();
    for (let n = 1; n <= 60; n++) feitas.set(n, { x1: (n * 37) % 130, y1: (n * 53) % 170, x2: 600 - ((n * 41) % 140), y2: 800 - ((n * 29) % 150) });
    for (const p of cortar(paginas(60), feitas)) {
      const e = feitas.get(p.numero) as { x1: number; y1: number; x2: number; y2: number };
      const { x, y } = p.origem ?? { x: 0, y: 0 };
      expect(x <= e.x1 && y <= e.y1 && x + p.largura >= e.x2 && y + p.altura >= e.y2).toBe(true);
    }
  });

  it("a deitada tem o corte dela, e o começo da folha que não é zero conta", () => {
    const feitas = escritas(3, { 2: { x1: 30, y1: 92, x2: 570, y2: 708 } });
    const [a, b, c] = cortar(paginas(3, (n) => (n === 2 ? { giro: 90 } : n === 3 ? { origem: { x: 40, y: 40 }, largura: 520, altura: 720 } : {})), feitas);
    expect(a!.origem!.x).toBe(72);
    expect(b!.origem!.x).toBe(8);
    expect(c!.origem!.x).toBeGreaterThanOrEqual(40);
    expect(c!.origem!.x).toBeLessThanOrEqual(92 - RESPIRO);
  });

  it("uma carta de três linhas continua parecendo uma folha", () => {
    const [p] = cortar(paginas(1), new Map([[1, { x1: 280, y1: 390, x2: 320, y2: 410 }]]));
    expect(p!.largura).toBeGreaterThan(600 * 0.6);
    expect(p!.altura).toBeGreaterThan(800 * 0.6);
  });
});

it("mede a página como ela é, mesmo quando quem pede ainda não sabe o tamanho nem o giro dela", async () => {
  const pagina = vi.fn(async (numero: number): Promise<Pagina> => ({ numero, largura: 600, altura: 800, giro: 180 }));
  const pdf = { pagina, desenhar: async (_: number, t: HTMLCanvasElement) => void ([t.width, t.height] = [345, 460]) } as unknown as PdfAberto;
  // Na tela, o que está escrito fica no alto; na folha de cabeça para baixo, isso é o pé do PDF.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getImageData: () => folha([[50, 40, 300, 100]], [345, 460]) } as never);
  const medidor = new Medidor(pdf, () => {});
  await medidor.medir([{ numero: 1, largura: 600, altura: 800, giro: 0 }]);
  const e = medidor.escrito.get(1) as { y1: number; y2: number };
  expect(e.y1).toBeCloseTo((40 / 460) * 800, 0);
  expect(e.y2).toBeCloseTo((100 / 460) * 800, 0);
  vi.restoreAllMocks();
});

it("a amostra tem as páginas de perto e outras, espalhadas até o fim, sem medir um livro inteiro", () => {
  const paginas = Array.from({ length: 700 }, (_, i): Pagina => ({ numero: i + 1, largura: 600, altura: 800, giro: 0 }));
  const { ja, depois } = amostraDe(paginas, 300);
  expect(ja.map((p) => p.numero)).toEqual(expect.arrayContaining([299, 300, 301, 302]));
  expect(ja.length).toBeLessThanOrEqual(14);
  expect(ja.length + depois.length).toBeLessThanOrEqual(44);
  expect(Math.max(...[...ja, ...depois].map((p) => p.numero))).toBeGreaterThan(650);
  expect(amostraDe(paginas.slice(0, 1), 1)).toMatchObject({ ja: [{ numero: 1 }], depois: [] });
});
