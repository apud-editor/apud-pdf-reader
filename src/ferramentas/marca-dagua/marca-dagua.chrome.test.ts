// @vitest-environment node
// A MARCA num Chrome de verdade: a letra e as imagens, que o jsdom não desenha. As imagens são feitas aqui mesmo.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const escolher = (p: Page, name: string) => p.getByRole("radio", { name, exact: true }).check({ force: true });

async function abrir(pdf: string) {
  const p = await telas.abrir(`pdf=${pdf}`);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-folha='1']");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Ferramentas" }).click();
  await p.getByRole("menuitem", { name: "Pôr marca-d'água…" }).click();
  await p.waitForSelector("[data-marca]");
  return p;
}
async function usarImagem(p: Page, name: string, buffer: Buffer) {
  const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, /^Escolher/).click()]);
  await escolha.setFiles({ name, mimeType: "image/png", buffer });
}
/** Uma imagem de 300 × 200, desenhada no próprio Chrome: vazia, com um quadro vermelho e outro azul. */
const imagem = async (p: Page, tipo: string) =>
  Buffer.from(
    await p.evaluate((tipo) => {
      const tela = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
      const pincel = tela.getContext("2d")!;
      pincel.fillStyle = "#d02020";
      pincel.fillRect(50, 40, 60, 120);
      pincel.fillStyle = "#2040d0";
      pincel.fillRect(190, 40, 60, 60);
      return tela.toDataURL(tipo, 1).split(",")[1]!;
    }, tipo),
    "base64",
  );
/** A marca da primeira página por dentro: o tamanho, o que há na beirada, e alguns pontos. */
const olhar = (p: Page, onde: [number, number][] = []) =>
  p.locator("[data-marca]").first().evaluate(async (img: HTMLImageElement, onde) => {
    await img.decode();
    const [largura, altura] = [img.naturalWidth, img.naturalHeight];
    const pincel = Object.assign(document.createElement("canvas"), { width: largura, height: altura }).getContext("2d")!;
    pincel.drawImage(img, 0, 0);
    const { data } = pincel.getImageData(0, 0, largura, altura);
    const cheio = (x: number, y: number) => data[4 * (y * largura + x) + 3]! > 0;
    let [x1, y1, x2, y2] = [largura, altura, -1, -1];
    for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) if (cheio(x, y)) [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
    return { largura, altura, folga: [x1, y1, largura - 1 - x2, altura - 1 - y2], pontos: onde.map(([x, y]) => [...data.slice(4 * (Math.round(y * altura) * largura + Math.round(x * largura)), 4 * (Math.round(y * altura) * largura + Math.round(x * largura)) + 4)]) };
  }, onde);

it("o texto sai inteiro, na letra do programa, e as letras com sinais e rabos não se cortam", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  const razoes: number[] = [];
  for (const texto of ["CÓPIA", "Ângela Ünal, çÇgjQ", "fJ", "i", "x".repeat(60)]) {
    await p.getByLabel("Texto da marca").fill(texto);
    const antes = razoes.length ? await p.locator("[data-marca]").first().getAttribute("src") : null;
    if (antes) await p.waitForTimeout(150);
    const { largura, altura, folga } = await olhar(p);
    // Rente ao que se vê: recortada, encosta nas quatro beiradas, e não passa do tamanho combinado.
    expect(folga, texto).toEqual([0, 0, 0, 0]);
    expect([largura <= 1600, altura <= 500, largura > 20], texto).toEqual([true, true, true]);
    razoes.push(largura / altura);
    // O mesmo texto, medido com a letra solta na página.
    const medida = await p.evaluate((texto) => {
      const pincel = document.createElement("canvas").getContext("2d")!;
      pincel.font = `600 200px "IBM Plex Sans"`;
      const m = pincel.measureText(texto);
      return (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    }, texto);
    expect(Math.abs(largura / altura / medida - 1), texto).toBeLessThan(0.05);
  }
  expect(new Set(razoes.map((r) => r.toFixed(2))).size).toBe(5);
  await p.context().close();
});

it("nas folhas giradas, a marca cai no meio de cada página e cabe nela", { timeout: 60_000 }, async () => {
  const p = await abrir("giradas.pdf");
  await p.waitForFunction(() => document.querySelectorAll("[data-marca]").length >= 4);
  for (const posicao of ["Atravessada", "Reta"]) {
    await escolher(p, posicao);
    const lugares = await p.locator("[data-marca]").evaluateAll((marcas) =>
      marcas.map((m) => {
        const [r, f] = [m.getBoundingClientRect(), m.parentElement!.getBoundingClientRect()];
        return { fora: Math.max(f.left - r.left, f.top - r.top, r.right - f.right, r.bottom - f.bottom), meio: Math.hypot((r.left + r.right - f.left - f.right) / 2, (r.top + r.bottom - f.top - f.bottom) / 2), deitada: f.width > f.height };
      }),
    );
    expect(lugares.every((l) => l.fora < 0 && l.meio < 1)).toBe(true);
    expect(lugares.slice(0, 4).map((l) => l.deitada)).toEqual([false, true, false, true]);
  }
  await p.context().close();
});

it("um logotipo transparente entra rente e com as cores dele; o JPG entra inteiro; o que não é imagem diz por quê", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  const [png, jpg, vazia] = [await imagem(p, "image/png"), await imagem(p, "image/jpeg"), Buffer.from("isto não é uma imagem")];
  await escolher(p, "Imagem");
  await usarImagem(p, "logo.png", png);
  await p.getByText("logo.png").waitFor();
  const a = await olhar(p, [[0.1, 0.5], [0.9, 0.2], [0.5, 0.5]]);
  // Só o pedaço que se vê: de 50 a 250 de lado, de 40 a 160 de alto.
  expect(a).toEqual({ largura: 200, altura: 120, folga: [0, 0, 0, 0], pontos: [[0xd0, 0x20, 0x20, 255], [0x20, 0x40, 0xd0, 255], [0, 0, 0, 0]] });
  await usarImagem(p, "foto.jpg", jpg);
  await p.getByText("foto.jpg").waitFor();
  expect(await olhar(p)).toMatchObject({ largura: 300, altura: 200 });
  await usarImagem(p, "nada.png", vazia);
  await p.getByText("Está estragada").waitFor();
  expect(await p.locator("[data-marca]").count()).toBe(0);
  expect(telas.erros).toEqual([]);
  await p.context().close();
});
