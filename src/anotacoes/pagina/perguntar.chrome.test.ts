// @vitest-environment node
// PERGUNTAR ANTES DE SALVAR, num Chrome de verdade e no programa inteiro: salvar com o foco num campo, a pergunta ao fechar a
// aba, a mesma pergunta antes de se atualizar, e o que volta depois de uma queda (aqui, recarregar a página). O que chega ao
// disco está em perguntar.test.ts, em src/ponte.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(async () => {
  expect(telas.erros).toEqual([]);
  await telas.fechar();
});

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const janela = (p: Page, nome: string) => p.getByRole("dialog", { name: nome });
const grifos = (p: Page) => p.locator("[data-folha='1'] button[aria-label^='Grifo'], [data-folha='1'] button[aria-label*='grifad' i]");
/** `expect.poll` não vale em testes que andam juntos. */
async function ate<T>(ver: () => Promise<T>, valor: T) {
  for (let i = 0; i < 100 && (await ver()) !== valor; i++) await new Promise((r) => setTimeout(r, 50));
  expect(await ver()).toBe(valor);
}
/** O que ficou guardado para o caso de uma queda. */
const rascunho = (p: Page) => p.evaluate(() => Object.keys(sessionStorage).filter((c) => c.startsWith("rascunho:")).length);

async function abrirPdf(p: Page, pdf: string) {
  await p.evaluate((pdf) => history.replaceState(0, "", `?pdf=${pdf}&atualizacao=nova`), pdf);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[role=tabpanel]:not([inert]) [data-texto-da-pagina='1'] span");
}
async function ler(pdf = "horta.pdf", pedido = "") {
  const p = await telas.abrir(`pdf=${pdf}${pedido}`);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  return p;
}
/** Grifa a primeira palavra da página que está na frente. */
async function grifar(p: Page) {
  await p.locator("[role=tabpanel]:not([inert]) [data-texto-da-pagina='1'] span").first().dblclick();
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: "Amarelo" }).click();
}
async function salvarNoMais(p: Page) {
  await botao(p, "Mais").click();
  const salvar = p.getByRole("menuitem", { name: /^Salvar(?! uma)/ });
  await salvar.waitFor();
  const apagado = await salvar.evaluate((e) => (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true");
  await p.keyboard.press("Escape");
  return !apagado;
}

it.concurrent("fechar a aba pergunta, com o foco em Salvar; Esc volta com tudo, e Salvar fecha", { timeout: 60_000 }, async () => {
  const p = await ler();
  expect(await salvarNoMais(p)).toBe(false);
  await grifar(p);
  await ate(() => rascunho(p), 1);
  expect(await salvarNoMais(p)).toBe(true);

  await p.keyboard.press("Control+w");
  const pergunta = janela(p, "Salvar as alterações em “horta”?");
  await pergunta.waitFor();
  expect(await p.evaluate(() => document.activeElement?.textContent)).toBe("Salvar");
  await p.keyboard.press("Escape");
  await pergunta.waitFor({ state: "detached" });
  expect(await rascunho(p)).toBe(1);

  await p.keyboard.press("Control+w");
  await pergunta.waitFor();
  await p.keyboard.press("Enter");
  await pergunta.waitFor({ state: "detached" });
  await ate(() => p.locator("[data-folha]").count(), 0);
  expect(await rascunho(p)).toBe(0);
  await p.context().close();
});

it.concurrent("depois de uma queda, o que faltava salvar volta com o aviso; Descartar joga fora", { timeout: 60_000 }, async () => {
  const p = await ler();
  await grifar(p);
  await ate(() => rascunho(p), 1);
  const quantos = await grifos(p).count();
  expect(quantos).toBeGreaterThan(0);

  await p.reload();
  // As abas da última vez voltam: a leitura pode já estar aberta.
  if (!(await p.locator("[data-folha]").count())) await botao(p, "Abrir outro PDF").click();
  const aviso = p.locator("[data-aviso]", { hasText: "Recuperei o que você não tinha salvado neste PDF" });
  await aviso.waitFor();
  await ate(() => grifos(p).count(), quantos);
  expect(await salvarNoMais(p)).toBe(true);
  await aviso.getByRole("button", { name: "Descartar" }).click();
  await ate(() => grifos(p).count(), 0);
  await ate(() => rascunho(p), 0);
  expect(await salvarNoMais(p)).toBe(false);
  await p.context().close();
});

it.concurrent("Ctrl+S salva com o cursor num campo da ficha, com o que se acabou de escrever", { timeout: 60_000 }, async () => {
  const p = await telas.abrir("pdf=ficha.pdf");
  await botao(p, "Abrir outro PDF").click();
  const campo = p.locator("[data-folha] input:not([type=checkbox], [type=radio])").first();
  await campo.fill("Joana");
  await p.keyboard.press("Control+s");
  await ate(() => salvarNoMais(p), false);
  expect([await campo.inputValue(), await rascunho(p)]).toEqual(["Joana", 0]);
  // Sem nada por salvar, a aba fecha sem perguntar.
  await p.keyboard.press("Control+w");
  await ate(() => p.locator("[data-folha]").count(), 0);
  await p.context().close();
});

it.concurrent("um comentário pela metade conta ao fechar", { timeout: 60_000 }, async () => {
  const p = await ler();
  await p.locator("[data-texto-da-pagina='1'] span").first().dblclick();
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: /Comentar/ }).click();
  await p.getByRole("dialog", { name: "Anotação" }).getByRole("textbox").fill("Regar às se");
  await botao(p, /^Fechar horta/).click();
  await janela(p, "Salvar as alterações em “horta”?").getByRole("button", { name: "Não salvar" }).click();
  await ate(() => p.locator("[data-folha]").count(), 0);
  expect(await rascunho(p)).toBe(0);
  await p.context().close();
});

it.concurrent("atualizar pergunta antes: o ✕ cancela, e com vários PDFs é uma janela só", { timeout: 60_000 }, async () => {
  const p = await ler("horta.pdf", "&atualizacao=nova");
  await grifar(p);
  const atualizar = () => p.locator("[data-aviso]").getByRole("button", { name: "Atualizar" }).click();
  await atualizar();
  const um = janela(p, "Salvar as alterações em “horta”?");
  await um.getByRole("button", { name: "Fechar" }).click();
  await um.waitFor({ state: "detached" });
  expect(await salvarNoMais(p)).toBe(true);
  expect(await p.getByText("no navegador não se instala").count()).toBe(0);

  await abrirPdf(p, "colunas.pdf");
  await grifar(p);
  await p.getByRole("tab", { name: "Início" }).click();
  await botao(p, "Configurações").click();
  await botao(p, /^Atualizar para/).click();
  const dois = janela(p, "Salvar as alterações em 2 PDFs?");
  await dois.waitFor();
  expect(await dois.getByRole("checkbox").evaluateAll((l) => l.map((e) => (e as HTMLInputElement).checked))).toEqual([true, true, false]);
  await dois.getByRole("button", { name: "Salvar", exact: true }).click();
  await p.locator("[data-aviso]").getByText("no navegador não se instala a 0.1.700").waitFor();
  expect(await rascunho(p)).toBe(0);
  await p.context().close();
});
