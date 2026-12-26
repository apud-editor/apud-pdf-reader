import { expect, it } from "vitest";
import type { Anotacao, Nota } from "../contratos/anotacoes.ts";
import { comONome, conversasDe, emVoz, quemEscreveu } from "./conversas.ts";
import { grifo } from "./pagina/para-testes.ts";

const nota = (id: string, dia: number, respondeA?: string, mais: Partial<Nota> = {}): Nota => ({
  tipo: "nota", id, autor: "Ana Prado", criadaEm: `2026-12-0${dia}T10:00:00Z`, mudadaEm: `2026-12-0${dia}T10:00:00Z`, deFora: true, pagina: 1, texto: id, ...(respondeA !== undefined && { respondeA }), ...mais,
});
const ids = (l: readonly Anotacao[]) => l.map((a) => a.id);

it("as respostas ficam com quem começou a conversa, da mais antiga para a mais nova", () => {
  const lista = [nota("nova", 5, "g"), grifo("g"), nota("solta", 1), nota("velha", 3, "g")];
  const c = conversasDe(lista);
  expect([ids(c.comecam), ids(c.respostas("g")), ids(c.respostas("solta"))]).toEqual([["g", "solta"], ["velha", "nova"], []]);
  expect([c.comeco("nova")?.id, c.comeco("g"), c.comeco("solta")]).toEqual(["g", null, null]);
});

it("resposta de resposta é da mesma conversa; a que perdeu a primeira e a volta sem fim são notas soltas", () => {
  const lista = [grifo("g"), nota("a", 2, "g"), nota("b", 3, "a"), nota("c", 4, "b"), nota("orfa", 5, "apagada"), nota("x", 6, "y"), nota("y", 7, "x"), nota("z", 8, "z"), nota("fora", 9, "x")];
  const c = conversasDe(lista);
  expect(ids(c.respostas("g"))).toEqual(["a", "b", "c"]);
  // A volta não tem primeira: nenhuma das que chegam nela some.
  expect(ids(c.comecam)).toEqual(["g", "orfa", "x", "y", "z", "fora"]);
});

it("num trecho que atravessa páginas, a resposta a uma das partes é do trecho inteiro", () => {
  const lista = [grifo("t~1"), grifo("t~2", { pagina: 2 }), nota("depois", 4, "t~1"), nota("antes", 2, "t~2"), grifo("de fora~1", { deFora: true })];
  const c = conversasDe(lista);
  for (const parte of [lista[0]!, lista[1]!]) expect(ids(c.doTrecho(parte))).toEqual(["antes", "depois"]);
  expect(c.doTrecho(lista[4]!)).toEqual([]);
});

it("sem respostas é a própria lista, e a conversa em que nada mudou é a mesma: a tela não se redesenha", () => {
  const semNenhuma = [grifo("g"), nota("n", 1)];
  expect(conversasDe(semNenhuma).comecam).toBe(semNenhuma);
  const lista = [grifo("g"), nota("a", 1, "g"), nota("b", 2, "g")];
  const antes = conversasDe(lista).respostas("g");
  expect(conversasDe([...lista, grifo("outro")]).respostas("g")).toBe(antes);
  expect(conversasDe(lista.slice(0, 2)).respostas("g")).toHaveLength(1);
});

it("o nome de quem escreveu, na tela, na voz e ao copiar", () => {
  const [ana, ninguem] = [nota("Regue cedo.", 1), nota("Caco também serve.", 1, "g", { autor: " " })];
  expect([ana, ninguem].map(quemEscreveu)).toEqual(["Ana Prado", "Sem nome"]);
  expect([ana, ninguem].map(emVoz)).toEqual(["Resposta de Ana Prado: Regue cedo.", "Resposta sem nome: Caco também serve."]);
  expect([ana, ninguem].map(comONome)).toEqual(["Ana Prado: Regue cedo.", "Sem nome: Caco também serve."]);
});
