// @vitest-environment node
// A comparação num Chrome de verdade, montada como no programa e com a regra de segurança dele: as figuras, o reconhecimento de
// texto e o trabalhador precisam de um navegador.
import { readdirSync } from "node:fs";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { servirProva } from "../conversor/prova/servir.ts";
import { abrirChrome } from "../reconhecer/prova/servir.ts";
import { confere, curta, declaradas, paresDe } from "./para-testes.ts";
import type { Prova } from "./prova/prova.ts";
import { saoIguais } from "./tipos.ts";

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

it("o escaneado contra o digital: só a palavra trocada, e diz que o texto foi lido de uma imagem e que as figuras não entraram", async () => {
  const r = await comparar("curto-antigo", "curto-escaneado", true);
  expect(r.mudancas.map(curta)).toEqual([["trocou", "trinta", "vinte"]]);
  expect(r).toMatchObject({ naoComparados: ["figuras"], fora: [1, 2].map((pagina) => ({ qual: "novo", pagina, motivo: "reconhecida" })), nadaEmComum: false });
  expect(r.conferir.length).toBeLessThan(4);
}, 90_000);

describe("a imagem das páginas não inventa mudança: a lista é a mesma que sem ela", () => {
  // O escaneado e as figuras têm o seu teste.
  it.each(paresDe("").filter(([nome]) => !/^(?:figura|escaneado)/.test(nome)))("%s", async (_nome, { antigo, novo, mudancas }) => {
    const r = await comparar(antigo, novo);
    if (mudancas[0] === "nada-em-comum") return expect(r.nadaEmComum).toBe(true);
    expect(confere(r.mudancas.map(curta), mudancas)).toEqual(mudancas);
    expect([r.conferir.map(curta), r.fora]).toEqual([[], []]);
  });
});

const PASTAS: Record<string, string> = { "tabela-antiga": "", "figura-antiga": "", colunas: "../", formulario: "../", "nota-fiscal": "../dia-a-dia/", folheto: "../dia-a-dia/", extrato: "../planilhas/", ingles: "../planilhas/" };
describe("salvo de novo por outro programa, o PDF é igual", () => {
  it.each(readdirSync("testes/pdfs/comparar/salvos").map((f) => f.replace(".pdf", "")))("%s", async (nome) => {
    const r = await comparar(PASTAS[nome]! + nome, `salvos/${nome}`);
    expect(r).toMatchObject({ mudancas: [], conferir: [], fora: [], naoComparados: [], nadaEmComum: false });
  });
});

describe("dois que parecem iguais para quem só lê as palavras, e não são", () => {
  it.each(paresDe("disfarces/"))("%s", async (_nome, { antigo, novo, mudancas = [], conferir = [], declara = [] }) => {
    const r = await comparar(antigo, novo);
    expect(saoIguais(r)).toBe(false);
    expect([confere(r.mudancas.map(curta), mudancas), confere(r.conferir.map(curta), conferir), declaradas(r)]).toEqual([mudancas, conferir, declara]);
  });
});

it("o mesmo arquivo dos dois lados é igual, também quando o programa não o lê inteiro", async () => {
  expect(saoIguais(await comparar("disfarces/cortada-novo", "disfarces/cortada-novo"))).toBe(true);
  expect(saoIguais(await comparar("curto-escaneado", "curto-escaneado"))).toBe(true);
});

it("Cancelar responde logo", async () => {
  expect(await pagina.evaluate(() => window.prova.cancelar("/pdfs/comparar/comprida-antiga.pdf", "/pdfs/comparar/comprida-nova.pdf", 2))).toBeLessThan(100);
});

it("nada sai do computador, e nada quebra", () => {
  expect(deFora).toEqual([]);
  expect(erros).toEqual([]);
});
