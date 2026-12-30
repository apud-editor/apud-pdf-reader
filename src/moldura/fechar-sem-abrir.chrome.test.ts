// @vitest-environment node
// FECHAR UMA ABA SEM IR ATÉ ELA: nas abas de trás, o ✕ aparece com o mouse em cima. A da frente continua na frente.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

async function comAbas(quantas: number, largura = 1400) {
  const p = await telas.abrir("", { largura });
  for (let i = 1; i <= quantas; i++) {
    await p.evaluate((i) => history.replaceState(0, "", `?pdf=horta.pdf%3F${i}`), i);
    await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).first().click();
  }
  return p;
}
const aba = (p: Page, n: number) => p.getByRole("tab", { name: `horta.pdf?${n}`, exact: true });
const x = (p: Page, n: number) => p.getByRole("button", { name: `Fechar horta.pdf?${n}`, exact: true });
const nomes = (p: Page) => p.getByRole("tab").allInnerTexts();
const daFrente = (p: Page) => p.locator("[role=tab][aria-selected=true]").innerText();
const larguras = (p: Page) => p.getByRole("tab").evaluateAll((t) => t.map((e) => e.getBoundingClientRect().width));

it("o ✕ aparece com o mouse em cima, fecha aquela aba, e a da frente, o foco e as medidas não mudam", { timeout: 60_000 }, async () => {
  const p = await comAbas(4);
  await p.locator("[data-foco]:visible").first().focus();
  const foco = () => p.evaluate(() => document.activeElement!.hasAttribute("data-foco"));
  expect(await foco()).toBe(true);
  await p.mouse.move(700, 500);
  expect(await x(p, 4).isVisible()).toBe(true);
  expect(await x(p, 2).isVisible()).toBe(false);
  const antes = await larguras(p);
  await aba(p, 2).hover();
  expect(await x(p, 2).isVisible()).toBe(true);
  expect(await x(p, 1).isVisible()).toBe(false);
  expect(await larguras(p)).toEqual(antes);
  await x(p, 2).click();
  expect(await nomes(p)).toEqual(["Início", "horta.pdf?1", "horta.pdf?3", "horta.pdf?4"]);
  expect(await daFrente(p)).toBe("horta.pdf?4");
  expect(await foco()).toBe(true);
  // O botão do meio em cima do ✕ também fecha.
  await aba(p, 1).hover();
  await x(p, 1).click({ button: "middle" });
  expect(await nomes(p)).toEqual(["Início", "horta.pdf?3", "horta.pdf?4"]);
  // Clicar no nome continua indo até ela.
  await aba(p, 3).click({ position: { x: 20, y: 12 } });
  expect(await daFrente(p)).toBe("horta.pdf?3");
  await p.context().close();
});

it("arrastando uma aba de trás, o ✕ some", { timeout: 60_000 }, async () => {
  const p = await comAbas(3);
  const c = (await aba(p, 1).boundingBox())!;
  await p.mouse.move(c.x + 20, c.y + 12);
  await p.mouse.down();
  await p.mouse.move(c.x + 60, c.y + 12, { steps: 4 });
  expect(await x(p, 1).isVisible()).toBe(false);
  await p.mouse.up();
  await p.context().close();
});

it("com o dedo, tocar no canto de uma aba de trás vai até ela, e não a fecha", { timeout: 60_000 }, async () => {
  const p = await comAbas(3);
  const c = (await aba(p, 1).boundingBox())!;
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const ponto = { x: c.x + c.width - 16, y: c.y + 16 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [ponto] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.waitForTimeout(400);
  expect(await nomes(p)).toHaveLength(4);
  expect(await daFrente(p)).toBe("horta.pdf?1");
  await p.context().close();
});

it("quem reescreve uma anotação, com o campo ainda vazio, não a perde ao fechar outra aba", { timeout: 60_000 }, async () => {
  const p = await comAbas(1);
  // A de trás precisa ter sido lida: é aí que ela passa a ser perguntada antes de fechar.
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  await p.evaluate(() => history.replaceState(0, "", "?pdf=horta.pdf%3F2"));
  await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).click();
  const frente = p.locator("[role=tabpanel]:not([inert])");
  await frente.getByRole("button", { name: /^Anotações/ }).first().click();
  await frente.getByRole("button", { name: "Anotar", exact: true }).click();
  await frente.getByRole("textbox", { name: "Nova anotação" }).fill("Levar a muda");
  await p.keyboard.press("Control+Enter");
  await frente.getByRole("button", { name: "Anotação: Levar a muda" }).click();
  const campo = frente.getByRole("textbox", { name: "Anotação", exact: true });
  await campo.fill("");
  await aba(p, 1).hover();
  await x(p, 1).click();
  expect(await nomes(p)).toEqual(["Início", "horta.pdf?2"]);
  await campo.pressSequentially("Levar duas");
  await p.keyboard.press("Enter");
  await frente.getByRole("button", { name: "Anotação: Levar duas" }).waitFor();
  await p.context().close();
});
