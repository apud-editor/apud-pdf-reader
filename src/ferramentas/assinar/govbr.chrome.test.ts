// @vitest-environment node
// "PELO GOV.BR" num Chrome de verdade, do começo ao fim: tudo se faz pelo teclado, tem nome, e nada se cobre. O PDF assinado é o
// de prova (src/ponte/assinaturas.ts).
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { examinar, foco, percorrer, servirTelas, type Telas } from "../../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

/** A tela "Pelo gov.br", com o PDF que está aberto numa aba. `foraDaqui`: o que se pediu a outro lugar que não o programa. */
async function peloGovBr(largura: number) {
  const p = await telas.abrir("pdf=horta.pdf", { largura, altura: 900 });
  const [foraDaqui, abertos] = [[] as string[], [] as string[]];
  p.on("request", (r) => !/^(http:\/\/127\.0\.0\.1:|blob:|data:)/.test(r.url()) && foraDaqui.push(r.url()));
  p.on("console", (m) => m.text().startsWith("abrir: ") && abertos.push(m.text()));
  await p.getByRole("button", { name: "Abrir outro PDF" }).click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Ferramentas" }).click();
  await p.getByRole("menuitem", { name: "Assinar…" }).click();
  await p.getByRole("radio", { name: "Na página" }).focus();
  await p.keyboard.press("ArrowRight");
  // Ele acende quando se sabe o tamanho do PDF.
  await p.locator("button:enabled", { hasText: "Abrir o site do gov.br" }).waitFor();
  return { p, foraDaqui, abertos };
}

it.concurrent.each([1000, 1400])("do começo ao fim, com %i px de largura", { timeout: 90_000 }, async (largura) => {
  const { p, foraDaqui, abertos } = await peloGovBr(largura);
  expect(await examinar(p)).toEqual([]);
  expect(abertos).toEqual([]);
  await botao(p, "Abrir o site do gov.br").press("Enter");
  await p.getByRole("heading", { name: "Assine no navegador" }).waitFor();
  expect(await foco(p)).toBe("Escolher PDF…");
  expect(await examinar(p)).toEqual([]);

  const achado = p.getByRole("status").filter({ hasText: "Encontrei em Downloads: horta_assinado.pdf" });
  await achado.waitFor();
  expect(await examinar(p)).toEqual([]);
  // O aviso não fica por cima do que o painel oferece.
  const [aviso, cancelar] = await Promise.all([p.locator("[data-aviso]").boundingBox(), botao(p, "Cancelar").boundingBox()]);
  expect(aviso!.x + aviso!.width).toBeLessThan(cancelar!.x);
  const { nomes, erros } = await percorrer(p);
  expect(erros).toEqual([]);
  expect(nomes).toEqual(expect.arrayContaining(["Mostrar o PDF na pasta", "Mudar o nome ou a pasta…", "Abrir o site de novo", "Cancelar", "Abrir", "Não é este"]));

  await botao(p, "Abrir").press("Enter");
  const janelinha = p.getByRole("dialog");
  await janelinha.waitFor();
  expect(await janelinha.textContent()).toContain("Joana Prates assinou");
  expect(await p.getByRole("tab", { selected: true }).textContent()).toContain("horta (assinado)");
  expect(await examinar(p)).toEqual([]);
  // Um site só, uma vez, e pelo navegador da pessoa: o programa mesmo não pediu nada a ninguém.
  expect([abertos, foraDaqui]).toEqual([["abrir: https://assinador.iti.br"], []]);
  expect(telas.erros).toEqual([]);
});
