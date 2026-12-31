// @vitest-environment node
// A comparação num Chrome de verdade, montada como no programa e com a regra de segurança dele: as figuras, o reconhecimento de
// texto e o trabalhador precisam de um navegador.
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirProva } from "../conversor/prova/servir.ts";
import { abrirChrome } from "../reconhecer/prova/servir.ts";
import type { Prova } from "./prova/prova.ts";
import type { Mudanca } from "./tipos.ts";

declare const window: { prova: Prova };

let servidor: Awaited<ReturnType<typeof servirProva>>;
let chrome: Browser;
let pagina: Page;
const deFora: string[] = [];
const erros: string[] = [];

beforeAll(async () => {
  [servidor, chrome] = await Promise.all([servirProva("src/comparar/prova"), abrirChrome()]);
  pagina = await chrome.newPage();
  pagina.on("request", (r) => {
    if (!r.url().startsWith(servidor.endereco) && !/^(blob|data):/.test(r.url())) deFora.push(r.url());
  });
  pagina.on("pageerror", (e) => erros.push(String(e)));
  await pagina.goto(servidor.endereco);
}, 120_000);
afterAll(async () => {
  await chrome?.close();
  await servidor?.fechar();
});

const comparar = (antigo: string, novo: string, comReconhecimento = false) => pagina.evaluate(([a, n, c]) => window.prova.comparar(`/pdfs/comparar/${a}.pdf`, `/pdfs/comparar/${n}.pdf`, c), [antigo, novo, comReconhecimento] as const);
const curta = (m: Mudanca) => [m.tipo, m.antigo.texto, m.novo.texto];

it("um número trocado dentro da planta aparece; a planta maior, não", async () => {
  const trocada = await comparar("figura-antiga", "figura-nova");
  expect(trocada).toMatchObject({ naoComparados: [], conferir: [], fora: [] });
  expect(trocada.mudancas.map(curta)).toEqual([["figura", "", ""]]);
  for (const lado of [trocada.mudancas[0]!.antigo, trocada.mudancas[0]!.novo]) {
    expect(lado.marcas).toHaveLength(1);
    expect(lado.lugar.pagina).toBe(lado.marcas[0]!.pagina);
  }
  expect(await comparar("figura-antiga", "figura-maior")).toMatchObject({ naoComparados: [], mudancas: [], conferir: [], fora: [] });
});

it("o escaneado contra o digital: só a palavra trocada, e diz que as figuras não entraram", async () => {
  const r = await comparar("curto-antigo", "curto-escaneado", true);
  expect(r.mudancas.map(curta)).toEqual([["trocou", "trinta", "vinte"]]);
  expect(r).toMatchObject({ naoComparados: ["figuras"], nadaEmComum: false });
  expect(r.conferir.length).toBeLessThan(4);
}, 90_000);

it("dá o mesmo que no Node", async () => {
  expect((await comparar("contrato", "valor")).mudancas.map(curta)).toEqual([
    ["trocou", "1.500,00 (mil e quinhentos", "1.800,00 (mil e oitocentos"],
    ["trocou", "dez", "quinze"],
  ]);
});

it("Cancelar responde logo", async () => {
  expect(await pagina.evaluate(() => window.prova.cancelar("/pdfs/comparar/comprida-antiga.pdf", "/pdfs/comparar/comprida-nova.pdf", 2))).toBeLessThan(100);
});

it("nada sai do computador, e nada quebra", () => {
  expect(deFora).toEqual([]);
  expect(erros).toEqual([]);
});
