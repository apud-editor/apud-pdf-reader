// @vitest-environment node
// PREENCHER A FICHA DE PROVA num Chrome de verdade, no programa montado e com a regra de segurança dele: cada campo uma
// vez só na tela, o teclado por todas as páginas, a ordem do desfazer, e o que cobre o quê.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { build } from "vite";
import { abrirChrome, regraDeSeguranca } from "../reconhecer/prova/servir.ts";
import type { Aparencia } from "../tema/tema.ts";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };

let saida: string;
let servidor: Server;
let endereco: string;
let chrome: Browser;
let p: Page;
const erros: string[] = [];

beforeAll(async () => {
  saida = mkdtempSync(join(tmpdir(), "prova-formulario-"));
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

const pdf = "ficha.pdf";
async function abrir(aparencia: Partial<Aparencia> = {}, temaDeContraste = false) {
  const contexto = await chrome.newContext({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce", ...(temaDeContraste ? { forcedColors: "active", colorScheme: "dark" } : {}) });
  p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => erros.push(`${pdf}: ${e}`));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && erros.push(`${pdf}: ${m.text()}`));
  await p.addInitScript((a) => localStorage.setItem("leitor:aparencia", a), JSON.stringify(aparencia));
  await p.goto(`${endereco}/?pdf=${pdf}`);
  await botao("Abrir PDF…").click();
  await p.waitForSelector("[data-folha='1'] [data-campo]");
  await p.waitForTimeout(400);
}

const botao = (nome: string) => p.getByRole("button", { name: nome, exact: true });
const campo = (nome: string, vez = 0) => p.getByLabel(nome, { exact: true }).nth(vez);
const quadro = async (nome: string, vez = 0) => (await campo(nome, vez).boundingBox())!;
/** O nome de quem tem o foco e se ele está à vista, entre a barra e o fim da janela. */
const foco = () =>
  p.evaluate(() => {
    const e = document.activeElement!;
    const { top, bottom } = e.getBoundingClientRect();
    return `${e.getAttribute("aria-label")}${top > 100 && bottom < 700 ? "" : " (fora da vista)"}`;
  });
/** A cor da imagem da página, sem o que está por cima dela, no canto de cima de um lugar da ficha (em pontos). */
const naImagem = (folha: number, x: number, y: number) =>
  p.evaluate(
    ([folha, x, y]) => {
      const c = document.querySelector<HTMLCanvasElement>(`[data-folha='${folha}'] canvas`)!;
      const porPonto = c.width / 595.28;
      return [...c.getContext("2d")!.getImageData(Math.round(x! * porPonto), Math.round((841.89 - y!) * porPonto), 1, 1).data.slice(0, 3)].join();
    },
    [folha, x, y],
  );

it("o campo que se mostra sai da imagem da página, e o que não se mostra fica nela", async () => {
  await abrir();
  // O meio do "Nome completo" e o da assinatura: papel em branco.
  expect([await naImagem(1, 300, 676), await naImagem(1, 200, 140)]).toEqual(["255,255,255", "255,255,255"]);
  await campo("Forma de pagamento").focus();
  await p.waitForTimeout(400);
  expect(await naImagem(2, 100, 484)).toBe("255,255,255");
  // O número da ficha é só leitura, e "Enviar" não faz nada aqui: os dois continuam no desenho.
  expect(await naImagem(2, 500, 554)).not.toBe("255,255,255");
  expect(await p.getByText("Número da ficha: 0147/2026").count()).toBe(1);
  expect(await p.locator("[data-folha='2'] button").count()).toBe(1);
});

it("só com o teclado: o Tab passa por todos os campos, na ordem do PDF, e cada um chega à vista", async () => {
  await abrir();
  await campo("Nome completo").focus();
  const vistos = [await foco()];
  for (let i = 0; i < 18; i++) {
    await p.keyboard.press("Tab");
    await p.waitForTimeout(150);
    vistos.push(await foco());
  }
  expect(vistos).toEqual([
    ...["Nome completo", "Data de nascimento", "Telefone", "Endereço", "Bairro", "Cidade", "Manhã", "Serrote", "Furadeira", "Lixadeira", "O que você quer construir?"],
    ...["Nome completo", "Documento", "Mensalidade", "Forma de pagamento", "Como soube da oficina", "Dias em que pode vir", "Senha do armário", "Li e aceito as regras"],
  ]);
  await p.keyboard.press("Shift+Tab");
  expect(await foco()).toBe("Senha do armário");
  await p.keyboard.press("Escape");
  expect(await foco()).toMatch(/^Páginas de/);
}, 20_000);

it("“Próximo campo” busca a página que nem estava na tela, e o mesmo nome aparece nas duas", async () => {
  await abrir();
  await campo("Nome completo").fill("Rosa Dias");
  await campo("O que você quer construir?").focus();
  await botao("Próximo campo").click();
  await p.waitForTimeout(400);
  expect(await foco()).toBe("Documento");
  expect(await campo("Nome completo", 1).inputValue()).toBe("Rosa Dias");
  expect(await p.getByText("Faltam 12 campos").count()).toBe(1);
});

it("dentro do campo o desfazer é o do texto; fora dele, desfaz o grifo e os campos na ordem em que foram feitos", async () => {
  await abrir();
  const estado = async () => [await campo("Bairro").inputValue(), await p.getByRole("button", { name: /^Trecho|^Grifo|^Sublinhado/ }).count(), await campo("Manhã").isChecked()];
  const titulo = (await p.locator("[data-folha='1'] span", { hasText: "Ficha de" }).first().boundingBox())!;
  await p.mouse.move(titulo.x + 2, titulo.y + titulo.height / 2);
  await p.mouse.down();
  await p.mouse.move(titulo.x + titulo.width - 4, titulo.y + titulo.height / 2, { steps: 5 });
  await p.mouse.up();
  await botao("Amarelo").click();
  await campo("Manhã").check();
  await campo("Bairro").click();
  await p.keyboard.type("Centro");
  expect(await estado()).toEqual(["Centro", 1, true]);
  await p.keyboard.press("Control+z");
  expect(await estado()).toEqual(["", 1, true]);
  await p.keyboard.press("Control+y");
  await p.keyboard.press("Escape");
  const passos = [];
  for (let i = 0; i < 3; i++) {
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(100);
    passos.push(await estado());
  }
  expect(passos).toEqual([["", 1, true], ["", 1, false], ["", 0, false]]);
});

it("o campo na beira da janela não sai de baixo do mouse enquanto o botão está apertado", async () => {
  await abrir();
  const { y } = await quadro("Furadeira");
  await p.locator("[aria-label^='Páginas de']").evaluate((el, quanto) => el.scrollBy(0, quanto), y - 670);
  await p.waitForTimeout(200);
  const f = await quadro("Furadeira");
  expect(Math.round(f.y)).toBe(670);
  await p.mouse.click(f.x + 8, f.y + 8, { delay: 80 });
  expect(await campo("Furadeira").isChecked()).toBe(true);
});

it("com “Grifar” ligado ainda se escreve no campo; com “Escrever” ligado, o texto novo fica por cima, e o clique é dele", async () => {
  await abrir();
  const { x, y, height } = await quadro("Nome completo");
  await botao("Grifar").click();
  await p.mouse.click(x + 20, y + height / 2);
  expect(await foco()).toBe("Nome completo");
  await botao("Grifar").click();
  await botao("Escrever").click();
  await p.mouse.click(x + 200, y + height / 2);
  await p.locator("[data-escrita] textarea").waitFor();
  await p.keyboard.type("por cima");
  await p.keyboard.press("Escape");
  await p.mouse.click(x + 210, y + height / 2);
  expect(await foco()).toMatch(/^Texto na página/);
  await p.keyboard.press("Escape");
  await p.mouse.click(x + 20, y + height / 2);
  expect(await foco()).toBe("Nome completo");
  expect(await campo("Nome completo").inputValue()).toBe("");
});

it.each(["branca", "papel", "escura"] as const)("na página %s o campo se distingue da folha e o que se escreve se lê; nenhum tem menos de 24 px de clique", async (pagina) => {
  await abrir({ pagina } as Partial<Aparencia>);
  await campo("Telefone").fill("0000");
  await p.keyboard.press("Escape");
  const cores = await p.evaluate(() => {
    const e = getComputedStyle(document.querySelector("[aria-label='Telefone']")!);
    const tela = new OffscreenCanvas(1, 1).getContext("2d")!;
    const luz = (cor: string) => {
      tela.fillStyle = cor;
      tela.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...tela.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contraste = (a: string, b: string) => {
      const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
    const folha = getComputedStyle(document.documentElement).getPropertyValue("--pg");
    return { texto: contraste(e.color, e.backgroundColor), iguais: e.backgroundColor === folha };
  });
  expect(cores.texto).toBeGreaterThan(7);
  expect(cores.iguais).toBe(false);
  await campo("Serrote").scrollIntoViewIfNeeded();
  await p.waitForTimeout(100);
  const { x, y, width, height } = await quadro("Serrote");
  const [meio, folga] = [y + height / 2, (24 - Math.max(width, height)) / 2];
  expect(folga).toBeGreaterThan(0);
  await p.mouse.click(x - folga + 0.5, meio);
  expect(await campo("Serrote").isChecked()).toBe(false);
});

/** O contraste entre a letra e o fundo como saem na tela: numa lista em uso, a cor do estilo e a que o Chrome pinta podem ser outras. */
async function contrasteNaTela(onde: { x: number; y: number; width: number; height: number }) {
  const foto = (await p.screenshot({ clip: onde })).toString("base64");
  return p.evaluate(async (foto) => {
    const imagem = await createImageBitmap(new Blob([Uint8Array.from(atob(foto), (c) => c.charCodeAt(0))]));
    const tela = new OffscreenCanvas(imagem.width, imagem.height).getContext("2d")!;
    tela.drawImage(imagem, 0, 0);
    const { data } = tela.getImageData(0, 0, imagem.width, imagem.height);
    const luzes = Array.from({ length: data.length / 4 }, (_, i) => {
      const [r, g, b] = [...data.slice(i * 4, i * 4 + 3)].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    }).sort((a, b) => a - b);
    // O fundo é o que mais há; a letra é o que está mais longe dele.
    const fundo = luzes[Math.floor(luzes.length / 2)]!;
    const razao = (l: number) => (Math.max(l, fundo) + 0.05) / (Math.min(l, fundo) + 0.05);
    return Math.max(razao(luzes[0]!), razao(luzes[luzes.length - 1]!));
  }, foto);
}

it.each([["branca", ""], ["papel", ""], ["escura", ""], ["branca", ", num tema de contraste do Windows"]] as const)("na página %s a lista se lê, com o campo em uso e fora dele%s", async (pagina, contraste) => {
  await abrir({ pagina } as Partial<Aparencia>, !!contraste);
  const lista = campo("Dias em que pode vir");
  await p.locator("[aria-label^='Páginas de']").evaluate((el) => el.scrollBy(0, 1100));
  await lista.scrollIntoViewIfNeeded();
  const contrastes = async () => {
    const vistos: Record<string, number> = {};
    for (const nome of ["Terça", "Quinta"]) {
      const { x, y, width, height } = (await lista.locator("option", { hasText: nome }).boundingBox())!;
      vistos[nome] = await contrasteNaTela({ x: x + 2, y: y + 1, width: width - 4, height: height - 2 });
    }
    return vistos;
  };
  const fora = await contrastes();
  await lista.focus();
  await p.waitForTimeout(200);
  expect(await foco()).toBe("Dias em que pode vir");
  // "Terça" é a escolhida.
  expect(Object.entries({ fora, emUso: await contrastes() }).flatMap(([quando, vistos]) => Object.entries(vistos).filter(([, c]) => c < 4.5).map(([nome, c]) => `${nome}, ${quando}: ${c.toFixed(1)}`))).toEqual([]);
});
