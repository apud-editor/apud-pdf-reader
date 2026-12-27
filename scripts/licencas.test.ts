import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
// @ts-expect-error: é um .mjs sem tipos
import { eLivre, emOrdem, impressaoDasPecas, PEDEM_ATENCAO } from "./licencas.mjs";

interface Lista {
  impressao: unknown;
  pecas: { nome: string; versao: string; licenca: string; textos: number[] }[];
  textos: string[];
}
const lista: Lista = JSON.parse(readFileSync("src/configuracoes/licencas.json", "utf8"));

it("a lista das licenças é a das peças de hoje", () => {
  expect(lista.impressao, "Entrou, saiu ou mudou de versão uma peça. Refaça a lista: npm run licencas").toEqual(impressaoDasPecas());
});

it("toda peça tem licença livre, menos as que o Francisco já conhece", () => {
  const fora = lista.pecas.filter((p) => !eLivre(p.licenca)).map((p) => p.nome);
  expect(fora.sort()).toEqual(Object.keys(PEDEM_ATENCAO).sort());
});

it("toda peça tem o texto da licença", () => {
  for (const p of lista.pecas) {
    expect(p.textos.length, p.nome).toBeGreaterThan(0);
    for (const t of p.textos) expect(lista.textos[t]?.length, p.nome).toBeGreaterThan(50);
  }
});

it("estão na lista os pacotes da interface, o que lê o PDF, o Tesseract com os idiomas, as letras e os ícones", () => {
  const nomes = lista.pecas.map((p) => p.nome);
  for (const nome of ["react", "pdfjs-dist", "docx", "tauri", "PDFium", "Tesseract", "@tesseract.js-data/por", "@fontsource/caveat", "@fontsource/dancing-script", "@fontsource/ibm-plex-sans", "@fontsource/mrs-saint-delafield", "@fontsource/outfit", "@fontsource/source-serif-4", "Archivo", "Iconoir"])
    expect(nomes).toContain(nome);
  // O QuickJS, que rodaria o JavaScript de dentro do PDF, não vai no programa.
  expect(nomes.filter((n) => /quickjs/i.test(n))).toEqual([]);
});

it.each([
  ["MIT", true],
  ["MIT/Apache-2.0", true],
  ["GPL-3.0-only", false],
  ["MIT OR GPL-3.0-only", true],
  ["MIT AND GPL-3.0-only", false],
  ["(MIT OR Apache-2.0) AND IJG", true],
  ["(MIT OR Apache-2.0) AND MPL-2.0", false],
  ["Apache-2.0 WITH LLVM-exception", true],
  ["GPL-2.0-only WITH Font-exception-2.0", false],
  ["", false],
])("%s: livre? %s", (licenca, livre) => expect(eLivre(emOrdem(licenca))).toBe(livre));
