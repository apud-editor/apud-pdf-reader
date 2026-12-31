import { expect, it } from "vitest";
import type { CampoGuardado } from "../conversor/ler/index.ts";
import { escrita } from "../conversor/para-testes.ts";
import { comOsCampos } from "./campos.ts";

const caixa = { x1: 100, y1: 90, x2: 300, y2: 180 };
const campo = (valores: string[], opcoes: string[] = []): CampoGuardado => ({ caixa, valores, opcoes });
/** O que se lê no campo, com o rótulo de fora. */
const lido = (desenho: string[], c: CampoGuardado) => {
  const textos = [escrita("Número", 100, 80), ...desenho.map((t, i) => escrita(t, 104, 104 + i * 14))];
  const saida = comOsCampos(textos, [c]);
  expect(saida[0]).toBe(textos[0]);
  return saida.slice(1).map((p) => p.texto);
};

it.each([
  ["o desenho diz o valor: nada muda", ["0147/2026"], ["0147/2026"], ["0147/2026"]],
  ["o desenho é antigo: os dois contam", ["0147/2026"], ["0148/2026"], ["0147/2026", "0148/2026"]],
  ["um número que é o começo do outro não é o mesmo", ["100"], ["10"], ["100", "10"]],
  ["sem desenho, vale o valor", [], ["Itajaí"], ["Itajaí"]],
  ["o que já estava impresso dentro do campo não esconde o valor", ["R$"], ["250,00"], ["R$", "250,00"]],
  ["um texto em várias linhas", ["Rua das", "Amoreiras, 210"], ["Rua das Amoreiras, 210"], ["Rua das", "Amoreiras, 210"]],
  ["uma letra em cada casa", ["8", "8", "0"], ["880"], ["8", "8", "0"]],
  ["campo vazio", [], [], []],
])("%s", (_, desenho, valores, sai) => expect(lido(desenho, campo(valores))).toEqual(sai));

const DIAS = ["Segunda", "Terça", "Quarta"];
it.each([
  ["com todas à vista, só a escolhida está escrita", DIAS, ["Terça"], ["Terça"]],
  ["desenhada só a escolhida, dá no mesmo", ["Terça"], ["Terça"], ["Terça"]],
  ["duas escolhidas", DIAS, ["Segunda", "Quarta"], ["Segunda Quarta"]],
  ["nenhuma escolhida", DIAS, [], []],
  ["o desenho diz uma, e o valor, outra: as duas contam", ["Quarta"], ["Terça"], ["Quarta", "Terça"]],
])("lista: %s", (_, desenho, valores, sai) => expect(lido(desenho, campo(valores, DIAS))).toEqual(sai));

it("o valor fica dentro do campo, para a marca cair nele", () => {
  const [p] = comOsCampos([], [campo(["um valor bem comprido que não caberia no campo de jeito nenhum, nem com letra pequena"])]);
  expect([p!.xs[0]! >= caixa.x1, p!.xs.at(-1)! <= caixa.x2 + 0.01, p!.base > caixa.y1 && p!.base < caixa.y2]).toEqual([true, true, true]);
});
