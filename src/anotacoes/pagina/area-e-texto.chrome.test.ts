// @vitest-environment node
// MARCAR E ESCREVER NA PÁGINA num Chrome de verdade, no programa montado e com a regra de segurança dele: o mouse, a
// imagem que vai para a área de transferência, e as linhas do texto iguais na caixa aberta e na página.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { build } from "vite";
import { abrirChrome, regraDeSeguranca } from "../../reconhecer/prova/servir.ts";
import type { Aparencia } from "../../tema/tema.ts";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };

let saida: string;
let servidor: Server;
let endereco: string;
let chrome: Browser;
let p: Page;
const erros: string[] = [];

beforeAll(async () => {
  saida = mkdtempSync(join(tmpdir(), "prova-area-"));
  await build({ root: RAIZ, configFile: join(RAIZ, "vite.config.ts"), logLevel: "error", build: { outDir: saida, emptyOutDir: true, chunkSizeWarningLimit: 4000 } });
  const csp = regraDeSeguranca();
  servidor = createServer((pedido, resposta) => {
    const caminho = normalize(decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname));
    const arquivo = join(caminho.startsWith("/testes/pdfs/") ? RAIZ : saida, caminho === "/" ? "index.html" : caminho);
    if (!existsSync(arquivo)) return resposta.writeHead(404).end();
    resposta.writeHead(200, { "content-type": TIPOS[extname(arquivo)] ?? "application/octet-stream", "content-security-policy": csp });
    resposta.end(readFileSync(arquivo));
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  endereco = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
  chrome = await abrirChrome();
}, 120_000);
afterAll(async () => {
  await chrome?.close();
  servidor?.closeAllConnections();
  await new Promise((r) => (servidor ? servidor.close(r) : r(null)));
  rmSync(saida, { recursive: true, force: true });
});
afterEach(async () => {
  await p.context().close();
  expect(erros.splice(0)).toEqual([]);
});

async function abrir(pdf: string, aparencia: Partial<Aparencia> = {}) {
  const contexto = await chrome.newContext({ viewport: { width: 1400, height: 900 }, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => erros.push(`${pdf}: ${e}`));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && erros.push(`${pdf}: ${m.text()}`));
  await p.addInitScript((a) => localStorage.setItem("leitor:aparencia", a), JSON.stringify(aparencia));
  await p.goto(`${endereco}/?pdf=${pdf}`);
  await botao("Abrir PDF…").click();
  await p.waitForSelector("[data-folha='1'] canvas");
  await p.waitForTimeout(400);
}

const botao = (nome: string) => p.getByRole("button", { name: nome, exact: true });
const area = () => p.locator("[data-area-nova]");
const escrito = () => p.locator("[data-escrita]");
async function irPara(pagina: number) {
  const campo = p.locator("input[aria-label*='ágina']").first();
  await campo.fill(String(pagina));
  await campo.press("Enter");
  await p.waitForTimeout(400);
  return (await p.locator(`[data-folha='${pagina}']`).boundingBox())!;
}
async function arrastar(de: [number, number], ate: [number, number]) {
  await p.mouse.move(...de);
  await p.mouse.down();
  await p.mouse.move((de[0] + ate[0]) / 2, (de[1] + ate[1]) / 2, { steps: 3 });
  await p.mouse.move(...ate, { steps: 3 });
  await p.mouse.up();
}
/** O tamanho da imagem copiada e quantos pixels ela tem de cada cor (arredondada de 32 em 32). */
const imagemCopiada = () =>
  p.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const imagem = await createImageBitmap(await item!.getType("image/png"));
    const tela = new OffscreenCanvas(imagem.width, imagem.height);
    const c = tela.getContext("2d")!;
    c.drawImage(imagem, 0, 0);
    const { data } = c.getImageData(0, 0, imagem.width, imagem.height);
    const perto = (r: number, g: number, b: number) => {
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (Math.hypot(data[i]! - r, data[i + 1]! - g, data[i + 2]! - b) < 24 && data[i + 3] === 255) n++;
      return n / (data.length / 4);
    };
    return { largura: imagem.width, altura: imagem.height, branco: perto(255, 255, 255), terra: perto(166, 124, 82) };
  });

it("arrastar marca a área, as alças acertam, uma cor a guarda e Ctrl+Z a tira num passo só", async () => {
  await abrir("horta.pdf");
  const f = await irPara(3);
  await botao("Selecionar área").click();
  /** Onde está e o tamanho, em pixels inteiros da folha. */
  const naFolha = async (peca: Locator) => {
    const c = (await peca.boundingBox())!;
    return [c.x - f.x, c.y - f.y, c.width, c.height].map(Math.round);
  };
  await arrastar([f.x + 400, f.y + 500], [f.x + 100, f.y + 300]);
  expect(await naFolha(area())).toEqual([100, 300, 300, 200]);
  await arrastar([f.x + 400, f.y + 500], [f.x + 450, f.y + 520]);
  await arrastar([f.x + 200, f.y + 400], [f.x + 190, f.y + 380]);
  expect(await naFolha(area())).toEqual([90, 280, 350, 220]);
  await botao("Rosa").click();
  expect(await area().count()).toBe(0);
  expect(await botao("Selecionar área").getAttribute("aria-pressed")).toBe("false");
  const pintada = botao("Área em rosa");
  expect(await naFolha(pintada)).toEqual([90, 280, 350, 220]);
  await p.keyboard.press("Control+z");
  expect(await pintada.count()).toBe(0);
});

it("a imagem copiada tem o dobro do tamanho no papel, e sai nas cores do papel com a página escura", async () => {
  await abrir("horta.pdf", { pagina: "escura" } as Partial<Aparencia>);
  const f = await irPara(3);
  await botao("Selecionar área").click();
  await arrastar([f.x + 100, f.y + 300], [f.x + 400, f.y + 500]);
  await botao("Copiar como imagem").click();
  await p.getByText("Imagem copiada").waitFor();
  const { largura, altura, branco, terra } = await imagemCopiada();
  const porPonto = f.width / 595;
  expect(largura / ((300 / porPonto) * (96 / 72) * 2)).toBeCloseTo(1, 1);
  expect(largura / altura).toBeCloseTo(1.5, 1);
  expect(branco).toBeGreaterThan(0.2);
  expect(terra).toBeGreaterThan(0.05);
});

it("o texto: as linhas da caixa aberta são as da página, a caixa se arrasta, e a vazia some", async () => {
  await abrir("horta.pdf");
  const f = await irPara(5);
  await botao("Escrever").click();
  await p.mouse.click(f.x + 200, f.y + 600);
  await p.keyboard.type("Trocar a manta do vaso grande no sábado de manhã, antes da rega — e olhar o guarda-chuva da avó.");
  const linhas = () =>
    p.evaluate(() => {
      const c = document.querySelector<HTMLTextAreaElement>("[data-escrita] textarea");
      if (!c) return [...document.querySelectorAll<HTMLElement>("[data-escrita] span")].map((s) => s.textContent!).length;
      const e = getComputedStyle(c);
      return Math.round((c.scrollHeight - parseFloat(e.paddingTop)) / parseFloat(e.lineHeight));
    });
  for (const puxa of [0, -120, -60]) {
    const c = (await escrito().boundingBox())!;
    if (puxa) await arrastar([c.x + c.width, c.y + c.height / 2], [c.x + c.width + puxa, c.y + c.height / 2]);
    const abertas = await linhas();
    await p.keyboard.press("Escape");
    expect(await linhas()).toBe(abertas);
    // Nenhuma linha passa da caixa.
    expect(await p.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-escrita] span")].every((s) => s.getBoundingClientRect().right <= s.parentElement!.getBoundingClientRect().right + 0.5))).toBe(true);
    await p.keyboard.press("Enter");
  }
  await p.keyboard.press("Escape");
  const antes = (await escrito().boundingBox())!;
  await arrastar([antes.x + 30, antes.y + 10], [antes.x + 90, antes.y - 40]);
  const depois = (await escrito().boundingBox())!;
  expect([depois.x - antes.x, depois.y - antes.y].map(Math.round)).toEqual([60, -50]);
  expect(await p.locator("[data-escrita] textarea").count()).toBe(0);
  await escrito().click();
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await p.mouse.click(f.x + 60, f.y + 700);
  expect(await escrito().count()).toBe(0);
});

it("só com o teclado, numa página girada: a caixa nasce no meio, em pé, e as setas a movem", async () => {
  await abrir("giradas.pdf");
  await irPara(2);
  await botao("Escrever").focus();
  await p.keyboard.press("Enter");
  await p.locator("[data-escrita] textarea").waitFor();
  await p.keyboard.type("Uma linha em pé");
  await p.keyboard.press("Escape");
  const antes = (await escrito().boundingBox())!;
  expect(antes.width).toBeGreaterThan(antes.height * 2);
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Control+ArrowDown");
  const depois = (await escrito().boundingBox())!;
  expect([depois.x - antes.x, depois.y - antes.y].map(Math.round)).toEqual([10, 1]);
  await botao("Selecionar área").focus();
  await p.keyboard.press("Enter");
  await area().waitFor();
  await p.keyboard.press("Shift+ArrowRight");
  await p.keyboard.press("Enter");
  expect(await p.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Amarelo");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  expect(await area().count()).toBe(0);
});
