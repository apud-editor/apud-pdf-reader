import { expect, it } from "vitest";
import exemplo from "../../../testes/contratos/anotacoes.json";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { ItemDoSumario, PdfAberto } from "../../contratos/pdf.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { contar, filtroDe, filtroQueVale, queAparecem } from "./filtro.ts";
import { capituloDa, capitulosDe, porPagina, queAparecemEmOrdem } from "./paginas.ts";

const lista = exemplo as Anotacao[];
const item = (titulo: string, pagina: number, filhos: ItemDoSumario[] = []): ItemDoSumario => ({ titulo, lugar: { pagina }, filhos }) as ItemDoSumario;
const leitura = () => ({ pdf: { sumario: async () => [item("Antes de plantar", 2), item("O vaso", 3)], pagina: async () => Promise.reject(new Error("não abriu")), texto: async () => [] } as unknown as PdfAberto, anotacoes: new LojaNaMemoria(lista) });

it("o menu do filtro só tem o que existe, com quantas há", () => {
  expect(contar(lista)).toEqual({
    todas: 6,
    cores: [{ filtro: "lilas", quantas: 1 }, { filtro: "verde", quantas: 1 }],
    jeitos: [{ filtro: "sublinhado", quantas: 1 }, { filtro: "comentadas", quantas: 3 }, { filtro: "escrevi", quantas: 2 }],
  });
});

it("o que está aparecendo segue o filtro, e um filtro que ficou vazio volta a mostrar todas", () => {
  const l = leitura();
  filtroDe(l).mudar(() => "verde");
  expect(queAparecem(l).map((a) => a.id)).toEqual(["a1"]);
  l.anotacoes.apagar("a1");
  expect(filtroQueVale(l.anotacoes.lista(), "verde")).toBe("todas");
  expect(queAparecem(l)).toHaveLength(5);
});

it("agrupa por página, com 'Sobre o PDF' primeiro", () => {
  expect(porPagina(lista).map((g) => [g.pagina, g.anotacoes.length])).toEqual([[null, 1], [2, 3], [3, 1], [6, 1]]);
});

it("o capítulo é o que começa na página ou o que vinha de antes; antes do primeiro, nenhum", () => {
  const c = capitulosDe([item("Um", 2, [item("Um ponto um", 3)]), item("Dois", 5)]);
  expect([1, 2, 4, 5, 9].map((p) => capituloDa(c, p))).toEqual([null, "Um", "Um", "Dois", "Dois"]);
});

it("quando o sumário inteiro está dentro do nome do livro, valem os capítulos de dentro", () => {
  expect(capitulosDe([item("O livro", 1, [item("Um", 2), item("Dois", 5)])]).map((c) => c.titulo)).toEqual(["Um", "Dois"]);
});

it("para exportar: só o que aparece, em ordem, com o capítulo, mesmo de uma página que não abriu", async () => {
  const l = leitura();
  filtroDe(l).mudar(() => "comentadas");
  const partes = await queAparecemEmOrdem(l);
  expect(partes.map((p) => [p.capitulo, p.pagina, p.anotacoes.map((x) => x.anotacao.id)])).toEqual([["Antes de plantar", 2, ["a1", "a2"]], ["O vaso", 3, ["a4"]]]);
});
