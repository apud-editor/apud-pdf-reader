// @vitest-environment node
// O FIO DE MEL ANDA COM A ROLAGEM: aos poucos, junto com a página, e não aos pulos, de uma página para outra.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

async function lendo(pdf: string) {
  const p = await telas.abrir(`pdf=${pdf}`);
  await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).first().click();
  await p.locator("[data-folha] canvas").first().waitFor();
  await p.waitForTimeout(400);
  return p;
}

/** Rola até uma parte do que há para rolar. Devolve onde ficaram a página, a ponta do fio e a bolinha, de 0 a 1. */
const rolar = (p: Page, parte: number) =>
  p.evaluate(async (parte) => {
    const quadros = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = [...document.querySelectorAll<HTMLElement>("[role=tabpanel]:not([inert]) [data-foco]")].find((e) => e.clientHeight && e.scrollHeight > e.clientHeight)!;
    el.scrollTop = parte * (el.scrollHeight - el.clientHeight);
    await quadros();
    const fio = document.querySelector<HTMLElement>("[role=tabpanel]:not([inert]) [data-fio]")!;
    const [f, i, b] = [fio, fio.querySelector("i")!, fio.querySelector("b")!].map((e) => e.getBoundingClientRect());
    return { rolou: el.scrollTop / (el.scrollHeight - el.clientHeight), ponta: (i!.right - f!.left) / f!.width, bolinha: (b!.left + b!.width / 2 - f!.left - 5) / (f!.width - 10) };
  }, parte);

async function acompanha(p: Page) {
  for (let parte = 0; parte <= 1.001; parte += 0.04) {
    const { rolou, ponta, bolinha } = await rolar(p, parte);
    expect(ponta, `em ${parte}`).toBeCloseTo(rolou, 2);
    expect(bolinha, `em ${parte}`).toBeCloseTo(rolou, 2);
  }
}

it.each(["reduce", "no-preference"] as const)("o fio e a bolinha acompanham a rolagem (movimento: %s)", { timeout: 60_000 }, async (reducedMotion) => {
  const p = await lendo("fracoes.pdf");
  await p.emulateMedia({ reducedMotion });
  await acompanha(p);
  // Outra largura e outro zoom: continua certo.
  await p.setViewportSize({ width: 1000, height: 700 });
  await p.getByRole("button", { name: /^Aumentar/ }).first().click();
  await p.waitForTimeout(300);
  await acompanha(p);
  await p.context().close();
});

it("também no Só o texto, e na volta à página", { timeout: 60_000 }, async () => {
  const p = await lendo("fracoes.pdf");
  await p.getByRole("button", { name: /^Aparência/ }).first().click();
  await p.getByRole("radio", { name: "Só o texto" }).click();
  await p.locator("[data-pagina-do-texto][data-pronta]").first().waitFor();
  await p.keyboard.press("Escape");
  await acompanha(p);
  await p.getByRole("button", { name: "Voltar à página" }).first().click();
  await p.locator("[data-folha] canvas").first().waitFor();
  await acompanha(p);
  await p.context().close();
});

it("com duas abas, cada fio segue a sua", { timeout: 60_000 }, async () => {
  const p = await lendo("fracoes.pdf");
  await rolar(p, 0.5);
  await p.evaluate(() => history.replaceState(0, "", "?pdf=horta.pdf"));
  await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).first().click();
  await p.getByRole("tab", { name: "horta", exact: true }).waitFor();
  await p.waitForTimeout(600);
  await acompanha(p);
  await p.getByRole("tab", { name: "fracoes", exact: true }).click();
  await p.waitForTimeout(300);
  const ponta = await p.evaluate(() => {
    const fio = document.querySelector<HTMLElement>("[role=tabpanel]:not([inert]) [data-fio]")!;
    return (fio.querySelector("i")!.getBoundingClientRect().right - fio.getBoundingClientRect().left) / fio.clientWidth;
  });
  expect(ponta).toBeCloseTo(0.5, 2);
  await p.context().close();
});
