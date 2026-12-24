import { expect, it, vi } from "vitest";
import exemplo from "../../testes/contratos/anotacoes.json";
import type { Anotacao, Grifo } from "../contratos/anotacoes.ts";
import { campo } from "../formulario/para-testes.ts";
import { LojaNaMemoria } from "./loja-na-memoria.ts";

const nova = () => new LojaNaMemoria(exemplo as Anotacao[]);
const ids = (l: LojaNaMemoria) => l.lista().map((a) => a.id);

it("apagar, desfazer e refazer voltam exatamente ao que era", () => {
  const l = nova();
  const antes = l.lista();
  l.apagar("a4");
  expect(ids(l)).not.toContain("a4");
  l.desfazer();
  expect(l.lista()).toEqual(antes);
  l.refazer();
  expect(ids(l)).not.toContain("a4");
});

it("uma mudança nova depois de desfazer apaga o que havia para refazer", () => {
  const l = nova();
  l.apagar("a4");
  l.desfazer();
  l.apagar("a1");
  l.refazer();
  expect(ids(l)).toEqual(["a2", "a3", "a4", "a5", "a6"]);
});

it("esvaziar o comentário de um trecho sem cor tira a anotação, e desfazer a traz de volta", () => {
  const l = nova();
  const a = l.lista().find((x) => x.id === "a2") as Grifo;
  l.mudar({ ...a, comentario: "" });
  expect(ids(l)).not.toContain("a2");
  l.desfazer();
  expect(l.lista().find((x) => x.id === "a2")).toEqual(a);
});

it("recusa um código repetido e ignora o que não existe", () => {
  const l = nova();
  expect(() => l.criar(l.lista()[0]!)).toThrow();
  l.apagar("nao-existe");
  expect(l.podeDesfazer()).toBe(false);
});

it("avisa quem ouve, e para quando a pessoa sai", () => {
  const l = nova();
  const aviso = vi.fn();
  const parar = l.ouvir(aviso);
  l.apagar("a1");
  parar();
  l.apagar("a2");
  expect(aviso).toHaveBeenCalledTimes(1);
});

it("juntar: tudo vira um passo só do desfazer, e avisa uma vez", () => {
  const l = nova();
  const antes = l.lista();
  const aviso = vi.fn();
  l.ouvir(aviso);
  l.juntar(() => {
    l.apagar("a1");
    l.apagar("a2");
  });
  expect(aviso).toHaveBeenCalledTimes(1);
  l.desfazer();
  expect(l.lista()).toEqual(antes);
  l.refazer();
  expect(ids(l)).toEqual(["a3", "a4", "a5", "a6"]);
});

it("juntar com a mesma chave continua o passo; outra chave, ou outra mudança no meio, começa um novo", () => {
  const l = nova();
  const escreve = (comentario: string, chave: string) => l.juntar(() => l.mudar({ ...(l.lista().find((x) => x.id === "a2") as Grifo), comentario }), chave);
  const comentario = () => (l.lista().find((x) => x.id === "a2") as Grifo).comentario;
  const antes = comentario();
  for (const letras of ["P", "Pe", "Per"]) escreve(letras, "a2 1");
  escreve("Outra vez", "a2 2");
  l.desfazer();
  expect(comentario()).toBe("Per");
  l.desfazer();
  expect(comentario()).toBe(antes);
  escreve("Um", "a2 3");
  l.apagar("a4");
  escreve("Dois", "a2 3");
  l.desfazer();
  expect(comentario()).toBe("Um");
});

it("juntar que não muda nada, ou que volta ao que era, não deixa passo para desfazer", () => {
  const l = nova();
  l.juntar(() => {});
  const nota = { ...l.lista()[0]!, id: "nova" };
  l.juntar(() => l.criar(nota), "n");
  l.juntar(() => l.apagar("nova"), "n");
  expect(l.podeDesfazer()).toBe(false);
});

const comCampos = () => new LojaNaMemoria(exemplo as Anotacao[], [campo("nome"), campo("cidade", { valor: ["Itajaí"] })]);
const valores = (l: LojaNaMemoria) => l.campos().map((c) => c.valor.join());

it("os campos e as anotações se desfazem na ordem em que foram feitos", () => {
  const l = comCampos();
  l.preencher("nome", ["Ana"]);
  l.apagar("a4");
  l.preencher("cidade", []);
  const vistas: unknown[] = [];
  while (l.podeDesfazer()) {
    l.desfazer();
    vistas.push([valores(l), ids(l).includes("a4")]);
  }
  expect(vistas).toEqual([[["Ana", "Itajaí"], false], [["Ana", "Itajaí"], true], [["", "Itajaí"], true]]);
  for (let i = 0; i < 3; i++) l.refazer();
  expect([valores(l), ids(l).includes("a4")]).toEqual([["Ana", ""], false]);
});

it("escrever num campo é um passo só, e escrever e apagar não é passo nenhum", () => {
  const l = comCampos();
  for (const t of ["A", "An", "Ana"]) l.preencher("nome", [t], "nome 1");
  l.preencher("nome", ["Ana Lúcia"], "nome 2");
  l.desfazer();
  expect(valores(l)[0]).toBe("Ana");
  l.desfazer();
  expect([valores(l)[0], l.podeDesfazer()]).toEqual(["", false]);
  l.preencher("cidade", ["Itaja"], "cidade 3");
  l.preencher("cidade", ["Itajaí"], "cidade 3");
  expect(l.podeDesfazer()).toBe(false);
});

it("mudar um campo não troca a lista das anotações, nem o contrário; o mesmo valor não é mudança", () => {
  const l = comCampos();
  const [lista, campos] = [l.lista(), l.campos()];
  const avisou = vi.fn();
  l.ouvir(avisou);
  l.preencher("cidade", ["Itajaí"]);
  l.preencher("não existe", ["x"]);
  expect([avisou.mock.calls.length, l.podeDesfazer(), l.campos() === campos]).toEqual([0, false, true]);
  l.preencher("nome", ["Ana"]);
  expect(l.lista()).toBe(lista);
  const depois = l.campos();
  l.apagar("a4");
  expect(l.campos()).toBe(depois);
});
