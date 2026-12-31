import { expect, it } from "vitest";
import type { Consertado, Falta } from "../../ponte/consertar.ts";
import { aMostrar, oQueE, resumo, valeConferir } from "./frases.ts";

const falta = (pagina: number, oque: Partial<Falta> = {}): Falta => ({ pagina, emBranco: false, pedaco: false, figura: false, letra: false, ...oque });
const conserto = (mais: Partial<Consertado> = {}): Consertado => ({ paginas: 12, faltas: [], semLugar: 0, incerta: false, ultimaMudanca: false, semOrdem: false, colados: 1, sumario: false, assinado: false, ...mais });
/** O espaço que não quebra a linha é um espaço para quem lê. */
const dito = (mais?: Partial<Consertado>) => resumo(conserto(mais)).replaceAll("\u00a0", " ");
const lista = (mais: Partial<Consertado>, comAnotacoes = true) =>
  valeConferir(conserto(mais), comAnotacoes).map(({ texto, pagina, paginas = pagina === undefined ? undefined : [pagina] }) => (paginas ? `${texto}: ${paginas}` : texto));
const branco = { emBranco: true, pedaco: true };

it("em cima vai o que interessa: quantas voltaram, e o que houve com as outras", () => {
  expect(dito()).toBe("As 12 páginas foram recuperadas.");
  expect(dito({ faltas: [falta(4, branco)] })).toBe("11 de 12 páginas foram recuperadas. A 4 ficou em branco.");
  expect(dito({ faltas: [falta(4, branco), falta(7, branco)] })).toBe("10 de 12 páginas foram recuperadas. As 4 e 7 ficaram em branco.");
  expect(dito({ faltas: [falta(5, { pedaco: true })] })).toBe("11 de 12 páginas foram recuperadas. A 5 não veio inteira.");
  expect(dito({ faltas: [falta(2, { figura: true }), falta(4, branco), falta(9)] })).toBe("9 de 12 páginas foram recuperadas. A 4 ficou em branco. As 2 e 9 não vieram inteiras.");
  expect(dito({ faltas: [1, 2, 3, 4].map((n) => falta(n, branco)) })).toBe("8 de 12 páginas foram recuperadas. 4 ficaram em branco.");
  expect(dito({ paginas: 2, faltas: [falta(2, branco)] })).toBe("1 de 2 páginas foi recuperada. A 2 ficou em branco.");
  expect(dito({ paginas: 2, faltas: [falta(1, { pedaco: true }), falta(2, branco)] })).toBe("Nenhuma das 2 páginas veio inteira. A 2 ficou em branco.");
});

it("a que só trocou de letra está recuperada, e isso se diz", () => {
  expect(dito({ faltas: [falta(3, { letra: true })] })).toBe("As 12 páginas foram recuperadas. A 3 ficou com outra letra.");
  expect(dito({ paginas: 2, faltas: [falta(1, { letra: true }), falta(2, { letra: true })] })).toBe("As 2 páginas foram recuperadas, com outra letra.");
  expect(dito({ faltas: [falta(3, { letra: true, pedaco: true })] })).toBe("11 de 12 páginas foram recuperadas. A 3 não veio inteira.");
});

it("não diz que são todas quando faltam páginas, ou quando não se sabe quantas havia", () => {
  expect(dito({ semLugar: 1 })).toBe("12 de 13 páginas foram recuperadas. 1 se perdeu.");
  expect(dito({ semLugar: 3, faltas: [falta(1, branco)] })).toBe("11 de 15 páginas foram recuperadas. A 1 ficou em branco. 3 se perderam.");
  expect(dito({ incerta: true })).toBe("12 páginas foram recuperadas.");
  expect(dito({ paginas: 1, incerta: true })).toBe("1 página foi recuperada.");
  expect(dito({ ultimaMudanca: true })).toBe("12 páginas foram recuperadas.");
  expect(dito({ incerta: true, faltas: [falta(4, branco)] })).toBe("11 páginas foram recuperadas. A 4 ficou em branco.");
});

it("com uma página só, não há número a dizer", () => {
  expect(dito({ paginas: 1 })).toBe("A página foi recuperada.");
  expect(dito({ paginas: 1, faltas: [falta(1, { figura: true })] })).toBe("A página não veio inteira.");
  expect(dito({ paginas: 1, faltas: [falta(1, { letra: true })] })).toBe("A página foi recuperada, com outra letra.");
});

it("toda página que não saiu inteira está na lista, mesmo sem se saber o que houve com ela", () => {
  const faltas = [falta(1), falta(2, branco), falta(3, { pedaco: true, letra: true }), falta(4, { figura: true }), falta(5, { letra: true }), falta(6, branco)];
  expect(lista({ faltas })).toEqual(["Ficaram em branco: 2,6", "Falta um pedaço: 3", "Uma figura não veio inteira: 4", "A letra pode ter mudado: 3,5", "Pode faltar alguma coisa: 1"]);
});

it("e o que não é de uma página também", () => {
  expect(lista({})).toEqual([]);
  expect(lista({ semLugar: 2, incerta: true, ultimaMudanca: true, semOrdem: true, colados: 2, sumario: true })).toEqual([
    "2 páginas se perderam, e não dá para saber onde elas ficavam",
    "Pode haver mais páginas perdidas: o arquivo não diz quantas eram",
    "A última mudança feita no arquivo pode ter se perdido",
    "A ordem das páginas se perdeu, e pode ser outra",
    "O sumário não veio inteiro",
    "Havia 2 PDFs neste arquivo. As páginas de um vêm depois das do outro",
  ]);
  expect(lista({ assinado: true })).toHaveLength(1);
  expect(lista({}, false)).toHaveLength(1);
});

it("a página que se mostra no fim é a primeira que tem alguma coisa", () => {
  expect(aMostrar(conserto())).toBe(1);
  expect(aMostrar(conserto({ faltas: [falta(1, branco), falta(2, branco), falta(3, { pedaco: true })] }))).toBe(3);
  expect(aMostrar(conserto({ paginas: 1, faltas: [falta(1, branco)] }))).toBe(1);
});

it("diz o que é o arquivo que não é um PDF", () => {
  expect(oQueE("pagina-da-internet")).toBe("Isto não é um PDF: é uma página da internet. Baixe o arquivo de novo.");
  expect(oQueE("vazio")).toBe("O arquivo está vazio. Baixe ou copie de novo.");
  expect(oQueE("word")).toBe("Isto não é um PDF: é um arquivo do Word com o nome trocado.");
  expect(oQueE("outro")).toBe("Isto não é um PDF.");
});
