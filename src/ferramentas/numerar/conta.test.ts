import { expect, it } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaTela } from "../../leitura/medidas.ts";
import { naFolha, noArquivo, queValem, textoDa, type Lugar, type Opcoes } from "./conta.ts";

const opcoes = (mais: Partial<Opcoes> = {}): Opcoes => ({ lugar: "embaixo-direita", como: "numero", comecar: 2, primeiro: 2, ...mais });
const todas = (total: number, o: Opcoes) => Array.from({ length: total }, (_, i) => textoDa(i + 1, total, o));

it("a capa fica sem número, e a conta começa onde a pessoa disse", () => {
  expect(todas(4, opcoes())).toEqual([null, "2", "3", "4"]);
  expect(todas(4, opcoes({ comecar: 3, primeiro: 1 }))).toEqual([null, null, "1", "2"]);
  expect(todas(3, opcoes({ como: "pagina", comecar: 1, primeiro: 10 }))).toEqual(["Página 10", "Página 11", "Página 12"]);
});

it("“de tantas” acaba no último número, e não no total de páginas", () => {
  expect(todas(6, opcoes({ como: "de-tantas" })).at(-1)).toBe("6 de 6");
  expect(todas(6, opcoes({ como: "de-tantas", comecar: 3, primeiro: 1 }))).toEqual([null, null, "1 de 4", "2 de 4", "3 de 4", "4 de 4"]);
});

it("um PDF de uma página começa nela", () => {
  expect(textoDa(1, 1, queValem(opcoes(), 1))).toBe("2");
});

const LUGARES: Lugar[] = ["em-cima-esquerda", "em-cima-meio", "em-cima-direita", "embaixo-esquerda", "embaixo-meio", "embaixo-direita"];
const folhas: [string, Pagina][] = [
  ["em pé", { numero: 1, largura: 595, altura: 842, giro: 0 }],
  ["girada para a direita", { numero: 2, largura: 595, altura: 842, giro: 90 }],
  ["de ponta-cabeça", { numero: 3, largura: 595, altura: 842, giro: 180 }],
  ["girada para a esquerda", { numero: 4, largura: 595, altura: 842, giro: 270 }],
  ["cortada, longe do zero", { numero: 5, largura: 300, altura: 500, giro: 90, origem: { x: 100, y: -40 } }],
  ["em outra unidade", { numero: 6, largura: 300, altura: 400, giro: 0, unidade: 2 }],
];

it.each(folhas)("o número sai no lugar em que a prévia o mostra: folha %s", (_nome, pagina) => {
  const unidade = pagina.unidade ?? 1;
  const deitada = pagina.giro % 180 !== 0;
  const [largura, altura] = (deitada ? [pagina.altura, pagina.largura] : [pagina.largura, pagina.altura]).map((x) => x * unidade) as [number, number];
  for (const lugar of LUGARES) {
    const previa = naFolha({ largura, altura }, "Página 12", lugar);
    const n = noArquivo(pagina, "Página 12", lugar);
    expect(n.pagina).toBe(pagina.numero);
    expect(n.tamanho * unidade).toBeCloseTo(previa.tamanho);
    // O começo do texto, visto na tela.
    const comeco = pontoNaTela(pagina, 1, n);
    expect([comeco.x, comeco.y].map(Math.round)).toEqual([previa.x, previa.y].map(Math.round));
    // E ele corre para a direita de quem olha: em pé, qualquer que seja o giro da folha.
    const r = (n.giro * Math.PI) / 180;
    const fim = pontoNaTela(pagina, 1, { x: n.x + Math.cos(r) * 10, y: n.y + Math.sin(r) * 10 });
    expect(fim.x - comeco.x).toBeCloseTo(10 * unidade);
    expect(fim.y - comeco.y).toBeCloseTo(0);
    // Inteiro dentro da folha.
    expect(previa.x).toBeGreaterThan(0);
    expect(previa.x + previa.largura).toBeLessThan(largura);
    expect(previa.y).toBeGreaterThan(previa.tamanho);
    expect(previa.y).toBeLessThan(altura);
  }
});
