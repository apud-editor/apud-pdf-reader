// @vitest-environment node
// Atas inventadas ao acaso (scripts/pares-ao-acaso.py), com uma mudança só, quase sempre no meio de um texto que outro trecho empurrou, e
// salvas por outro programa. As que ficam em testes/pdfs/comparar/acaso são as que já enganaram a comparação.
// Para procurar outras: PARES=<pasta> npx vitest run src/comparar/acaso.chrome.test.ts
import { readFileSync } from "node:fs";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirProva } from "../conversor/prova/servir.ts";
import { abrirChrome } from "../reconhecer/prova/servir.ts";
import { curta, declaradas } from "./para-testes.ts";
import type { Prova } from "./prova/prova.ts";
import type { Resultado } from "./tipos.ts";

declare const window: { prova: Prova };

interface Ata {
  semente: number;
  mudou: string;
  jeito: string;
  espera?: string;
}
const PASTA = process.env.PARES ?? "acaso";
const atas = JSON.parse(readFileSync(`testes/pdfs/comparar/${PASTA}/lista.json`, "utf8")) as Ata[];

let servidor: Awaited<ReturnType<typeof servirProva>>;
let chrome: Browser;
let pagina: Page;
beforeAll(async () => {
  [servidor, chrome] = await Promise.all([servirProva("src/comparar/prova"), abrirChrome()]);
  pagina = await chrome.newPage();
  await pagina.goto(servidor.endereco);
}, 120_000);
afterAll(async () => {
  await chrome?.close();
  await servidor?.fechar();
});

const comparar = (semente: number, com: "igual" | "novo") => pagina.evaluate(([a, n]) => window.prova.comparar(a, n), [`/pdfs/comparar/${PASTA}/${semente}-antigo.pdf`, `/pdfs/comparar/${PASTA}/${semente}-${com}.pdf`] as const);
const oQueDiz = (r: Resultado) => [...declaradas(r), ...[...r.mudancas, ...r.conferir].map((m) => curta(m).join(" | "))];

it.each(atas.map((o) => [`${o.semente}, ${o.mudou}, ${o.jeito}`, o] as const))("%s", async (_nome, { semente, jeito, espera }) => {
  const [semMudar, mudado] = [oQueDiz(await comparar(semente, "igual")), oQueDiz(await comparar(semente, "novo"))];
  // O trecho, ou a palavra, que se pôs a mais.
  const aMais = jeito.endsWith("empurra") ? [expect.stringMatching(/^entrou \| {2}\| Este trecho novo/)] : jeito.endsWith("palavra") ? [expect.stringMatching(/^entrou \| {2}\| mesmo$/)] : [];
  // A letra de algumas não vem no antigo, e veio no que outro programa salvou: a tela diz que ali só as palavras se compararam.
  expect(semMudar.filter((o) => o !== "so-palavras")).toEqual(aMais);
  const novas = mudado.filter((o) => !semMudar.includes(o));
  expect(novas.map((o) => o.split(" | ")[0])).toContain(espera ?? novas[0]?.split(" | ")[0] ?? "alguma coisa");
});
