// @vitest-environment node
// A ABA DA FRENTE NÃO SOME: com muitas abas, ao encolher a janela (restaurar, encaixar na metade da tela), a aba do PDF
// aberto ficava fora da parte visível da fila. Mas, se foi a pessoa que rolou as abas, a janela não as puxa de volta.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

async function comDezAbas() {
  const p = await telas.abrir("", { largura: 1400 });
  for (let i = 1; i <= 10; i++) {
    await p.evaluate((i) => history.replaceState(0, "", `?pdf=horta.pdf%3F${i}`), i);
    await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).first().click();
  }
  await assentar(p);
  return p;
}
/** Dois quadros: o do novo tamanho e o da rolagem que ele pede. */
const assentar = (p: Page) => p.evaluate(() => new Promise((pronto) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(pronto)))));
async function largura(p: Page, largura: number) {
  await p.setViewportSize({ width: largura, height: 800 });
  await assentar(p);
}
const fila = (p: Page) =>
  p.evaluate(() => {
    const aba = document.querySelector("[role=tab][aria-selected=true]")!.parentElement!;
    const rolo = aba.parentElement!;
    const [a, r] = [aba.getBoundingClientRect(), rolo.getBoundingClientRect()];
    return { aVista: a.left >= r.left - 1 && a.right <= r.right + 1, rolagem: Math.round(rolo.scrollLeft), sobra: rolo.scrollWidth - rolo.clientWidth };
  });
async function rolar(p: Page, quanto: number) {
  await p.getByRole("tab").nth(3).hover();
  await p.mouse.wheel(0, quanto);
  await assentar(p);
}

it("a aba aberta continua à vista quando a janela encolhe e cresce", { timeout: 60_000 }, async () => {
  const p = await comDezAbas();
  // A última, no fim da fila, e uma do meio.
  for (const numero of [10, 6]) {
    await largura(p, 1400);
    await p.getByRole("tab", { name: `horta.pdf?${numero}`, exact: true }).click();
    await assentar(p);
    for (const de of [960, 800, 1100, 1400, 800]) {
      await largura(p, de);
      expect(await fila(p), `aba ${numero} em ${de}`).toMatchObject({ aVista: true });
    }
    expect((await fila(p)).sobra).toBeGreaterThan(0);
  }
  await p.context().close();
});

it("quem rolou as abas para ver outras não é puxado de volta", { timeout: 60_000 }, async () => {
  const p = await comDezAbas();
  await largura(p, 1000);
  await rolar(p, -3000);
  expect(await fila(p)).toMatchObject({ aVista: false, rolagem: 0 });
  for (const de of [800, 960]) {
    await largura(p, de);
    expect(await fila(p), `em ${de}`).toMatchObject({ aVista: false, rolagem: 0 });
  }
  // De volta à aba aberta pela mesma roda, a janela volta a segui-la.
  await rolar(p, 3000);
  expect(await fila(p)).toMatchObject({ aVista: true });
  await largura(p, 800);
  expect(await fila(p)).toMatchObject({ aVista: true });
  await p.context().close();
});
