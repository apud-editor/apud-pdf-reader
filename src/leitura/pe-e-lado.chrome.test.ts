// @vitest-environment node
// O QUE SÓ SE VÊ COM MEDIDAS DE VERDADE: o que mora no pé da leitura não se cobre, e puxar o divisor de dois PDFs não
// tira a pessoa da página.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const doisQuadros = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function ler(pdf: string, largura: number) {
  const p = await telas.abrir(`pdf=${pdf}`, { largura, altura: 800 });
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  return p;
}

/** As peças do pé que estão na tela, da mais alta para a mais baixa, e as que se cobrem. */
const noPe = (p: Page) =>
  p.evaluate(() => {
    const pecas = Object.entries({ volta: "[data-volta]", recado: "[data-recados] > *", aviso: "[data-aviso]" }).flatMap(([nome, onde]) => {
      const e = document.querySelector(onde);
      return e ? [{ nome, r: e.getBoundingClientRect() }] : [];
    });
    const cobertas = pecas.flatMap((a, i) =>
      pecas.slice(i + 1).flatMap((b) => (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom ? [`${a.nome} e ${b.nome}`] : [])),
    );
    return { nomes: pecas.map((x) => x.nome), cobertas, altura: Object.fromEntries(pecas.map((x) => [x.nome, Math.round(innerHeight - x.r.bottom)])) };
  });

it.concurrent.each([1000, 1280, 1400, 1900])("a volta, o recado e o aviso não se cobrem, com os painéis ou sem eles, a %i px", { timeout: 60_000 }, async (largura) => {
  const p = await ler("ficha.pdf", largura);
  await botao(p, "Próximo campo").waitFor();
  await botao(p, "Páginas e sumário").click();
  await p.getByRole("option", { name: /Página 2/ }).or(botao(p, /Página 2/)).first().click();
  await p.locator("[data-volta]").waitFor();
  const cobertas: unknown[] = [];
  const olha = async (quando: string) => {
    await p.waitForTimeout(250);
    const agora = await noPe(p);
    expect(agora.nomes, quando).toEqual(quando.includes("aviso") ? ["volta", "recado", "aviso"] : ["volta", "recado"]);
    if (agora.cobertas.length) cobertas.push({ quando, ...agora });
  };
  await olha("com um painel");
  await botao(p, /^Anotações/).click();
  await olha("com os dois painéis");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: /Salvar uma cópia/ }).click();
  await botao(p, "Salvar cópia").click();
  await p.locator("[data-aviso]").waitFor();
  await olha("com os dois painéis e o aviso");
  await botao(p, "Páginas e sumário").click();
  await botao(p, /^Anotações/).click();
  await olha("sem painéis, com o aviso");
  expect(cobertas).toEqual([]);
  // Com lugar para os dois, a volta fica onde sempre esteve.
  if (largura === 1900) {
    await p.locator("[data-aviso]").getByRole("button", { name: "Fechar" }).click();
    await p.waitForTimeout(250);
    const { volta, recado } = (await noPe(p)).altura;
    expect(volta).toBe(recado);
  }
  await p.context().close();
});

it("dois PDFs lado a lado: puxar o divisor não muda a página, mesmo com o mais curto parado no fim", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", 1280);
  await p.evaluate(() => history.replaceState(0, "", "?pdf=colunas.pdf"));
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Abrir outro PDF ao lado…" }).click();
  const lados = p.locator("[data-lado]");
  await lados.nth(1).locator("[data-folha]").first().waitFor();
  const folhas = lados.first().locator("[role=region]");
  const [caixa] = [(await folhas.boundingBox())!];
  await p.mouse.move(caixa.x + caixa.width / 2, caixa.y + 200);
  const pagina = () => lados.first().getByText(/^\d+ de 6$/).innerText();
  for (let i = 0; i < 40 && !(await pagina()).startsWith("4"); i++) {
    await p.mouse.wheel(0, 200);
    await doisQuadros(p);
  }
  expect(await pagina()).toMatch(/^4/);
  const divisor = p.getByRole("separator").first();
  const d = (await divisor.boundingBox())!;
  await p.mouse.move(d.x + d.width / 2, d.y + 300);
  await p.mouse.down();
  const vistas = new Set<string>();
  for (const passo of [...Array(12).keys(), ...[...Array(12).keys()].reverse()]) {
    await p.mouse.move(d.x + d.width / 2 - passo * 20, d.y + 300);
    await doisQuadros(p);
    vistas.add((await pagina()).split(" ")[0]!);
  }
  await p.mouse.up();
  expect([...vistas]).toEqual(["4"]);
  await p.context().close();
});

/** Onde as folhas estão de lado: quanto rolaram, e quanto sobra do papel para rolar. */
const deLado = (p: Page) =>
  p.evaluate(() => {
    const el = document.querySelector("[role=region][aria-label^='Páginas de']")!;
    return { rolou: el.scrollLeft, sobra: el.scrollWidth - el.clientWidth };
  });

it.concurrent.each([1000, 1389, 1700])("abrir e fechar um painel não tira a página do centro, a %i px", { timeout: 60_000 }, async (largura) => {
  const p = await ler("ficha.pdf", largura);
  const fora: unknown[] = [];
  const passos = [
    ["abrir Páginas", () => botao(p, "Páginas e sumário").click()],
    ["ir à página 2", () => p.getByRole("option", { name: /Página 2/ }).or(botao(p, /Página 2/)).first().click()],
    ["abrir Anotações", () => botao(p, /^Anotações/).click()],
    ["fechar Páginas", () => botao(p, "Páginas e sumário").click()],
    ["abrir Páginas de novo", () => botao(p, "Páginas e sumário").click()],
    ["fechar Páginas outra vez", () => botao(p, "Páginas e sumário").click()],
    ["fechar Anotações", () => botao(p, /^Anotações/).click()],
    ["abrir só Anotações", () => botao(p, /^Anotações/).click()],
  ] as const;
  let houveSobra = false;
  for (const [passo, faz] of passos) {
    await faz();
    await p.waitForTimeout(350);
    const { rolou, sobra } = await deLado(p);
    houveSobra ||= sobra > 40;
    if (Math.abs(rolou - sobra / 2) > 2) fora.push({ passo, rolou, certo: sobra / 2 });
  }
  expect(fora).toEqual([]);
  // Sem papel sobrando para os lados, o teste não provaria nada.
  expect(houveSobra).toBe(true);
  await p.context().close();
});

it("quem rolou para o lado num zoom grande continua no mesmo ponto do papel quando um painel abre ou fecha", { timeout: 60_000 }, async () => {
  const p = await ler("ficha.pdf", 1389);
  for (let i = 0; i < 5; i++) await p.keyboard.press("Control+Equal");
  await p.waitForTimeout(350);
  /** Que ponto da primeira folha está no meio da janela, de 0 (a beirada esquerda) a 1. */
  const noMeio = () =>
    p.evaluate(() => {
      const janela = document.querySelector("[role=region][aria-label^='Páginas de']")!.getBoundingClientRect();
      const folha = document.querySelector("[data-folha='1']")!.getBoundingClientRect();
      return (janela.left + janela.width / 2 - folha.left) / folha.width;
    });
  const antes = await deLado(p);
  expect(antes.sobra).toBeGreaterThan(300);
  await p.locator("[role=region][aria-label^='Páginas de']").hover();
  await p.mouse.wheel(100, 0);
  await p.waitForTimeout(350);
  const escolhido = await noMeio();
  expect((await deLado(p)).rolou).toBeGreaterThan(antes.rolou + 60);
  for (const nome of ["Páginas e sumário", /^Anotações/, "Páginas e sumário", /^Anotações/]) {
    await botao(p, nome).click();
    await p.waitForTimeout(350);
    expect(Math.abs((await noMeio()) - escolhido), String(nome)).toBeLessThan(0.005);
  }
  await p.context().close();
});

it("no fim do PDF, a janela cresce para baixo e volta: a pessoa continua no fim", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", 1280);
  const mesa = p.locator("[role=region][aria-label^='Páginas de']");
  const deCima = () => mesa.evaluate((el) => ({ rolou: el.scrollTop, fim: el.scrollHeight - el.clientHeight }));
  await mesa.focus();
  await p.keyboard.press("End");
  await p.waitForTimeout(350);
  const antes = await deCima();
  expect(antes.rolou).toBe(antes.fim);
  await p.setViewportSize({ width: 1280, height: 1050 });
  await p.waitForTimeout(350);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.waitForTimeout(350);
  // Com 2 px de folga: a conta passa por frações de ponto, e o Chrome arredonda. Sem o conserto, faltam 250.
  const depois = await deCima();
  expect(depois.fim).toBe(antes.fim);
  expect(Math.abs(depois.rolou - antes.rolou)).toBeLessThanOrEqual(2);
  await p.context().close();
});
