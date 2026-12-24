import { expect, it } from "vitest";
import { ErroDaOficina, MOTIVOS } from "../ponte/oficina.ts";
import { ErroAoSalvar, MOTIVOS_DE_SALVAR } from "../ponte/salvar.ts";
import { porqueNaoSalvou } from "./frases.ts";

/** O que a pessoa pode fazer, dito na própria frase. */
const SAIDA = /[Tt]ente de novo|tente outra vez|Escolha outr|escolha uma pasta|Encurte|painel Anotações/;

it("todo motivo leva a uma frase inteira e a uma saída", () => {
  const erros = [...MOTIVOS.map((m) => new ErroDaOficina(m)), ...MOTIVOS_DE_SALVAR.map((m) => new ErroAoSalvar(m, "x")), new Error("?")];
  for (const e of erros) {
    const { texto } = porqueNaoSalvou(e);
    expect(texto).toMatch(/^[A-Z].*\.$/);
    expect(texto).toMatch(SAIDA);
  }
});

it("quem só preencheu um formulário não é mandado ao painel, onde os campos não estão", () => {
  const soCampos = porqueNaoSalvou(new ErroDaOficina("estragado"), true).texto;
  expect(soCampos).toMatch(/Copie o que você escreveu\.$/);
  expect(porqueNaoSalvou(new ErroDaOficina("estragado")).texto).toMatch(/no painel Anotações\.$/);
});
