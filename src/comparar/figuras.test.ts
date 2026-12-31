// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compararFiguras, diferem, semBeirada, type AbrirImagem, type Figura, type Pontos } from "./figuras.ts";

type Desenho = (x: number, y: number) => number;
/** Uma figura é uma conta: que cinza há em cada ponto, de 0 a 1 nos dois lados. */
const desenhos = new Map<Figura, { desenho: Desenho; largura: number; altura: number }>();
const numeros = new Map<Desenho, number>();
const figura = (desenho: Desenho, pagina = 0, lugar = 0, largura = 300, altura = 200): Figura => {
  if (!numeros.has(desenho)) numeros.set(desenho, numeros.size + 1);
  const f: Figura = { pagina, caixa: { x1: lugar, y1: lugar, x2: lugar + largura, y2: lugar + altura }, imagem: { tipo: "png", dados: new Uint8Array([numeros.get(desenho)!]) } };
  desenhos.set(f, { desenho, largura, altura });
  return f;
};
const abrir: AbrirImagem = async (f) => {
  const { desenho, largura, altura } = desenhos.get(f)!;
  return { largura, altura, no: (l, h) => pontos(desenho, l, h) };
};
function pontos(desenho: Desenho, largura: number, altura: number): Pontos {
  const dados = new Uint8ClampedArray(largura * altura * 3);
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) dados.fill(desenho((x + 0.5) / largura, (y + 0.5) / altura) * 255, (y * largura + x) * 3, (y * largura + x) * 3 + 3);
  return { largura, altura, dados };
}
const dentro = (x: number, y: number, x1: number, y1: number, x2: number, y2: number) => x > x1 && x < x2 && y > y1 && y < y2;
/** Uma planta: paredes, e um número num canto. */
const planta = (numero: "7" | "8"): Desenho => (x, y) => {
  if (Math.abs(x - 0.5) < 0.01 || Math.abs(y - 0.4) < 0.01) return 0.1;
  // O "8" tem também a barra da esquerda.
  if (dentro(x, y, 0.72, 0.7, 0.728, 0.74)) return 0.1;
  return numero === "8" && dentro(x, y, 0.705, 0.7, 0.713, 0.74) ? 0.1 : 0.95;
};
const morro: Desenho = (x, y) => 0.4 + 0.3 * Math.sin(x * 9) * Math.cos(y * 7);

describe("as duas mostram a mesma coisa?", () => {
  it("uma foto salva de novo, com a sujeira do JPEG", () => {
    let n = 1;
    const sujeira = () => ((n = (n * 48271) % 2147483647) % 21) / 255 - 0.04;
    expect(diferem(pontos(morro, 720, 480), pontos((x, y) => morro(x, y) + sujeira(), 720, 480))).toBe(0);
  });
  it("um ponto para o lado não é diferença; um número trocado é", () => {
    expect(diferem(pontos(planta("8"), 720, 480), pontos((x, y) => planta("8")(x + 1 / 720, y), 720, 480))).toBeLessThan(9);
    expect(diferem(pontos(planta("8"), 720, 480), pontos(planta("7"), 720, 480))).toBeGreaterThanOrEqual(24);
  });
});

it("a mesma figura, maior e em outra página, não é mudança", async () => {
  expect(await compararFiguras([figura(morro), figura(planta("8"), 0, 300)], [figura(planta("8"), 2, 10, 450, 300), figura(morro, 1)], abrir)).toEqual([]);
});

it("a que mudou acha a sua; a que entrou e a que saiu ficam sozinhas", async () => {
  const [oito, sete, foto] = [figura(planta("8")), figura(planta("7")), figura(morro, 0, 300)];
  expect(await compararFiguras([foto, oito], [sete], abrir)).toEqual([{ antiga: oito, nova: sete }, { antiga: foto }]);
  expect(await compararFiguras([], [sete], abrir)).toEqual([{ nova: sete }]);
});

it("o emblema do alto de todas as páginas conta uma vez", async () => {
  const sete = planta("7");
  const [a, b] = [[0, 1, 2].map((p) => figura(morro, p)), [0, 1, 2].map((p) => figura(sete, p))];
  expect(await compararFiguras(a, b, abrir)).toEqual([{ antiga: a[0], nova: b[0] }]);
  expect(await compararFiguras(a, [figura(morro)], abrir)).toEqual([]);
});

it("duas que trocaram de página, uma que falta numa, uma que virou outra que já havia: nenhuma se cala", async () => {
  const [sete, oito] = [planta("7"), planta("8")];
  const [a, b] = [[figura(sete, 0), figura(oito, 1)], [figura(oito, 0), figura(sete, 1)]];
  const sobre = (x: Figura[], y: Figura[], noMesmoLugar: [Figura, Figura][]) => ({ noMesmoLugar, todas: [x, y] as const, paginas: [4, 4] as const });
  expect(await compararFiguras(a, b, abrir, sobre(a, b, [[a[0]!, b[0]!], [a[1]!, b[1]!]]))).toEqual([{ antiga: a[0], nova: b[0] }, { antiga: a[1], nova: b[1] }]);
  // O selo de todas as páginas falta na terceira. As outras três já se viram iguais.
  const [selos, tres] = [[0, 1, 2, 3].map((p) => figura(sete, p)), [0, 1, 3].map((p) => figura(sete, p))];
  expect(await compararFiguras([selos[2]!], [], abrir, sobre(selos, tres, []))).toEqual([{ antiga: selos[2] }]);
  // Com uma página a mais, há um a mais, e ninguém mudou nada.
  expect(await compararFiguras([], [selos[3]!], abrir, { ...sobre(selos.slice(0, 3), selos, []), paginas: [3, 4] })).toEqual([]);
});

it("uma figura nova empurra as outras: só ela entrou", async () => {
  const [sete, oito] = [planta("7"), planta("8")];
  const [a, b] = [[figura(sete)], [figura(oito), figura(sete, 0, 300)]];
  expect(await compararFiguras(a, b, abrir, { noMesmoLugar: [[a[0]!, b[0]!]], todas: [a, b], paginas: [1, 1] })).toEqual([{ nova: b[0] }]);
});

it("uma que não abre: das figuras não se diz nada", async () => {
  const erro = console.error;
  console.error = () => {};
  expect(await compararFiguras([figura(morro)], [figura(morro)], () => Promise.reject(new Error("não abriu")))).toBeNull();
  console.error = erro;
});

it("a beirada branca sai; uma figura toda branca fica inteira", () => {
  const data = new Uint8ClampedArray(6 * 5 * 4).fill(255);
  expect(semBeirada({ data, largura: 6, altura: 5 })).toEqual({ x1: 0, y1: 0, x2: 6, y2: 5 });
  data[(2 * 6 + 1) * 4] = 0;
  data[(3 * 6 + 4) * 4 + 1] = 90;
  expect(semBeirada({ data, largura: 6, altura: 5 })).toEqual({ x1: 1, y1: 2, x2: 5, y2: 4 });
});
