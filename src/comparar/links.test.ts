// @vitest-environment node
import { expect, it } from "vitest";
import type { Ligacao } from "../conversor/ler/index.ts";
import { escrita, pagina } from "../conversor/para-testes.ts";
import { documentoDe, type Folha } from "./documento.ts";
import { compararDocumentos } from "./mudancas.ts";
import { folha } from "./para-testes.ts";

const PAGINAS = [
  ["A horta de casa começa pelo lugar mais claro que houver.", "Meça o canto antes de comprar os vasos e a terra."],
  ["Regue de manhã cedo, sempre na terra, e nunca nas folhas.", "No calor, olhe a terra todos os dias com o dedo."],
  ["As pragas aparecem no verão e se tiram com água e sabão.", "Se a folha ficar branca, corte e jogue fora."],
];
const comLinks = (links: Partial<Record<number, Ligacao[]>>, mais: Partial<Record<number, Partial<Folha>>> = {}, paginas = PAGINAS) =>
  documentoDe(paginas.map((linhas, i) => folha(pagina(i + 1, { textos: linhas.map((l, k) => escrita(l, 72, 90 + k * 27)) }), { links: links[i] ?? [], ...mais[i] })));
const solto = (para: Ligacao["para"]): Ligacao => ({ para, comTexto: false });
const fora = (a: ReturnType<typeof comLinks>, b: ReturnType<typeof comLinks>) => compararDocumentos(a, b).naoComparados.filter((o) => o === "links");
const [praca, feira] = [solto({ fora: "https://example.com/praca" }), solto({ fora: "https://example.com/feira" })];

it("dois botões que trocaram de endereço, e um que mudou de comando, não se calam", () => {
  expect(fora(comLinks({ 0: [praca, feira] }), comLinks({ 0: [praca, feira] }))).toEqual([]);
  expect(fora(comLinks({ 0: [praca, feira] }), comLinks({ 0: [feira, praca] }))).toEqual(["links"]);
  expect(fora(comLinks({ 0: [solto({ outro: "imprimir" })] }), comLinks({ 0: [solto({ outro: "enviar" })] }))).toEqual(["links"]);
  expect(fora(comLinks({ 0: [solto({ outro: "imprimir" })] }), comLinks({}))).toEqual(["links"]);
});

it("a barra no fim do endereço, e um link partido em dois, não são mudança", () => {
  const comTexto = (l: string): Ligacao => ({ para: { fora: l }, comTexto: true });
  expect(fora(comLinks({ 0: [comTexto("https://example.com")] }), comLinks({ 0: [comTexto("https://example.com/"), comTexto("https://example.com/")] }))).toEqual([]);
});

it("o link que leva a outro lugar do PDF: conta a palavra que está lá, e não o número da página", () => {
  const para = (n: number, y: number | null = 80) => solto({ dentro: { pagina: n, y } });
  expect(fora(comLinks({ 0: [para(3)] }), comLinks({ 0: [para(2)] }))).toEqual(["links"]);
  // Uma página nova no começo empurra as outras: o link que ia à terceira vai à quarta, e é o mesmo.
  const comCapa = [["Uma capa que não havia, com o nome do caderno e o ano."], ...PAGINAS];
  expect(fora(comLinks({ 0: [para(3)] }), comLinks({ 1: [para(4)] }, {}, comCapa))).toEqual([]);
  expect(fora(comLinks({ 0: [para(3)] }), comLinks({ 1: [para(3)] }, {}, comCapa))).toEqual(["links"]);
});

it("o da página que saiu inteira, e o que ia para a que não abriu, já se disseram", () => {
  const b = comLinks({}, {}, PAGINAS.slice(0, 2));
  expect(fora(comLinks({ 2: [solto({ outro: "imprimir" })] }), b)).toEqual([]);
  expect(fora(comLinks({}), comLinks({ 0: [solto({ perdido: true })] }, { 2: { fora: "nao-abriu" } }))).toEqual([]);
  // Se todas abriram, um link que não leva a lugar nenhum é diferença.
  expect(fora(comLinks({}), comLinks({ 0: [solto({ perdido: true })] }))).toEqual(["links"]);
});
