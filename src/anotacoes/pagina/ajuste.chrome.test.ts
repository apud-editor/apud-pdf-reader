// @vitest-environment node
// PUXAR AS PONTAS DE UM TRECHO MARCADO, num Chrome de verdade e no programa inteiro: com o mouse, de uma página para a
// outra, na página girada, desistindo no meio, e só com o teclado.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { foco, servirTelas, type Telas } from "../../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(async () => {
  expect(telas.erros).toEqual([]);
  await telas.fechar();
});

async function ler(pdf: string, pagina: number) {
  const p = await telas.abrir(`pdf=${pdf}`, { altura: 900 });
  await p.getByRole("button", { name: "Abrir outro PDF" }).first().click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  const campo = p.locator("input[aria-label*='ágina']").first();
  await campo.fill(String(pagina));
  await campo.press("Enter");
  await p.waitForSelector(`[data-texto-da-pagina='${pagina}'] span`);
  await p.waitForTimeout(300);
  return p;
}
type Ponto = [x: number, y: number];
/** O meio da primeira letra de um pedaço do texto da página. Com `fim`, o da última. */
const onde = (p: Page, pagina: number, texto: string, fim = false) =>
  p.evaluate(
    ([pagina, texto, fim]) => {
      for (const s of document.querySelectorAll(`[data-texto-da-pagina='${pagina}'] [data-desvio]`)) {
        const i = s.textContent!.indexOf(texto);
        if (i < 0) continue;
        const faixa = document.createRange();
        faixa.setStart(s.firstChild!, fim ? i + texto.length - 1 : i);
        faixa.setEnd(s.firstChild!, fim ? i + texto.length : i + 1);
        const r = faixa.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2] as [number, number];
      }
      throw new Error(`não achei "${texto}"`);
    },
    [pagina, texto, fim] as const,
  );
async function arrastar(p: Page, de: Ponto, ate: Ponto, solta = true) {
  await p.mouse.move(...de);
  await p.mouse.down();
  await p.mouse.move((de[0] + ate[0]) / 2, (de[1] + ate[1]) / 2, { steps: 3 });
  await p.mouse.move(...ate, { steps: 3 });
  if (solta) await p.mouse.up();
}
const alca = (p: Page, ponta: "comeco" | "fim") => p.locator(`[data-alca-do-trecho=${ponta}]`);
/** Pega pela bolinha. */
async function pega(p: Page, ponta: "comeco" | "fim"): Promise<Ponto> {
  const c = (await alca(p, ponta).boundingBox())!;
  return ponta === "fim" ? [c.x + 5, c.y + c.height - 5] : [c.x + c.width - 5, c.y + 5];
}
const marcados = (p: Page) => p.locator("[data-anotacao]").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")));
/** `expect.poll` não vale em testes que andam juntos. */
async function fica(p: Page, certo: string[]) {
  for (let i = 0; i < 60 && JSON.stringify(await marcados(p)) !== JSON.stringify(certo); i++) await p.waitForTimeout(50);
  expect(await marcados(p)).toEqual(certo);
}
async function grifar(p: Page, pagina: number, de: string, ate: string) {
  await arrastar(p, await onde(p, pagina, de), await onde(p, pagina, ate, true));
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: "Verde" }).click();
}

it.concurrent("puxar as duas pontas muda o trecho; Esc no meio desiste; o comentário e o cartão ficam, e cada puxada é um passo", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", 2);
  await grifar(p, 2, "umas quatro horas", "umas quatro horas");
  await p.mouse.click(...(await onde(p, 2, "quatro")));
  await p.keyboard.type("Ver");
  await fica(p, ["Grifo verde: umas quatro horas. Comentário: Ver"]);

  // O cartão não cobre a alça do fim, o pontinho do comentário não fica embaixo dela, e o grifo não escurece.
  const [daAlca, doCartao] = [(await alca(p, "fim").boundingBox())!, (await p.getByRole("dialog", { name: "Anotação" }).boundingBox())!];
  expect(doCartao.y).toBeGreaterThan(daAlca.y + daAlca.height);
  const pontinho = p.locator("[data-folha='2'] i[class*=pontinho]");
  expect(await pontinho.count()).toBe(0);
  expect(await p.locator("[data-folha='2'] i[data-acesa]").count()).toBe(0);

  await arrastar(p, await pega(p, "fim"), await onde(p, 2, "fruto", true));
  await fica(p, ["Grifo verde: umas quatro horas de sol direto. As que dão fruto. Comentário: Ver"]);
  await arrastar(p, await pega(p, "comeco"), await onde(p, 2, "rúcula"));
  await fica(p, ["Grifo verde: rúcula, vão bem com umas quatro horas de sol direto. As que dão fruto. Comentário: Ver"]);

  // Passou do começo: sobra a primeira palavra. E Esc deixa como estava.
  await arrastar(p, await pega(p, "fim"), await onde(p, 2, "Antes de plantar"), false);
  await fica(p, ["Grifo verde: rúcula. Comentário: Ver"]);
  const cartao = p.getByRole("dialog", { name: "Anotação" });
  expect(await cartao.evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
  await p.keyboard.press("Escape");
  await p.mouse.up();
  await fica(p, ["Grifo verde: rúcula, vão bem com umas quatro horas de sol direto. As que dão fruto. Comentário: Ver"]);

  // O foco não saiu do comentário.
  expect(await cartao.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  await p.keyboard.type(" a varanda");
  await p.keyboard.press("Enter");
  expect(await alca(p, "fim").count()).toBe(0);
  expect(await pontinho.count()).toBe(1);
  for (let i = 0; i < 2; i++) await p.keyboard.press("Control+z");
  await fica(p, ["Grifo verde: umas quatro horas de sol direto. As que dão fruto. Comentário: Ver"]);
  await p.context().close();
});

it.concurrent("o fim passa para a página seguinte, com as folhas rolando, e volta", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", 2);
  await grifar(p, 2, "só então a muda", "só então a muda");
  await p.mouse.click(...(await onde(p, 2, "então")));
  const bolinha = await pega(p, "fim");
  await arrastar(p, bolinha, [bolinha[0], 895], false);
  await p.waitForFunction(() => document.querySelector("[data-folha='3'] [data-alca-do-trecho=fim]"));
  await p.mouse.up();
  const duas = await marcados(p);
  expect(duas).toHaveLength(2);
  expect(duas[0]).toMatch(/^Grifo verde: só então a muda/);
  await alca(p, "fim").waitFor();
  // Puxado para o alto de tudo, fica só a primeira palavra, e numa página só.
  const janela = (await p.locator("[data-foco]").first().boundingBox())!;
  await arrastar(p, await pega(p, "fim"), [bolinha[0], janela.y + 5], false);
  await p.waitForFunction(() => document.querySelector("[data-folha='2'] [data-alca-do-trecho=fim]"));
  await p.mouse.up();
  for (let i = 0; i < 60 && (await marcados(p)).length > 1; i++) await p.waitForTimeout(50);
  expect(await marcados(p)).toHaveLength(1);
  await p.context().close();
});

it.concurrent("com a página girada, a alça gira com a linha e fica na beirada da letra", { timeout: 60_000 }, async () => {
  const p = await ler("giradas.pdf", 2);
  const texto = await p.evaluate(() => [...document.querySelectorAll("[data-texto-da-pagina='2'] [data-desvio]")].map((s) => s.textContent!).find((t) => t.trim().split(" ").length > 4)!);
  const [a, b, c] = texto.trim().split(" ");
  // Grifado, o texto se parte: o lugar se procura antes.
  const ate = await onde(p, 2, `${b} ${c}`, true);
  await grifar(p, 2, a!, `${a} ${b}`);
  await p.mouse.click(...(await onde(p, 2, a!)));
  // A linha desce: a bolinha do fim, que fica no pé das letras, está à esquerda.
  const caixa = (await alca(p, "fim").boundingBox())!;
  expect(caixa.width).toBeGreaterThan(caixa.height);
  await arrastar(p, [caixa.x + 5, caixa.y + 5], ate);
  await fica(p, [`Grifo verde: ${a} ${b} ${c}`.replace(/[,.;:]$/, "")]);
  await p.context().close();
});
it.concurrent("só com o teclado: Shift com as setas muda o fim, com Ctrl o começo, e desfaz-se de uma vez", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", 2);
  await grifar(p, 2, "umas quatro horas", "umas quatro horas");
  await p.locator("[data-anotacao]").focus();
  for (const t of ["Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowLeft"]) await p.keyboard.press(t);
  await fica(p, ["Grifo verde: umas quatro horas de sol"]);
  await p.keyboard.press("Control+Shift+ArrowLeft");
  await fica(p, ["Grifo verde: com umas quatro horas de sol"]);
  await p.keyboard.press("Control+Shift+ArrowRight");
  await p.keyboard.press("Control+Shift+ArrowRight");
  await fica(p, ["Grifo verde: quatro horas de sol"]);
  expect(await foco(p)).toMatch(/^Grifo verde: quatro/);
  await p.keyboard.press("Control+z");
  await fica(p, ["Grifo verde: umas quatro horas de sol"]);
  await p.keyboard.press("Control+z");
  await fica(p, ["Grifo verde: umas quatro horas"]);
  await p.context().close();
});
