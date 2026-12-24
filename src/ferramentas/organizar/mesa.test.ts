import { expect, it } from "vitest";
import { Mesa, montagemDe } from "./mesa.ts";

const horta = { caminho: "horta.pdf", nome: "Horta.pdf", total: 6 };
const contrato = { caminho: "contrato.pdf", nome: "Contrato.pdf", senha: "abc", total: 2 };
const ordem = (m: Mesa) => m.estado.folhas.map((f) => `${f.fonte.nome[0]}${f.numero}`).join(" ");
const ids = (m: Mesa, ...lugares: number[]) => new Set(lugares.map((n) => m.estado.folhas[n - 1]!.id));

it("leva as escolhidas juntas, na ordem em que estão, para o lado de outra", () => {
  const m = new Mesa(horta);
  m.mover(ids(m, 5, 2), m.estado.folhas[0]!.id, "antes");
  expect(ordem(m)).toBe("H2 H5 H1 H3 H4 H6");
  m.mover(ids(m, 1), m.estado.folhas[5]!.id, "depois");
  expect(ordem(m)).toBe("H5 H1 H3 H4 H6 H2");
  // Para cima de si mesma, nada muda, e não há o que desfazer.
  const antes = m.estado;
  m.mover(ids(m, 2, 3), m.estado.folhas[1]!.id, "depois");
  m.mover(ids(m, 2), m.estado.folhas[0]!.id, "depois");
  expect(m.estado).toBe(antes);
});

it("anda pelo teclado, e para nas pontas", () => {
  const m = new Mesa(horta);
  const segunda = ids(m, 2);
  m.andar(segunda, 1);
  expect(ordem(m)).toBe("H1 H3 H2 H4 H5 H6");
  m.andar(segunda, -4);
  expect(ordem(m)).toBe("H2 H1 H3 H4 H5 H6");
  m.andar(segunda, -1);
  expect(m.estado.antes).toHaveLength(2);
  // Separadas, elas se juntam ao andar.
  m.andar(ids(m, 2, 4), 1);
  expect(ordem(m)).toBe("H2 H3 H5 H1 H4 H6");
});

it("desfaz passo a passo, e no fim não há nada por salvar", () => {
  const m = new Mesa(horta);
  expect(m.mudou()).toBe(false);
  m.alternar(m.estado.folhas[0]!.id);
  expect(m.mudou()).toBe(false);
  m.girar();
  m.apagar(ids(m, 2, 3));
  m.juntar(contrato);
  expect(ordem(m)).toBe("H1 H4 H5 H6 C1 C2");
  m.desfazer();
  m.desfazer();
  expect(ordem(m)).toBe("H1 H2 H3 H4 H5 H6");
  expect(m.estado.folhas[0]!.giro).toBe(90);
  m.desfazer();
  expect(m.mudou()).toBe(false);
  m.desfazer();
  expect(m.estado.escolhidas.size).toBe(1);
});

it("apagar tira das escolhidas, e enquanto salva nada muda", () => {
  const m = new Mesa(horta);
  m.escolherAte(m.estado.folhas[3]!.id, m.estado.folhas[1]!.id);
  expect(m.estado.escolhidas.size).toBe(3);
  m.apagar(ids(m, 2));
  expect(m.estado.escolhidas.size).toBe(2);
  m.salvando(true);
  const antes = ordem(m);
  m.apagar();
  m.girar();
  m.desfazer();
  expect(ordem(m)).toBe(antes);
});

it("o pedido: o que se abriu é o principal, o outro ganha um item no sumário", () => {
  const m = new Mesa(horta);
  m.juntar(contrato);
  m.apagar(ids(m, 2, 3, 4, 5, 6));
  for (let i = 0; i < 5; i++) m.girar(ids(m, 1));
  expect(montagemDe(m.estado.fontes, m.estado.folhas, true)).toEqual({
    fontes: [
      { caminho: "horta.pdf", senha: "", total: 6, anexos: true },
      { caminho: "contrato.pdf", senha: "abc", total: 2, anexos: true, titulo: "Contrato" },
    ],
    paginas: [
      { fonte: 0, numero: 1, giro: 90 },
      { fonte: 1, numero: 1, giro: 0 },
      { fonte: 1, numero: 2, giro: 0 },
    ],
  });
});

it("o PDF sem nenhuma página no novo fica de fora, e o que sobrou sozinho é o principal", () => {
  const m = new Mesa(horta);
  m.juntar(contrato);
  const so = m.estado.folhas.filter((f) => f.fonte === contrato);
  expect(montagemDe(m.estado.fontes, so, false)).toEqual({
    fontes: [{ caminho: "contrato.pdf", senha: "abc", total: 2, anexos: false }],
    paginas: [1, 2].map((numero) => ({ fonte: 0, numero, giro: 0 })),
  });
});

it("o mesmo PDF pode entrar duas vezes", () => {
  const m = new Mesa(contrato);
  m.juntar({ ...contrato });
  expect(montagemDe(m.estado.fontes, m.estado.folhas, true).paginas.map((p) => p.fonte)).toEqual([0, 0, 1, 1]);
});
