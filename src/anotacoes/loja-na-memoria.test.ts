import { expect, it, vi } from "vitest";
import exemplo from "../../testes/contratos/anotacoes.json";
import type { Anotacao, Grifo } from "../contratos/anotacoes.ts";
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
