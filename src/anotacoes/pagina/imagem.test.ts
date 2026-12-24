import { expect, it } from "vitest";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import { foraDaImagem } from "./imagem.ts";
import { grifo } from "./para-testes.ts";

const comum = { autor: "", criadaEm: "2026-12-24T10:00:00Z", mudadaEm: "2026-12-24T10:00:00Z", deFora: false };
const quadro = { x1: 0, y1: 0, x2: 10, y2: 10 };
const LIDAS: Anotacao[] = [
  grifo("grifo"),
  grifo("grifo-de-fora", { deFora: true, pagina: 2 }),
  { ...comum, tipo: "sublinhado", id: "sub", pagina: 1, quadros: [quadro], trecho: "", comentario: "" },
  { ...comum, tipo: "sublinhado", id: "riscado-de-fora", deFora: true, pagina: 1, quadros: [quadro], trecho: "", comentario: "" },
  { ...comum, tipo: "area", id: "area-de-fora", deFora: true, pagina: 1, quadro, cor: "azul", comentario: "" },
  { ...comum, tipo: "texto", id: "texto", pagina: 3, quadro, texto: "Oi" } as Anotacao,
  { ...comum, tipo: "nota", id: "nota-do-pdf", pagina: null, texto: "Do PDF todo" },
];
const fora = (lista: readonly Anotacao[]) => Object.fromEntries(foraDaImagem({ lidas: () => LIDAS, lista: () => lista, noPdfJs: (id) => (id === "sem-nome" ? undefined : `${id} R`) }));

it("saem da imagem as que a tela desenha; as outras coisas do PDF ficam nela", () => {
  expect(fora(LIDAS)).toEqual({ 1: ["grifo R", "sub R", "nota-do-pdf R"], 2: ["grifo-de-fora R"] });
});

it("a apagada sai, seja de quem for, e o texto que mudou também", () => {
  const lista = LIDAS.filter((a) => a.id !== "area-de-fora").map((a) => (a.id === "texto" ? ({ ...a, texto: "Olá" } as Anotacao) : a));
  expect(fora(lista)).toEqual({ 1: ["grifo R", "sub R", "area-de-fora R", "nota-do-pdf R"], 2: ["grifo-de-fora R"], 3: ["texto R"] });
});

it("a que nasceu agora não está na imagem: não há o que tirar", () => {
  expect(fora([...LIDAS, grifo("nova")])).toEqual(fora(LIDAS));
});
