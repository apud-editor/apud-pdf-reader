import { expect, it } from "vitest";
import type { Lado, Mudanca, TipoDaMudanca } from "../../comparar/tipos.ts";
import { deFora, emPalavras, encurtar, onde } from "./mudancas.ts";

const NADA: Lado = { texto: "", marcas: [], lugar: { pagina: 1 } };
const lado = (texto: string, pagina = 1): Lado => ({ texto, marcas: [{ pagina, quadro: { x1: 0, y1: 0, x2: 9, y2: 9 } }], lugar: { pagina } });
const mudanca = (tipo: TipoDaMudanca, antigo: Lado, novo: Lado): Mudanca => ({ tipo, antigo, novo });

it.each([
  [mudanca("trocou", lado("dez"), lado("quinze")), "dez virou quinze"],
  [mudanca("entrou", NADA, lado("não")), "Entrou: não"],
  [mudanca("saiu", lado("salvo"), NADA), "Saiu: salvo"],
  [mudanca("mudou-de-lugar", lado("19.2. Quem mudar avisa."), lado("3.3. Quem mudar avisa.")), "Mudou de lugar: 3.3. Quem mudar avisa."],
  [mudanca("numeracao", lado("21"), lado("22")), "A numeração mudou a partir daqui: 21 virou 22"],
  [mudanca("figura", lado(""), lado("")), "Uma figura mudou"],
  [mudanca("figura", NADA, lado("")), "Entrou uma figura"],
  [mudanca("figura", lado(""), NADA), "Saiu uma figura"],
])("a mudança em palavras (%#)", (m, frase) => expect(emPalavras(m)).toBe(frase));

it("diz a página uma vez quando é a mesma nos dois", () => {
  expect(onde(mudanca("trocou", lado("a", 3), lado("b", 3)))).toBe("p. 3");
  expect(onde(mudanca("trocou", lado("a", 3), lado("b", 4)))).toBe("p. 3 do antigo e p. 4 do novo");
});

it("um trecho comprido se corta entre duas palavras, e uma palavra sem fim, onde der", () => {
  expect(encurtar("curto")).toBe("curto");
  expect(encurtar("uma frase que passa", 12)).toBe("uma frase…");
  expect(encurtar("x".repeat(40), 12)).toBe(`${"x".repeat(12)}…`);
});

it("o que ficou fora: de qual dos dois, todas as páginas, e por quê", () => {
  expect(
    deFora([
      { qual: "novo", pagina: 4, motivo: "nao-abriu" },
      { qual: "antigo", pagina: 1, motivo: "imagem" },
      { qual: "antigo", pagina: 2, motivo: "imagem" },
      { qual: "antigo", pagina: 3, motivo: "imagem" },
      { qual: "antigo", pagina: 9, motivo: "imagem" },
      { qual: "novo", pagina: 7, motivo: "letras" },
    ]),
  ).toEqual(["O antigo, p. 1 a 3, 9: são imagens", "O novo, p. 4: não abriu", "O novo, p. 7: tem letras que não se leem"]);
});
