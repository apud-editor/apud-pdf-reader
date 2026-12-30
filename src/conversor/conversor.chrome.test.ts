// @vitest-environment node
// O PDF em Word num Chrome de verdade, montado como no programa e com a regra de segurança dele.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { abrirChrome } from "../reconhecer/prova/servir.ts";
import { abrirWord } from "./para-testes.ts";
import { abrirExcel } from "./planilha/para-testes.ts";
import type { Prova } from "./prova/prova.ts";
import { servirProva } from "./prova/servir.ts";

declare const window: { prova: Prova };

let servidor: Awaited<ReturnType<typeof servirProva>>;
let chrome: Browser;
let pagina: Page;
const deFora: string[] = [];
const erros: string[] = [];
const pecas: [string, number][] = [];

beforeAll(async () => {
  [servidor, chrome] = await Promise.all([servirProva(), abrirChrome()]);
  pagina = await chrome.newPage();
  pagina.on("request", (r) => {
    if (!r.url().startsWith(servidor.endereco) && !/^(blob|data):/.test(r.url())) deFora.push(r.url());
  });
  pagina.on("response", (r) => {
    if (r.url().includes("/pdfjs/")) pecas.push([r.url().slice(servidor.endereco.length), r.status()]);
  });
  pagina.on("pageerror", (e) => erros.push(String(e)));
  await pagina.goto(servidor.endereco);
}, 120_000);
afterAll(async () => {
  await chrome?.close();
  await servidor?.fechar();
});

const converter = async (nome: string, comReconhecimento = false) => {
  const r = await pagina.evaluate(([n, c]) => window.prova.converter(`/pdfs/${n}`, c), [nome, comReconhecimento] as const);
  const partes = abrirWord(new Uint8Array(r.word));
  return { texto: partes.get("word/document.xml")!.toString("utf8").replace(/<\/w:p>/g, "\n").replace(/<[^>]*>/g, ""), imagens: [...partes.keys()].filter((n) => n.startsWith("word/media/")).length, conferir: r.conferir };
};

it("converte e desenha as figuras, sem pedir nada de fora", async () => {
  const w = await converter("horta.pdf");
  expect(w.texto).toContain("Tomate-cereja");
  expect(w.imagens).toBe(2);
  expect(deFora).toEqual([]);
  expect(erros).toEqual([]);
}, 60_000);

it("acha dentro do programa as tabelas de letras orientais", async () => {
  // Um PDF mínimo, montado aqui: o texto só se lê com a tabela UniJIS-UTF16-H, que vai no programa.
  const texto = "BT /F1 20 Tf 72 700 Td <65E5672C8A9E> Tj ET";
  const partes = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${texto.length}>>stream\n${texto}\nendstream`,
    "<</Type/Font/Subtype/Type0/BaseFont/HeiseiMin-W3/Encoding/UniJIS-UTF16-H/DescendantFonts[6 0 R]>>",
    "<</Type/Font/Subtype/CIDFontType0/BaseFont/HeiseiMin-W3/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/DW 1000/FontDescriptor 7 0 R>>",
    "<</Type/FontDescriptor/FontName/HeiseiMin-W3/Flags 4/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>",
  ];
  const pdf = `%PDF-1.5\n${partes.map((p, i) => `${i + 1} 0 obj\n${p}\nendobj\n`).join("")}trailer\n<</Root 1 0 R/Size 8>>\n%%EOF`;
  await pagina.route("**/pdfs/oriental.pdf", (rota) => rota.fulfill({ body: pdf, contentType: "application/pdf" }));
  const w = await converter("oriental.pdf");
  expect(w.texto).toContain("日本語");
  expect(pecas.map(([p]) => p).join()).toContain("/pdfjs/cmaps/UniJIS-UTF16-H.bcmap");
  expect(pecas.filter(([, situacao]) => situacao !== 200)).toEqual([]);
}, 60_000);

it("uma página escaneada vira texto com o reconhecimento do programa", async () => {
  const w = await converter("escaneado.pdf", true);
  expect(w.texto).toContain("Uma horta em casa começa pela luz, e não pela planta. Antes de comprar mudas, observe a janela ou a varanda por um dia inteiro");
  expect(w.imagens).toBe(0);
  expect(w.conferir.map((v) => v.motivo)).toEqual(["texto-reconhecido", "texto-reconhecido"]);
}, 90_000);

it("o Excel de uma página escaneada, um pouco torta: acha as linhas e as colunas, e lê quase tudo", async () => {
  const r = await pagina.evaluate(() => window.prova.planilha("/pdfs/planilhas/escaneada.pdf"));
  const [aba] = abrirExcel(new Uint8Array(r.excel!));
  const certo = (JSON.parse(readFileSync(join(import.meta.dirname, "../../testes/pdfs/planilhas/escaneada.json"), "utf8")) as unknown[][][])[0]!;
  expect(aba!.casas).toHaveLength(certo.length);
  expect(aba!.casas[0]).toHaveLength(5);
  const iguais = certo.flat().filter((c, i) => JSON.stringify(c) === JSON.stringify(aba!.casas.flat()[i])).length;
  expect(iguais / certo.flat().length).toBeGreaterThan(0.9);
  expect(r.conferir.map((c) => c.motivo)).toContain("texto-reconhecido");
  expect(deFora).toEqual([]);
}, 120_000);
