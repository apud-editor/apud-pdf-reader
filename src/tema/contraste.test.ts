// CADA PAR DE COR QUE SE ENCONTRA NA TELA, com o mínimo dele: 4,5 para 1 no texto; 3 para 1 no texto grande, nos desenhos e
// nos contornos de campo e de foco. Nos dois temas, e nas três cores de página. As cores saem de tema.css: quem mudar uma
// delas, ou juntar duas que ainda não se encontravam, descobre aqui se alguém deixa de ler.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Cor = readonly [number, number, number];
const css = readFileSync(join(import.meta.dirname, "tema.css"), "utf8");
const bloco = (comeco: string) =>
  Object.fromEntries([...css.slice(css.indexOf(comeco)).split("\n}")[0]!.matchAll(/^\s+--([\w-]+):\s*(#[0-9a-f]{6});/gm)].map((m) => [m[1]!, m[2]!]));
const hexa = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as unknown as Cor;

const comuns = bloco("\n:root {\n  /* o traço");
const claro = { ...comuns, ...bloco('[data-tema="claro"] {') };
const TEMAS = { claro, escuro: { ...claro, ...bloco('[data-tema="escuro"] {') } };
const branca = bloco('[data-pagina="branca"] {');
const PAGINAS = { branca, papel: { ...branca, ...bloco('[data-pagina="papel"] {') }, escura: { ...branca, ...bloco('[data-pagina="escura"] {') } };

const luz = (c: Cor) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as unknown as Cor;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contraste(a: Cor, b: Cor): number {
  const [clara, escura] = [luz(a), luz(b)].sort((x, y) => y - x) as [number, number];
  return (clara + 0.05) / (escura + 0.05);
}

/** [a cor de cima, os fundos em que ela aparece] */
type Pares = readonly (readonly [string, readonly string[]])[];
const fracos = (cores: Record<string, string>, pares: Pares, minimo: number) =>
  pares.flatMap(([cima, fundos]) =>
    fundos.flatMap((fundo) => {
      const c = contraste(hexa(cores[cima]!), hexa(cores[fundo]!));
      return c < minimo ? [`${cima} sobre ${fundo}: ${c.toFixed(2)}`] : [];
    }),
  );

const SUPERFICIES = ["moldura", "mesa", "superficie", "sob", "neutro", "neutro-sob", "marcado", "escolhido"];
const TEXTO: Pares = [
  ["texto", [...SUPERFICIES, "moldura-sob", "linha-leve", "cera", "cena", "conferir"]],
  ["texto-2", ["moldura", "mesa", "superficie", "sob", "neutro", "marcado", "cena"]],
  ["moldura-texto", ["moldura", "moldura-sob", "mesa"]],
  ["sobre-tinta", ["texto", "principal-sob"]],
  ["dica-texto", ["dica"]],
  ["conferir-texto", ["conferir"]],
  ["atencao", ["superficie", "mesa"]],
  // O convite dentro de um campo vazio.
  ["apagado", ["superficie"]],
  // O que se escreve em cima do mel: o número que vai entrar na página.
  ["tinta", ["mel", "mel-claro"]],
];
const DESENHO: Pares = [
  ["icone", [...SUPERFICIES, "moldura-sob"]],
  // O contorno do campo, da caixinha e da chave desligada, contra o que está dentro deles.
  ["borda", ["superficie"]],
  ["atencao-borda", ["superficie", "mesa"]],
  // O foco é o contorno de `--foco`, que é a cor do texto.
  ["texto", SUPERFICIES],
];

it("a conta do contraste está certa", () => {
  expect(contraste(hexa("#000000"), hexa("#ffffff"))).toBe(21);
  expect(contraste(hexa("#767676"), hexa("#ffffff"))).toBeCloseTo(4.54, 2);
});

describe.each(Object.entries(TEMAS))("no tema %s", (_, cores) => {
  it("o texto", () => expect(fracos(cores, TEXTO, 4.5)).toEqual([]));
  it("os desenhos, os contornos e o foco", () => expect(fracos(cores, DESENHO, 3)).toEqual([]));
});

describe.each(Object.entries(PAGINAS))("na página %s", (nome, cores) => {
  /** Como o Chrome mistura o que marca o texto com a página: escurece a clara (multiply), clareia a escura (lighten). */
  const mistura = (a: Cor, b: Cor) => a.map((v, i) => (nome === "escura" ? Math.max(v, b[i]!) : (v * b[i]!) / 255)) as unknown as Cor;
  const marcas = Object.keys(cores).filter((n) => /^(grifo-|selecao|achado)/.test(n));

  it("o texto dela, também embaixo de um grifo, da seleção e do que se achou", () => {
    expect(marcas).toHaveLength(9);
    const [papel, letra] = [hexa(cores.pg!), hexa(cores["pg-texto"]!)];
    const ruins = marcas.map((m) => [m, contraste(mistura(letra, hexa(cores[m]!)), mistura(papel, hexa(cores[m]!)))] as const).filter(([, c]) => c < 4.5);
    expect(ruins).toEqual([]);
    expect(fracos(cores, [["pg-texto", ["pg"]], ["pg-texto-2", ["pg"]]], 4.5)).toEqual([]);
  });

  it("os campos da ficha: o que se escreve neles e o contorno das caixinhas", () => {
    expect(fracos(cores, [["pg-texto", ["campo-fundo", "campo-mouse", "campo-aberto", "campo-escolhido"]]], 4.5)).toEqual([]);
    expect(fracos(cores, [["campo-caixa", ["pg"]]], 3)).toEqual([]);
  });
});
