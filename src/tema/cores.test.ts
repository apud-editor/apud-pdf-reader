// Nenhuma cor mora fora de tema.css. Uma cor solta numa tela não muda com o tema escuro.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");
const COM_NOME = "white|black|gray|grey|silver|red|green|blue|yellow|orange|purple|pink|brown|gold|navy|teal|beige|ivory";
const CORES = [
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i,
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i,
  new RegExp(String.raw`(?:color|background|fill|stroke|border|shadow|outline)[\w-]*["']?\s*[:=]\s*[^;,\n]*(?<![\w-])(?:${COM_NOME})(?![\w-])`, "i"),
];

const corSolta = (texto: string) =>
  texto
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "")
    .split("\n")
    .find((linha) => CORES.some((c) => c.test(linha)));

it("acha uma cor escrita de qualquer jeito, e não se confunde com o resto", () => {
  for (const x of ["color: #fff;", "background: rgba(0, 0, 0, .1)", 'fill="#201e19"', "border: 1px solid white;", 'style={{ color: "red" }}'])
    expect(corSolta(x), x).toBeTruthy();
  for (const x of ["color: var(--texto);", 'href="#cmsg"', "white-space: nowrap;", "background: transparent;", "/* antes era #fff */"])
    expect(corSolta(x), x).toBeUndefined();
});

it("nenhuma tela tem cor solta", () => {
  const soltas = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((nome) => join(SRC, nome))
    .filter((c) => /\.(tsx|css|html)$/.test(c) && !/\.test\.tsx$/.test(c) && !c.endsWith(join("tema", "tema.css")))
    .flatMap((c) => {
      const linha = corSolta(readFileSync(c, "utf8"));
      return linha ? [`${relative(SRC, c)}: ${linha.trim()}`] : [];
    });
  expect(soltas).toEqual([]);
});

it("o tema escuro troca toda cor que o claro define e que muda com a luz", () => {
  const css = readFileSync(join(SRC, "tema/tema.css"), "utf8");
  const bloco = (comeco: string) => css.slice(css.indexOf(comeco)).split("\n}")[0]!;
  const nomes = (b: string) => new Set([...b.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]!));
  const escuro = nomes(bloco('[data-tema="escuro"] {'));
  // Iguais nos dois, de propósito: a letra da dica, a barra de rolagem e a tinta do desenho da marca.
  const iguais = ["--dica-texto", "--rolagem", "--tinta"];
  expect([...nomes(bloco('[data-tema="claro"] {'))].filter((n) => !escuro.has(n)).sort()).toEqual(iguais);
});
