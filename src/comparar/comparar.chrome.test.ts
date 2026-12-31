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
  // Em volta da planta, o texto quebrou em outro ponto, com outra letra: disso, só as palavras se compararam.
  const soPalavras = [{ qual: "novo", pagina: 1, motivo: "so-palavras" }];
  expect(trocada).toMatchObject({ naoComparados: [], conferir: [], fora: soPalavras });
  expect(trocada.mudancas.map(curta)).toEqual([["figura", "", ""]]);
  for (const lado of [trocada.mudancas[0]!.antigo, trocada.mudancas[0]!.novo]) {
    expect(lado.marcas).toHaveLength(1);
    expect(lado.lugar.pagina).toBe(lado.marcas[0]!.pagina);
  }
  expect(await comparar("figura-antiga", "figura-maior")).toMatchObject({ naoComparados: [], mudancas: [], conferir: [], fora: soPalavras });
});

it("o escaneado contra o digital: só a palavra trocada, e diz que o texto foi lido de uma imagem e que as figuras não entraram", async () => {
  const r = await comparar("curto-antigo", "curto-escaneado", true);
  expect(r.mudancas.map(curta)).toEqual([["trocou", "trinta", "vinte"]]);
  expect(r).toMatchObject({ naoComparados: ["figuras"], fora: [1, 2].map((pagina) => ({ qual: "novo", pagina, motivo: "reconhecida" })), nadaEmComum: false });
  expect(r.conferir.length).toBeLessThan(4);
}, 90_000);

it("a mesma folha, passada duas vezes no escaner: o que se leu errado é para conferir, e não uma mudança", async () => {
  const r = await comparar("duas-vezes-antes", "duas-vezes-depois", true);
  expect(r.mudancas.map(curta)).toEqual([]);
  expect(new Set(r.conferir.map((m) => m.duvida))).toEqual(new Set(["leitura"]));
}, 90_000);

it("duas folhas escaneadas com uma palavra diferente: essa é uma mudança", async () => {
  expect((await comparar("disfarces/escaneado-em-branco-antigo", "disfarces/escaneado-em-branco-novo", true)).mudancas.map(curta)).toEqual([["trocou", "quinze", "cinco"]]);
}, 90_000);

describe("uma folha com tabela e carimbo, passada duas vezes no escaner", () => {
  const lidas = (["antigo", "novo"] as const).map((qual) => ({ qual, pagina: 1, motivo: "reconhecida" }));
  it("sem mudança nenhuma: só pode sobrar uma palavra que se leu errado, e não os grãos e as beiradas da folha torta", async () => {
    const r = await comparar("carimbada-antes", "carimbada-depois", true);
    expect(r).toMatchObject({ mudancas: [], naoComparados: ["figuras"], fora: lidas });
    expect([...new Set(r.conferir.map((m) => m.duvida))].filter((d) => d !== "leitura")).toEqual([]);
    expect(r.conferir.length).toBeLessThan(5);
  });
  it("com outro carimbo: a tela diz que as figuras não se compararam", async () => {
    expect(await comparar("carimbada-antes", "carimbada-outro-carimbo", true)).toMatchObject({ mudancas: [], naoComparados: ["figuras"], fora: lidas });
  });
  it("a mesma imagem, com uma marca feita por cima: aparece, e é para conferir", async () => {
    const r = await comparar("carimbada-antes", "carimbada-com-uma-marca", true);
    expect(r).toMatchObject({ mudancas: [], naoComparados: ["figuras"], conferir: [{ tipo: "sinal", duvida: "desenho" }] });
  });
}, 90_000);

describe("a imagem das páginas não inventa mudança: a lista é a mesma que sem ela", () => {
  // O escaneado e as figuras têm o seu teste.
  it.each(paresDe("").filter(([nome]) => !/^(?:figura|escaneado)/.test(nome)))("%s", async (nome, { antigo, novo, mudancas }) => {
    const r = await comparar(antigo, novo);
    if (mudancas[0] === "nada-em-comum") return expect(r.nadaEmComum).toBe(true);
    expect(confere(r.mudancas.map(curta), mudancas)).toEqual(mudancas);
    // Nestes, a segunda versão tem outra letra e outras margens: nada mudou, e a tela diz que ali só as palavras se compararam.
    const deOutraLetra = ["letra-e-margens", "datas-na-direita", "prova-em-colunas", "nota-de-rodape", "clausula-tirada", "duas-colunas", "gerador", "outro-programa", "tabela", "tabela-sem-linhas", "tabela-comprida"].includes(nome);
    expect([r.conferir.map(curta), r.fora.filter((f) => !(deOutraLetra && f.motivo === "so-palavras"))]).toEqual([[], []]);
  });
});

const PASTAS: Record<string, string> = { "curto-antigo": "", "datas-antigo": "", "tabela-antiga": "", "figura-antiga": "", "colunas-antigo": "", "prova-antiga": "", "riscada-novo": "disfarces/", colunas: "../", formulario: "../", "nota-fiscal": "../dia-a-dia/", folheto: "../dia-a-dia/", oficio: "../dia-a-dia/", escala: "../planilhas/", extrato: "../planilhas/", ingles: "../planilhas/", precos: "../planilhas/", presenca: "../planilhas/" };
describe("salvo de novo por outro programa, o PDF é igual", () => {
  it.each(readdirSync("testes/pdfs/comparar/salvos").map((f) => f.replace(".pdf", "")))("%s", async (nome) => {
    const era = nome.replace(/^(?:draw|medida)-/, "");
    const r = await comparar(PASTAS[era]! + era, `salvos/${nome}`);
    expect(r).toMatchObject({ mudancas: [], nadaEmComum: false });
    // Nesta, um risco cai bem na beira de dois pontos da foto, e pode sair com o dobro da grossura.
    if (nome === "draw-datas-antigo") return expect([[], [["aparencia", "ESTUDOS", "ESTUDOS"]]]).toContainEqual(r.conferir.map(curta));
    expect(r.conferir).toEqual([]);
    // O Draw desenha a página toda de novo, e às vezes com outros espaços entre as letras: aí a tela diz que só as palavras se compararam.
    if (["prova-antiga", "folheto", "presenca"].some((o) => nome === `draw-${o}`)) expect(r.fora.every((f) => f.motivo === "so-palavras")).toBe(true);
    else expect(saoIguais(r)).toBe(true);
  });
});

describe("as mesmas linhas, com mais delas em cada página: nada mudou", () => {
  it.each(["movimento", "numerada", "com-topo"])("%s", async (nome) => {
    expect(saoIguais(await comparar(`listas/${nome}-28`, `listas/${nome}-33`))).toBe(true);
    expect(saoIguais(await comparar(`listas/${nome}-33`, `listas/${nome}-28`))).toBe(true);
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
