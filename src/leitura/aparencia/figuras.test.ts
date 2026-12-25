// @vitest-environment node
// Até onde vai a figura de cada foto, para ela não se rasgar na página escura.
import { createCanvas } from "@napi-rs/canvas";
import { expect, it } from "vitest";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { quadroNaTela, tamanhoNaTela } from "../medidas.ts";
import { porDePe, type Caixa, type Tinta } from "../navegar/recorte.ts";
import { figurasInteiras } from "./figuras.ts";

const linha = (texto: string, x1: number, y1: number, x2: number) => ({ texto, x1, y1, x2, y2: y1 + 12 });
const frase = "uma linha comprida de um parágrafo qualquer do texto";
const paragrafo = (de: number, quantas: number, x1 = 40, x2 = 560) => Array.from({ length: quantas }, (_, i) => linha(frase, x1, de + i * 16, x2));
/** Uma página inventada de 600 × 800, com blocos de tinta. */
function pagina(trechos: ReturnType<typeof linha>[], fotos: Caixa[], desenhos: Caixa[]) {
  const tinta: Tinta = { largura: 600, altura: 800, escala: 1, pontos: new Uint8Array(600 * 800) };
  for (const b of [...trechos, ...fotos, ...desenhos]) for (let y = b.y1; y < b.y2; y++) tinta.pontos.fill(1, y * 600 + b.x1, y * 600 + b.x2);
  return { largura: 600, altura: 800, trechos, tinta, fotos };
}
const caixa = (x1: number, y1: number, x2: number, y2: number): Caixa => ({ x1, y1, x2, y2 });
const foto = caixa(200, 200, 400, 300);

it("a foto sozinha fica como está, também dentro de uma tabela e com a legenda perto", () => {
  expect(figurasInteiras(pagina([...paragrafo(100, 5), linha("Figura 1. O vaso", 250, 306, 350), ...paragrafo(330, 5)], [foto], []))).toEqual([foto]);
  const grade = [caixa(100, 198, 500, 199), caixa(100, 301, 500, 302), caixa(100, 198, 101, 302), caixa(499, 198, 500, 302)];
  expect(figurasInteiras(pagina([linha("Alface", 110, 240, 150)], [foto], grade))).toEqual([foto]);
});

it("com seta e nome que passam da beirada, a figura é tudo, menos o parágrafo e a legenda", () => {
  const seta = caixa(130, 250, 260, 251);
  const p = pagina([...paragrafo(100, 5), linha("raiz", 100, 245, 126), linha("Figura 1. O vaso", 250, 306, 350), ...paragrafo(330, 5)], [foto], [seta]);
  const [figura, ...outras] = figurasInteiras(p);
  expect(outras).toEqual([]);
  expect(figura!.x1).toBeLessThanOrEqual(100);
  expect(figura!.x1).toBeGreaterThan(85);
  expect(figura).toMatchObject({ x2: 405, y1: 195 });
  // Desce até a legenda, sem entrar nela.
  expect(figura!.y2).toBeGreaterThanOrEqual(300);
  expect(figura!.y2).toBeLessThanOrEqual(306);
});

it("o parágrafo ao lado da figura não entra, mesmo que a seta chegue perto dele", () => {
  const p = pagina([...paragrafo(180, 7, 40, 180), linha("e pronto.", 40, 292, 90), ...paragrafo(330, 5)], [foto], [caixa(183, 250, 260, 251), caixa(395, 280, 450, 281)]);
  const [figura] = figurasInteiras(p);
  expect(figura!.x1).toBeGreaterThanOrEqual(180);
  expect(figura!.x2).toBe(455);
});

it("formulas.pdf: a figura vai do nome 'antes da chuva' à ponta da seta da direita", async () => {
  const pdf = await (await motorDosTestes()).abrir(pdfDeProva("formulas.pdf"));
  const folha = await pdf.pagina(2);
  const tela = createCanvas(1, 1) as unknown as HTMLCanvasElement;
  await pdf.desenhar(2, tela, 1);
  const trechos = await pdf.texto(2);
  const naTela = (q: Parameters<typeof quadroNaTela>[2]) => {
    const c = quadroNaTela(folha, 1, q);
    return caixa(c.left, c.top, c.left + c.width, c.top + c.height);
  };
  const { pagina: _, ...dePe } = porDePe(folha, trechos, tela, 1);
  const fotos = pdf.fotos!(2)!.map(naTela);
  expect(fotos).toHaveLength(1);
  const figuras = figurasInteiras({ ...tamanhoNaTela(folha, 1), ...dePe, fotos });
  expect(figuras).toHaveLength(1);
  const [f] = figuras as [Caixa];
  const dentro = trechos.filter((t) => t.texto.trim()).filter((t) => {
    const c = naTela(t.quadro);
    return c.x1 < f.x2 && c.x2 > f.x1 && c.y1 < f.y2 && c.y2 > f.y1;
  });
  expect(dentro.map((t) => t.texto).sort()).toEqual(["alface e couve", "antes da chuva", "tomate"]);
  for (const t of dentro) expect(naTela(t.quadro).x1).toBeGreaterThan(f.x1);
  expect([f.x1 < 141, f.x2 > 485]).toEqual([true, true]);
});
