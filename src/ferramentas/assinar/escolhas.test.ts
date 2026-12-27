import { expect, it } from "vitest";
import { comOutras, COMECO, daPagina, DAS_OUTRAS, desfazer, levar, marcarAsOutras, por, refazer, temAlguma, tirar, trocarNasOutras, type Escolhas, type NasPaginas } from "./escolhas.ts";
import type { Imagem, Qual } from "./imagem.ts";

const A4 = { largura: 595, altura: 842 };
const imagem = (vermelho: number): Imagem => ({ cor: [vermelho, 0, 0], largura: 300, altura: 100, alfa: new Uint8Array(1) });
const [assinatura, rubrica] = [imagem(1), imagem(2)];
const caixa = { left: 200, top: 400, width: 150, height: 50 };
const nada = COMECO.nasPaginas;
const pondo = (em: NasPaginas, pagina: number, qual: Qual = "assinatura") => por(em, { qual, imagem: qual === "rubrica" ? rubrica : assinatura, pagina, caixa }, A4).nasPaginas;
const quem = (em: NasPaginas, pagina: number) => daPagina(em, pagina, A4).map((p) => p.qual);

it("a rubrica vai nas páginas em que a pessoa não pôs nada", () => {
  const em = marcarAsOutras(pondo(nada, 3), rubrica);
  expect([1, 2, 3].map((n) => quem(em, n))).toEqual([["rubrica"], ["rubrica"], ["assinatura"]]);
  // Pôr uma assinatura numa página tira a rubrica dela; tirar a assinatura traz de volta.
  const mais = pondo(em, 1);
  expect(quem(mais, 1)).toEqual(["assinatura"]);
  expect(quem(tirar(mais, mais.postas.at(-1)!.id, 1), 1)).toEqual(["rubrica"]);
  expect([temAlguma(em, [1, 2, 3]), temAlguma(nada, [1, 2, 3]), temAlguma(pondo(nada, 3), [1, 2])]).toEqual([true, false, false]);
});

it("levar uma muda o lugar de todas; tirar tira só a daquela página", () => {
  const em = marcarAsOutras(nada, rubrica);
  const onde = { left: 20, top: 30, width: 90, height: 30 };
  const levada = levar(em, DAS_OUTRAS, onde, A4);
  expect([1, 2].map((n) => daPagina(levada, n, A4)[0]!.caixa)).toEqual([onde, onde]);
  const sem = tirar(levada, DAS_OUTRAS, 2);
  expect([1, 2, 3].map((n) => quem(sem, n).length)).toEqual([1, 0, 1]);
  // Marcar de novo começa do zero.
  expect(quem(marcarAsOutras(marcarAsOutras(sem, null), rubrica), 2)).toEqual(["rubrica"]);
});

it("a rubrica nova troca a das outras páginas, e o que foi posto à mão fica", () => {
  const nova = imagem(9);
  const em = trocarNasOutras(marcarAsOutras(pondo(nada, 1, "rubrica"), rubrica), nova);
  expect([1, 2].map((n) => daPagina(em, n, A4)[0]!.imagem)).toEqual([rubrica, nova]);
  expect(trocarNasOutras(nada, nova)).toBe(nada);
});

it("a nova não cobre a que já está lá: vai para logo embaixo e, sem espaço, para o lado", () => {
  const duas = pondo(pondo(nada, 1), 1, "rubrica");
  expect(duas.postas.map((p) => p.caixa.top)).toEqual([400, 462]);
  expect(pondo(duas, 2).postas.at(-1)!.caixa).toEqual(caixa);
  const noPe = { ...caixa, top: 780 };
  const pe = (em: NasPaginas) => por(em, { qual: "assinatura", imagem: assinatura, pagina: 1, caixa: noPe }, A4).nasPaginas;
  expect(pe(pe(nada)).postas.map((p) => [p.caixa.left, p.caixa.top])).toEqual([
    [200, 780],
    [212, 792],
  ]);
});

it("desfazer e refazer; levar com as setas se desfaz de uma vez", () => {
  let e: Escolhas = COMECO;
  const faz = (novas: NasPaginas, mexendo?: string) => (e = { ...e, ...comOutras(e, novas, mexendo) });
  faz(pondo(nada, 1));
  for (const left of [210, 220, 230]) faz(levar(e.nasPaginas, 1, { ...caixa, left }, A4), "levar 1");
  expect(e.nasPaginas.postas[0]!.caixa.left).toBe(230);
  e = { ...e, ...desfazer(e) };
  expect(e.nasPaginas.postas[0]!.caixa.left).toBe(200);
  e = { ...e, ...desfazer(e) };
  expect([e.nasPaginas, desfazer(e)]).toEqual([nada, {}]);
  e = { ...e, ...refazer(e) };
  e = { ...e, ...refazer(e) };
  expect([e.nasPaginas.postas[0]!.caixa.left, refazer(e)]).toEqual([230, {}]);
  // Fazer outra coisa depois de desfazer larga o que se podia refazer.
  e = { ...e, ...desfazer(e) };
  faz(tirar(e.nasPaginas, 1, 1));
  expect(refazer(e)).toEqual({});
  expect(comOutras(e, e.nasPaginas)).toEqual({});
});
