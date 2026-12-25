// @vitest-environment node
// A PINÇA num Chrome de verdade, com o programa inteiro. A do touchpad chega como roda com Ctrl: aumenta só o PDF, no
// ponto do mouse, e em nenhum outro lugar muda coisa alguma. A da tela de toque não amplia a janela.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();

async function ler(pdf = "horta.pdf") {
  const p = await telas.abrir(`pdf=${pdf}`);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  await p.waitForTimeout(300);
  // Guarda se o navegador foi calado: é o último a ouvir.
  await p.evaluate(() => {
    const ditos: boolean[] = [];
    Object.assign(window, { ditos });
    window.addEventListener("wheel", (e) => e.ctrlKey && ditos.push(e.defaultPrevented), { passive: true });
  });
  return p;
}

/** Alguns passos pequenos de roda com Ctrl, como os da pinça, sobre o meio do que foi dado. */
async function pinca(p: Page, seletor: string, passo: number) {
  const r = (await p.locator(seletor).first().boundingBox())!;
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.keyboard.down("Control");
  for (let i = 0; i < 8; i++) await p.mouse.wheel(0, passo);
  await p.keyboard.up("Control");
  await p.waitForTimeout(400);
}

const ditos = (p: Page) => p.evaluate(() => (window as unknown as { ditos: boolean[] }).ditos.splice(0));

/** O que se vê de tamanho: a janela e cada área de leitura. */
const tamanhos = (p: Page) =>
  p.evaluate(() => ({
    janela: [visualViewport!.scale, devicePixelRatio, innerWidth],
    zoom: [...document.querySelectorAll("button[aria-label*='Ajustar à largura']")].map((b) => b.textContent),
    folhas: [...document.querySelectorAll("[data-folha='1']")].map((f) => Math.round(f.getBoundingClientRect().width)),
  }));

const largura = async (p: Page, n = 0) => (await p.locator("[data-folha='1']").nth(n).boundingBox())!.width;

it("na leitura, aumenta e diminui a página no ponto do mouse", { timeout: 60_000 }, async () => {
  const p = await ler();
  const folha = () => p.locator("[data-folha='1']").first().boundingBox();
  const antes = (await folha())!;
  // Um ponto fora do meio, para se ver que é ele que fica parado.
  const ponto = { x: antes.x + antes.width * 0.3, y: antes.y + 200 };
  const emQue = async () => {
    const f = (await folha())!;
    return [(ponto.x - f.x) / f.width, (ponto.y - f.y) / f.height];
  };
  const [x, y] = await emQue();
  await p.mouse.move(ponto.x, ponto.y);
  await p.keyboard.down("Control");
  for (let i = 0; i < 8; i++) await p.mouse.wheel(0, -10);
  await p.waitForTimeout(400);
  const maior = (await folha())!.width;
  expect(maior).toBeGreaterThan(antes.width * 1.5);
  const [x2, y2] = await emQue();
  expect(Math.abs(x2! - x!)).toBeLessThan(0.02);
  expect(Math.abs(y2! - y!)).toBeLessThan(0.02);
  for (let i = 0; i < 8; i++) await p.mouse.wheel(0, 10);
  await p.keyboard.up("Control");
  await p.waitForTimeout(400);
  expect((await folha())!.width).toBeLessThan(maior / 1.5);
  const calado = await ditos(p);
  expect(calado.length).toBeGreaterThan(0);
  expect(calado).not.toContain(false);
  expect((await tamanhos(p)).janela).toEqual([1, 1, 1280]);
  await p.context().close();
});

it("no lado a lado, cada lado aumenta sozinho", { timeout: 60_000 }, async () => {
  const p = await ler("colunas.pdf");
  await p.evaluate(() => history.replaceState(0, "", "?pdf=horta.pdf"));
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[role=tabpanel]:not([inert]) [data-texto-da-pagina='1'] span");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: /ao lado/ }).click();
  await p.getByRole("dialog").getByRole("button", { name: /colunas/ }).click();
  await p.getByRole("heading", { name: "Dois PDFs lado a lado" }).waitFor();
  await p.waitForTimeout(800);
  const naTela = "[role=tabpanel]:not([inert]) [data-folha='1']";
  const medir = () => p.locator(naTela).evaluateAll((folhas) => folhas.map((f) => f.getBoundingClientRect().width));
  for (const lado of [0, 1]) {
    const antes = await medir();
    expect(antes).toHaveLength(2);
    await pinca(p, `${naTela} >> nth=${lado}`, -10);
    const depois = await medir();
    expect(depois[lado]).toBeGreaterThan(antes[lado]! * 1.3);
    expect(depois[1 - lado]).toBeCloseTo(antes[1 - lado]!, 0);
  }
  expect(await ditos(p)).not.toContain(false);
  await p.context().close();
});

it("no Só o texto, o que cresce é a letra", { timeout: 60_000 }, async () => {
  const p = await ler();
  await botao(p, "Aparência").click();
  await p.getByRole("radio", { name: "Só o texto" }).click();
  await p.keyboard.press("Escape");
  await p.waitForSelector("[data-pagina-do-texto][data-pronta]");
  const letra = () => botao(p, /^Letra \d+/).textContent();
  const antes = Number((await letra())!.replace(/\D/g, ""));
  await pinca(p, "[data-pagina-do-texto='1']", -10);
  const maior = Number((await letra())!.replace(/\D/g, ""));
  expect(maior).toBeGreaterThan(antes);
  await pinca(p, "[data-pagina-do-texto]", 10);
  expect(Number((await letra())!.replace(/\D/g, ""))).toBeLessThan(maior);
  expect(await ditos(p)).not.toContain(false);
  await p.context().close();
});

it("fora da leitura nada muda: painéis, barra, janela aberta, Início, Ferramentas e Configurações", { timeout: 90_000 }, async () => {
  const p = await ler();
  const nadaMuda = async (onde: string, seletor: string) => {
    const antes = await tamanhos(p);
    await pinca(p, seletor, -10);
    const calado = await ditos(p);
    expect([onde, calado.length > 0, calado.includes(false), await tamanhos(p)]).toEqual([onde, true, false, antes]);
  };
  await botao(p, "Páginas e sumário").click();
  await botao(p, /^Anotações/).click();
  await p.waitForTimeout(500);
  await nadaMuda("o painel das páginas", "[role=complementary][aria-label='Páginas e sumário']");
  await nadaMuda("o painel das anotações", "[role=complementary][aria-label='Anotações']");
  await nadaMuda("a barra", "button[aria-label*='Ajustar à largura']");
  await nadaMuda("as abas", "[role=tablist] ~ div");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: /Salvar uma cópia/ }).click();
  await p.getByRole("dialog").waitFor();
  await nadaMuda("uma janela aberta", "[role=dialog]");
  await p.keyboard.press("Escape");
  await p.getByRole("tab", { name: "Início" }).click();
  await nadaMuda("o Início", "main >> visible=true");
  await botao(p, "Ferramentas").click();
  await nadaMuda("as Ferramentas", "main >> visible=true");
  await botao(p, "Configurações").click();
  await botao(p, "Tornar o leitor padrão…").waitFor();
  await nadaMuda("as Configurações", "main >> visible=true");
  await p.context().close();
});

it("Ctrl +, Ctrl − e Ctrl 0 aumentam o PDF na leitura e não fazem nada fora dela", { timeout: 60_000 }, async () => {
  const p = await ler();
  await p.evaluate(() => {
    const teclas: boolean[] = [];
    Object.assign(window, { teclas });
    window.addEventListener("keydown", (e) => e.key !== "Control" && setTimeout(() => teclas.push(e.defaultPrevented)));
  });
  const calados = () => p.evaluate(() => (window as unknown as { teclas: boolean[] }).teclas.splice(0));
  const antes = await largura(p);
  await p.keyboard.press("Control+Equal");
  await p.waitForTimeout(300);
  expect(await largura(p)).toBeGreaterThan(antes);
  await p.keyboard.press("Control+Minus");
  await p.waitForTimeout(300);
  expect(await largura(p)).toBeCloseTo(antes, 0);
  await p.keyboard.press("Control+0");
  await p.waitForTimeout(300);
  expect(await largura(p)).not.toBeCloseTo(antes, 0);
  expect(await calados()).toEqual([true, true, true]);
  await p.getByRole("tab", { name: "Início" }).click();
  for (const tecla of ["Control+Equal", "Control+Minus", "Control+NumpadAdd", "Control+NumpadSubtract", "Control+0"]) await p.keyboard.press(tecla);
  await p.waitForTimeout(300);
  expect(await calados()).toEqual([true, true, true, true, true]);
  await p.context().close();
});

it("na tela de toque, a pinça não amplia a janela, e o dedo continua rolando", { timeout: 60_000 }, async () => {
  const p = await ler();
  const toque = await p.context().newCDPSession(p);
  await toque.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const gesto = { x: 640, y: 400, gestureSourceType: "touch" as const };
  const dedos = (type: "touchStart" | "touchMove" | "touchEnd", ...xs: number[]) => toque.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x, id) => ({ x, y: 400, id })) });
  /** Dois dedos que se afastam. */
  const juntaEAfasta = async () => {
    await dedos("touchStart", 600, 680);
    for (let d = 20; d <= 300; d += 20) await dedos("touchMove", 600 - d, 680 + d);
    await dedos("touchEnd");
    await p.waitForTimeout(500);
    return p.evaluate(() => visualViewport!.scale);
  };
  expect(await juntaEAfasta()).toBe(1);
  const onde = () => p.evaluate(() => document.querySelector("[role=tabpanel]:not([inert]) [data-foco]")!.scrollTop);
  const antes = await onde();
  // Um dedo que sobe. (O gesto pronto do Chrome para rolar não anda dentro de uma área, nem sem o guarda.)
  await toque.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: gesto.x, y: 600 }] });
  for (let y = 580; y >= 250; y -= 20) await toque.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: gesto.x, y }] });
  await toque.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.waitForTimeout(500);
  expect(await onde()).toBeGreaterThan(antes);
  // Sem o guarda o mesmo gesto amplia: é o que mostra que o de cima prova alguma coisa.
  await p.evaluate(() => void (document.documentElement.style.touchAction = ""));
  await p.waitForTimeout(300);
  expect(await juntaEAfasta()).toBeGreaterThan(1);
  await p.context().close();
});
