// @vitest-environment node
// AS MEDIDAS DO INÍCIO COM POUCOS PDFs num Chrome de verdade: o cartaz não muda de altura, os três andares cabem na janela
// sem rolar, e o jardim nunca passa por baixo do texto. Os PDFs são os de `prova/de-mentira.ts`.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import { abrirChrome } from "../reconhecer/prova/servir.ts";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
let guardado: string;
let servidor: ViteDevServer;
let chrome: Browser;

beforeAll(async () => {
  guardado = mkdtempSync(join(tmpdir(), "prova-inicio-"));
  servidor = await createServer({
    root: RAIZ,
    configFile: join(RAIZ, "vite.config.ts"),
    cacheDir: guardado,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 14_310, strictPort: false },
  });
  await servidor.listen();
  chrome = await abrirChrome();
  // Na primeira visita o Vite prepara o programa inteiro, e com o computador cheio isso passa de 30 s. Fica aqui, e não na
  // conta do primeiro teste.
  const primeira = await chrome.newPage();
  await primeira.goto(`${servidor.resolvedUrls!.local[0]}?abertos=1`, { timeout: 150_000 });
  await primeira.getByRole("button", { name: /^(Começar|Continuar) a ler/ }).waitFor({ timeout: 150_000 });
  await primeira.close();
}, 180_000);
afterAll(async () => {
  await chrome?.close();
  await servidor?.close();
  rmSync(guardado, { recursive: true, force: true });
});

async function medir(pedido: string, width: number, height: number, lateral: "aberta" | "fina" = "aberta") {
  const contexto = await chrome.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const pagina = await contexto.newPage();
  const erros: string[] = [];
  pagina.on("pageerror", (e) => erros.push(String(e)));
  await pagina.goto(`${servidor.resolvedUrls!.local[0]}?${pedido}`);
  await pagina.getByRole("button", { name: /^(Começar|Continuar) a ler/ }).waitFor();
  if (lateral === "fina") await pagina.getByRole("button", { name: "Recolher a barra lateral" }).click();
  await pagina.evaluate(() => document.fonts.ready);
  const medidas = await pagina.evaluate(() => {
    const main = document.querySelector("main")!;
    const caixa = (x?: Element | null) => x?.getBoundingClientRect();
    const botao = (nome: string) => main.querySelector(`button[aria-label^="${nome}"]`);
    const titulo = [...main.querySelectorAll("h2")].find((h) => /Arraste/.test(h.textContent!));
    const pecas = [...(titulo?.closest("section")!.querySelectorAll("svg[viewBox='0 0 1290 560'] > g") ?? [])].map((g) => caixa(g)!).filter((c) => c.width);
    const cartoes = [...main.querySelectorAll("section button")].filter((b) => b.querySelector("svg[viewBox='0 0 72 72']")).map((b) => caixa(b)!);
    return {
      cartaz: caixa(botao("Começar a ler") ?? botao("Continuar a ler"))!.height,
      faixa: caixa(botao("Escolher um PDF"))?.height,
      rola: main.scrollHeight - main.clientHeight,
      // Quanto sobra entre o texto e a abelha ou a flor que está mais à esquerda. O voo pode ser cortado.
      folga: titulo && pecas.length ? Math.min(...pecas.map((c) => c.left)) - caixa(titulo)!.right : undefined,
      fileiras: new Set(cartoes.map((c) => c.top)).size,
      cartao: cartoes[0]?.height,
      nomes: [...main.querySelectorAll("li button > span:nth-child(2)")].map((n) => n.getBoundingClientRect().height),
    };
  });
  await contexto.close();
  expect(erros).toEqual([]);
  return medidas;
}

it("com um PDF, os três andares cabem em 1278 × 754 sem rolar, com a barra lateral aberta ou não", async () => {
  for (const lateral of ["aberta", "fina"] as const)
    expect(await medir("abertos=1", 1278, 754, lateral), lateral).toMatchObject({ cartaz: 300, faixa: 120, rola: 0, fileiras: 1, cartao: 106 });
});

it("o cartaz tem sempre a mesma altura", async () => {
  const casos = ["abertos=1&parou=2", "abertos=1&paginas=1", "abertos=3", "abertos=6", "estante=cheia"];
  const alturas = await Promise.all(casos.map((c) => medir(c, 1278, 754)));
  expect(alturas.map((m) => m.cartaz)).toEqual(casos.map(() => 300));
  expect(alturas.map((m) => m.faixa)).toEqual([120, 120, 120, undefined, undefined]);
});

it("em janela estreita, três cartões por fileira, e o jardim não chega ao texto", async () => {
  const medidas = await Promise.all([800, 900, 960, 1000, 1100, 1278].map((l) => medir("abertos=1", l, 600)));
  expect(medidas.map((m) => m.fileiras)).toEqual([2, 2, 2, 2, 2, 1]);
  for (const m of medidas) {
    expect(m.folga ?? 0).toBeGreaterThanOrEqual(0);
    expect(m.rola).toBeGreaterThan(0);
  }
});

it("nos Recentes, o nome em duas linhas não se espreme quando tem o fio embaixo", async () => {
  const { nomes } = await medir("abertos=2", 1278, 754);
  // "Manual da máquina de lavar": duas linhas de 14 px, a 1,35.
  expect(nomes[0]).toBeGreaterThan(37);
});
