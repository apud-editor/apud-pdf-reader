// @vitest-environment node
// OS JEITOS DE VER num Chrome de verdade, montados como no programa e com a regra de segurança dele: trocar de jeito não
// tira a pessoa da linha, as camadas ficam em cima da letra certa, e o texto se lê nas três cores.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "vite";
import { abrirChrome, regraDeSeguranca } from "../reconhecer/prova/servir.ts";
import type { Aparencia } from "../tema/tema.ts";
import type { ComandosDaLeitura } from "./comandos.ts";

declare const window: { prova?: { comandos: ComandosDaLeitura } } & typeof globalThis;

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };

let saida: string;
let servidor: Server;
let endereco: string;
let chrome: Browser;
const erros: string[] = [];

beforeAll(async () => {
  saida = mkdtempSync(join(tmpdir(), "prova-jeitos-"));
  await build({
    root: RAIZ,
    configFile: join(RAIZ, "vite.config.ts"),
    logLevel: "error",
    build: { outDir: saida, emptyOutDir: true, chunkSizeWarningLimit: 4000, rollupOptions: { input: join(RAIZ, "src/leitura/prova.html") } },
  });
  const csp = regraDeSeguranca();
  servidor = createServer((pedido, resposta) => {
    const caminho = normalize(decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname));
    const arquivo = join(caminho.startsWith("/testes/pdfs/") ? RAIZ : saida, caminho);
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

async function abrir(pdf: string, aparencia: Partial<Aparencia> = {}): Promise<Page> {
  const pagina = await (await chrome.newContext({ viewport: { width: 1400, height: 900 }, reducedMotion: "reduce" })).newPage();
  pagina.on("pageerror", (e) => erros.push(`${pdf}: ${e}`));
  pagina.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && erros.push(`${pdf}: ${m.text()}`));
  await pagina.addInitScript((a) => localStorage.setItem("leitor:aparencia", a), JSON.stringify(aparencia));
  await pagina.goto(`${endereco}/src/leitura/prova.html?pdf=${pdf}`);
  await pagina.waitForFunction(() => window.prova && document.querySelector("[data-texto-da-pagina] span"));
  await parada(pagina);
  return pagina;
}

/** Espera a imagem e as camadas pararem de mudar. */
async function parada(pagina: Page) {
  let antes = "";
  for (let iguais = 0, i = 0; iguais < 3 && i < 60; i++) {
    const agora = await pagina.evaluate(() => [document.querySelector("[data-foco]")?.scrollTop, document.querySelectorAll("[data-foco] canvas, [data-foco] span").length].join());
    iguais = agora === antes ? iguais + 1 : 0;
    antes = agora;
    await pagina.waitForTimeout(60);
  }
}

/** As letras da linha que a pessoa lê, seja na página ou no texto, e a altura dela. */
const linhaLida = (pagina: Page) =>
  pagina.evaluate(() => {
    const janela = document.querySelector<HTMLElement>("[data-foco]")!;
    const alto = janela.getBoundingClientRect().top;
    const nos = document.createTreeWalker(janela, NodeFilter.SHOW_TEXT);
    const achadas: { y: number; x: number; texto: string; no: Text; i: number }[] = [];
    const r = document.createRange();
    while (nos.nextNode()) {
      const no = nos.currentNode as Text;
      if (!no.data.trim() || no.parentElement!.closest("[data-fora]")) continue;
      r.selectNodeContents(no);
      const caixa = r.getBoundingClientRect();
      if (caixa.bottom < alto + 40 || caixa.top > alto + 900) continue;
      for (let i = 0; i < no.length; i++) {
        r.setStart(no, i);
        r.setEnd(no, i + 1);
        const c = r.getBoundingClientRect();
        const y = (c.top + c.bottom) / 2 - alto;
        if (y < 45) continue;
        achadas.push({ y, x: c.left, texto: no.data.slice(i, i + 40), no, i });
        break;
      }
    }
    const [primeira] = achadas.sort((a, b) => (Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y));
    // Daqui em diante, só as letras: as linhas quebram em outro lugar, e um link é um pedaço à parte.
    let letras = "";
    if (primeira) {
      nos.currentNode = primeira.no;
      letras = primeira.no.data.slice(primeira.i);
      while (letras.length < 80 && nos.nextNode()) letras += (nos.currentNode as Text).data;
    }
    return { y: primeira?.y ?? -1, texto: primeira?.texto ?? "", letras: letras.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 16) };
  });

const comando = async (pagina: Page, qual: "verSoTexto" | "voltarAPagina") => {
  await pagina.evaluate((q) => window.prova!.comandos[q](), qual);
  if (qual === "verSoTexto") await pagina.waitForSelector("[data-pagina-do-texto][data-pronta]");
  await parada(pagina);
};
const rolar = async (pagina: Page, y: number) => {
  await pagina.evaluate((y) => void (document.querySelector("[data-foco]")!.scrollTop += y), y);
  await parada(pagina);
};

describe.concurrent("da página ao texto e de volta", () => {
  const casos: [string, Partial<Aparencia>][] = [
    ["horta.pdf", {}],
    ["horta.pdf", { margens: "cortadas", juntas: 2 }],
    ["giradas.pdf", {}],
    ["cores.pdf", { margens: "cortadas", pagina: "escura" }],
  ];
  it.each(casos)("%s %o: quem não rolou volta ao mesmo ponto, ao pixel", async (pdf, aparencia) => {
    const pagina = await abrir(pdf, aparencia);
    for (let i = 0; i < 4; i++) {
      await rolar(pagina, 800);
      const antes = await linhaLida(pagina);
      await comando(pagina, "verSoTexto");
      await comando(pagina, "voltarAPagina");
      // Numa máquina ocupada as letras da página chegam depois que o resto parou: espera-se por elas.
      await expect.poll(async () => (await linhaLida(pagina)).texto, { timeout: 10_000 }).toBe(antes.texto);
      const depois = await linhaLida(pagina);
      expect(Math.abs(depois.y - antes.y)).toBeLessThan(1.5);
    }
    await pagina.context().close();
  }, 60_000);

  it("quem leu um pedaço no texto volta à página na linha em que parou", async () => {
    const pagina = await abrir("horta.pdf");
    await rolar(pagina, 1150);
    await comando(pagina, "verSoTexto");
    for (const anda of [0, 230, 310]) {
      if (anda) await rolar(pagina, anda);
      const noTexto = await linhaLida(pagina);
      await comando(pagina, "voltarAPagina");
      const naPagina = await linhaLida(pagina);
      // A linha da página é a que tem o começo da linha do texto, ou uma vizinha dela.
      const folha = await pagina.evaluate(() => document.querySelector("[data-foco]")!.textContent!.replace(/[^\p{L}\p{N}]/gu, ""));
      const [a, b] = [noTexto, naPagina].map((l) => folha.indexOf(l.letras)) as [number, number];
      expect(Math.min(a, b)).toBeGreaterThanOrEqual(0);
      expect(Math.abs(a - b), `${noTexto.texto} / ${naPagina.texto}`).toBeLessThan(110);
      await comando(pagina, "verSoTexto");
    }
    await pagina.context().close();
  }, 60_000);

  it("quem saltou dentro do texto volta à página no lugar do salto, e o lugar que se guarda é o do papel", async () => {
    const pagina = await abrir("horta.pdf");
    await rolar(pagina, 1150);
    await comando(pagina, "verSoTexto");
    await pagina.evaluate(() => window.prova!.comandos.irPara({ pagina: 5, y: 500 }));
    await parada(pagina);
    const noTexto = await pagina.evaluate(() => window.prova!.comandos.vista().lugar);
    await comando(pagina, "voltarAPagina");
    const naPagina = await pagina.evaluate(() => window.prova!.comandos.vista().lugar);
    expect([noTexto.pagina, naPagina.pagina]).toEqual([5, 5]);
    expect(Math.abs(noTexto.y! - naPagina.y!)).toBeLessThan(3);
    await pagina.context().close();
  }, 60_000);
});

/** Os pontos de tinta da janela, e quantos deles estão debaixo da camada de texto. */
const tinta = async (pagina: Page) => {
  const foto = (await pagina.screenshot()).toString("base64");
  return pagina.evaluate(async (foto) => {
    const imagem = new Image();
    imagem.src = `data:image/png;base64,${foto}`;
    await imagem.decode();
    const tela = new OffscreenCanvas(imagem.width, imagem.height);
    const c = tela.getContext("2d")!;
    c.drawImage(imagem, 0, 0);
    const { data, width } = c.getImageData(0, 0, tela.width, tela.height);
    const janela = document.querySelector("[data-foco]")!.getBoundingClientRect();
    const textos = [...document.querySelectorAll("[data-texto-da-pagina] span")].map((s) => s.getBoundingClientRect()).filter((r) => r.bottom > janela.top && r.top < janela.bottom);
    let [total, dentro] = [0, 0];
    for (const f of document.querySelectorAll("[data-folha]")) {
      const r = f.getBoundingClientRect();
      for (let y = Math.ceil(Math.max(r.top, janela.top)) + 2; y < Math.min(r.bottom, janela.bottom) - 2; y++)
        for (let x = Math.ceil(r.left) + 2; x < r.right - 2; x++) {
          const i = (y * width + x) * 4;
          if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) > 90) continue;
          total++;
          if (textos.some((t) => x >= t.left - 1 && x <= t.right + 1 && y >= t.top - 1 && y <= t.bottom + 1)) dentro++;
        }
    }
    return { total, parte: dentro / total };
  }, foto);
};

it.concurrent.each([
  ["horta.pdf", { margens: "cortadas" }],
  ["horta.pdf", { juntas: 2 }],
  ["horta.pdf", { margens: "cortadas", juntas: 2 }],
  ["giradas.pdf", { margens: "cortadas" }],
  ["giradas.pdf", { juntas: 2 }],
] as [string, Partial<Aparencia>][])("%s %o: a camada de texto fica em cima das letras", async (pdf, aparencia) => {
  const pagina = await abrir(pdf, aparencia);
  await pagina.evaluate(() => window.prova!.comandos.irPara({ pagina: 5 }));
  await parada(pagina);
  await pagina.waitForTimeout(300);
  const { total, parte } = await tinta(pagina);
  expect(total).toBeGreaterThan(1000);
  expect(parte).toBeGreaterThan(0.97);
  await pagina.context().close();
}, 60_000);

/** O contraste entre o fundo (a cor mais comum) e a tinta mais forte de um pedaço da tela. */
const contraste = async (pagina: Page, clip: { x: number; y: number; width: number; height: number }) => {
  const foto = (await pagina.screenshot({ clip })).toString("base64");
  return pagina.evaluate(async (foto) => {
    const imagem = new Image();
    imagem.src = `data:image/png;base64,${foto}`;
    await imagem.decode();
    const c = new OffscreenCanvas(imagem.width, imagem.height).getContext("2d")!;
    c.drawImage(imagem, 0, 0);
    const { data } = c.getImageData(0, 0, imagem.width, imagem.height);
    const luz = (i: number) => {
      const [r, g, b] = [0, 1, 2].map((k) => data[i + k]! / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contas = new Map<string, number>();
    let [fundo, mais] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const cor = `${data[i]},${data[i + 1]},${data[i + 2]}`;
      const n = (contas.get(cor) ?? 0) + 1;
      contas.set(cor, n);
      if (n > mais) [mais, fundo] = [n, luz(i)];
    }
    let maior = 1;
    for (let i = 0; i < data.length; i += 4) maior = Math.max(maior, (Math.max(fundo, luz(i)) + 0.05) / (Math.min(fundo, luz(i)) + 0.05));
    return maior;
  }, foto);
};

it.concurrent.each(["branca", "papel", "escura"] as const)("na página %s, o texto do PDF, o escaneado e o Só o texto se leem (4,5 ou mais)", async (cor) => {
  const pagina = await abrir("horta.pdf", { pagina: cor });
  await pagina.evaluate(() => window.prova!.comandos.irPara({ pagina: 2 }));
  await parada(pagina);
  await pagina.waitForTimeout(300);
  const meio = { x: 400, y: 200, width: 600, height: 500 };
  expect(await contraste(pagina, meio)).toBeGreaterThanOrEqual(4.5);
  await comando(pagina, "verSoTexto");
  expect(await contraste(pagina, meio)).toBeGreaterThanOrEqual(4.5);
  await pagina.goto(`${endereco}/src/leitura/prova.html?pdf=escaneado.pdf`);
  await pagina.waitForFunction(() => window.prova && document.querySelector("[data-foco] canvas"));
  await pagina.waitForTimeout(600);
  expect(await contraste(pagina, meio)).toBeGreaterThanOrEqual(4.5);
  await pagina.context().close();
}, 60_000);

it("na página escura, a figura feita de foto, setas e nomes não se rasga: tudo dela fica nas cores que tem", async () => {
  const pagina = await abrir("formulas.pdf", { pagina: "escura" });
  await pagina.evaluate(() => window.prova!.comandos.irPara({ pagina: 2 }));
  await pagina.waitForFunction(() => {
    const [folha, figura] = [document.querySelector('[data-folha="2"]'), document.querySelector('[data-folha="2"] [data-fotos="no-meio"] > canvas')];
    return folha && figura && figura.getBoundingClientRect().width > folha.getBoundingClientRect().width * 0.5;
  });
  const medidas = await pagina.evaluate(() => {
    const folha = document.querySelector('[data-folha="2"]')!.getBoundingClientRect();
    const figura = document.querySelector('[data-folha="2"] [data-fotos="no-meio"] > canvas')!.getBoundingClientRect();
    const nome = (t: string) => [...document.querySelectorAll('[data-folha="2"] [data-texto-da-pagina] span')].find((s) => s.textContent?.startsWith(t))!.getBoundingClientRect();
    const dentro = (r: DOMRect) => r.left >= figura.left && r.right <= figura.right && r.top >= figura.top - 1 && r.bottom <= figura.bottom + 1;
    const fora = (r: DOMRect) => r.bottom <= figura.top + 1 || r.top >= figura.bottom - 1;
    return { nomes: ["alface e couve", "tomate", "antes da chuva"].map((t) => dentro(nome(t))), textos: ["tarde, quando", "Figura 1"].map((t) => fora(nome(t))), parte: figura.width / folha.width };
  });
  expect(medidas).toMatchObject({ nomes: [true, true, true], textos: [true, true] });
  await pagina.context().close();
}, 60_000);

it("nada disso deixou erro no console", () => expect(erros).toEqual([]));
