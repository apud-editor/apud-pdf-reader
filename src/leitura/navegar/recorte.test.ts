// @vitest-environment node
// O pedaço que o balão mostra, com o motor e os PDFs de verdade.
import { createCanvas } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import type { Lugar, MotorDeTela, PdfAberto, Quadro } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { corridas, recortar, recorteDe, type Tinta } from "./recorte.ts";

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));
const tela = () => createCanvas(1, 1) as unknown as HTMLCanvasElement;

async function destino(pdf: PdfAberto, pagina: number): Promise<Lugar> {
  const link = (await pdf.links(pagina)).find((l) => l.tipo === "dentro");
  if (link?.tipo !== "dentro") throw new Error("sem link");
  return link.lugar;
}
/** O que está escrito dentro de um quadro da página. */
async function escrito(pdf: PdfAberto, pagina: number, q: Quadro) {
  const dentro = (await pdf.texto(pagina)).filter((t) => t.quadro.x1 >= q.x1 && t.quadro.x2 <= q.x2 && t.quadro.y1 >= q.y1 && t.quadro.y2 <= q.y2);
  return dentro.map((t) => t.texto).join(" ");
}

describe.each(["horta.pdf", "giradas.pdf"])("%s", (nome) => {
  it.each(["Figura 1", ""])("o link para a figura mostra ela com a legenda, e só ela (link: '%s')", async (texto) => {
    const pdf = await motor.abrir(pdfDeProva(nome));
    const r = await recorteDe(pdf, await destino(pdf, 5), texto, tela);
    expect(r).toMatchObject({ pagina: 3, nome: "Figura 1" });
    const dentro = await escrito(pdf, 3, r.quadro);
    for (const t of ["Dois dedos livres", "Drenagem", "Figura 1. As camadas do vaso"]) expect(dentro).toContain(t);
    expect(dentro).not.toContain("No fundo vai a drenagem");
    expect(dentro).not.toContain("seguram a água");
  });

  it("o link para a tabela mostra a tabela inteira", async () => {
    const pdf = await motor.abrir(pdfDeProva(nome));
    const r = await recorteDe(pdf, await destino(pdf, 2), "Tabela 1", tela);
    expect(r).toMatchObject({ pagina: 4, nome: "Tabela 1" });
    const dentro = await escrito(pdf, 4, r.quadro);
    for (const t of ["Tabela 1", "Alface", "Tomate-cereja"]) expect(dentro).toContain(t);
  });
});

it("sem figura, mostra a faixa da página que começa no destino", async () => {
  const pdf = await motor.abrir(pdfDeProva("horta.pdf"));
  const rega = (await pdf.sumario()).find((i) => i.titulo === "A rega")!;
  const r = await recorteDe(pdf, rega.lugar!, "A rega", tela);
  expect(r.nome).toBeNull();
  expect(await escrito(pdf, 5, r.quadro)).toMatch(/^A rega/);
  expect(r.quadro.y2 - r.quadro.y1).toBeLessThan(230);
});

it("numa página que é só imagem, e sem altura no destino, ainda há o que mostrar", async () => {
  const pdf = await motor.abrir(pdfDeProva("escaneado.pdf"));
  const { quadro, nome } = await recorteDe(pdf, { pagina: 2 }, "", tela);
  expect(nome).toBeNull();
  expect(quadro.x2 - quadro.x1).toBeGreaterThan(200);
  expect(quadro.y2 - quadro.y1).toBeGreaterThan(50);
});

it("a página que não abre rejeita, e o balão diz isso", async () => {
  const pdf = await motor.abrir(pdfDeProva("pagina-estragada.pdf"));
  await expect(recorteDe(pdf, { pagina: 4 }, "", tela)).rejects.toThrow();
});

// Uma página inventada de 600 × 800, com blocos de tinta onde se quiser.
const linha = (texto: string, x1: number, y1: number, x2: number, alto = 12) => ({ texto, x1, y1, x2, y2: y1 + alto });
const frase = "uma linha comprida de um parágrafo qualquer do texto";
const paragrafo = (x1: number, x2: number, de: number, quantas: number) => Array.from({ length: quantas }, (_, i) => linha(frase, x1, de + i * 16, x2));
function pagina(trechos: ReturnType<typeof linha>[], desenhos: Quadro[]) {
  const tinta: Tinta = { largura: 600, altura: 800, escala: 1, pontos: new Uint8Array(600 * 800) };
  for (const b of [...trechos, ...desenhos]) for (let y = b.y1; y < b.y2; y++) tinta.pontos.fill(1, y * 600 + b.x1, y * 600 + b.x2);
  return { largura: 600, altura: 800, trechos, tinta };
}

it("com duas colunas, a figura de uma não leva o texto da outra", () => {
  const p = pagina([...paragrafo(40, 280, 60, 40), ...paragrafo(320, 560, 60, 4), linha("Figura 2. O regador", 320, 300, 430), ...paragrafo(320, 560, 340, 10)], [{ x1: 350, y1: 150, x2: 530, y2: 280 }]);
  const r = recortar({ ...p, alvo: { x: 320, y: 145 }, texto: "Fig. 2" });
  expect(r).toMatchObject({ nome: "Figura 2", x1: 310, x2: 540, y1: 140 });
  expect(r.y2).toBeLessThan(340);
});

it("'Figura 1 mostra…' no começo de um parágrafo não é uma legenda", () => {
  const p = pagina([linha("Figura 1 mostra o que acontece com a terra no verão", 40, 100, 560), ...paragrafo(40, 560, 116, 5)], []);
  expect(recortar({ ...p, alvo: { y: 90 }, texto: "Figura 1" }).nome).toBeNull();
});

it("a faixa não corta uma linha ao meio", () => {
  const p = pagina(paragrafo(40, 560, 60, 40), []);
  const r = recortar({ ...p, alvo: { y: 105 }, texto: "Capítulo 2" });
  for (const l of p.trechos) expect(l.y2 <= r.y1 || l.y1 >= r.y2 || (l.y1 >= r.y1 && l.y2 <= r.y2)).toBe(true);
});

it("junta os pedaços de uma linha, mas não as casas de uma tabela", () => {
  const c = corridas([linha("Alface", 40, 10, 80), linha("6 horas", 200, 10, 240), linha("roxa", 84, 10, 110)]);
  expect(c.map((x) => x.texto).sort()).toEqual(["6 horas", "Alface roxa"]);
});
