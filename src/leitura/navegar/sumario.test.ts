import { expect, it } from "vitest";
import type { ItemDoSumario, Lugar, Pagina } from "../../contratos/pdf.ts";
import { PIXELS_POR_PONTO } from "../medidas.ts";
import { abertosNoComeco, achatar, aVista, noAtual } from "./sumario.ts";

const item = (titulo: string, lugar: Lugar | null, ...filhos: ItemDoSumario[]): ItemDoSumario => ({ titulo, lugar, filhos });
const pagina = (numero: number, giro: Pagina["giro"] = 0): Pagina => ({ numero, largura: 600, altura: 800, giro });
const nos = achatar([
  item("Um", { pagina: 1, y: 300 }),
  item("Dois", { pagina: 2, y: 750 }, item("Dois e um", { pagina: 2, y: 400 }), item("", null)),
  item("Três", { pagina: 5 }),
]);
const em = (numero: number, y: number) => noAtual(nos, { pagina: pagina(numero), y, escala: 1 })?.titulo;

it("guarda o caminho, o nível e o lugar entre os irmãos", () => {
  expect(nos.map((n) => [n.id, n.nivel, n.posicao, n.irmaos, n.titulo])).toEqual([
    ["0", 1, 1, 3, "Um"],
    ["1", 1, 2, 3, "Dois"],
    ["1.0", 2, 1, 2, "Dois e um"],
    ["1.1", 2, 2, 2, "Sem título"],
    ["2", 1, 3, 3, "Três"],
  ]);
});

it("o capítulo atual é o último que começou, também nas páginas entre um e outro", () => {
  expect(em(2, 60)).toBe("Dois");
  expect(em(2, 410)).toBe("Dois e um");
  expect(em(4, 0)).toBe("Dois e um");
  expect(em(5, 0)).toBe("Três");
});

it("o capítulo que abre uma página vale desde o alto dela, sem piscar; um título no meio dela, só quando a pessoa chega", () => {
  const dois = achatar([item("A", { pagina: 1 }), item("B", { pagina: 2, y: 660 }), item("C", { pagina: 3, y: 300 })]);
  const onde = (n: number, y: number) => noAtual(dois, { pagina: pagina(n), y, escala: 1 })?.titulo;
  expect([onde(1, 700), onde(2, -10), onde(2, 120), onde(2, 150), onde(3, 90), onde(3, 510)]).toEqual(["A", "B", "B", "B", "B", "C"]);
});

it("no alto da capa, antes do primeiro título, vale o que começa nela", () => {
  expect(em(1, 0)).toBe("Um");
  expect(noAtual(nos.slice(1), { pagina: pagina(1), y: 0, escala: 1 })).toBeNull();
});

it("numa página deitada, quem diz a altura é o x", () => {
  const deitados = achatar([item("A", { pagina: 1, x: 50 }), item("B", { pagina: 1, x: 400 })]);
  const onde = (y: number) => noAtual(deitados, { pagina: pagina(1, 90), y, escala: PIXELS_POR_PONTO })?.titulo;
  expect([onde(100), onde(600)]).toEqual(["A", "B"]);
});

it("fechar um nível esconde tudo o que está dentro; um sumário enorme começa fechado", () => {
  expect(aVista(nos, new Set())).toHaveLength(3);
  expect(aVista(nos, abertosNoComeco(nos))).toHaveLength(5);
  const enorme = achatar(Array.from({ length: 40 }, (_, i) => item(`${i}`, null, item("x", null))));
  expect(abertosNoComeco(enorme).size).toBe(0);
});
