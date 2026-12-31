import { expect, it } from "vitest";
import type { Lado, MotivoDeFora, Mudanca, TipoDaMudanca } from "../../comparar/tipos.ts";
import { deFora, emPalavras, encurtar, onde } from "./mudancas.ts";

const NADA: Lado = { texto: "", marcas: [], lugar: { pagina: 1 } };
const lado = (texto: string, pagina = 1): Lado => ({ texto, marcas: [{ pagina, quadro: { x1: 0, y1: 0, x2: 9, y2: 9 } }], lugar: { pagina } });
const mudanca = (tipo: TipoDaMudanca, antigo: Lado, novo: Lado): Mudanca => ({ tipo, antigo, novo });

it.each([
  [mudanca("trocou", lado("dez"), lado("quinze")), "dez virou quinze"],
  [mudanca("entrou", NADA, lado("não")), "Entrou: não"],
  [mudanca("saiu", lado("salvo"), NADA), "Saiu: salvo"],
  [mudanca("mudou-de-lugar", lado("19.2. Quem mudar avisa."), lado("3.3. Quem mudar avisa.")), "Mudou de lugar: 3.3. Quem mudar avisa."],
  [mudanca("numeracao", lado("21"), lado("22")), "A numeração mudou a partir daqui: 21 virou 22 (o texto é o mesmo)"],
  [mudanca("figura", lado(""), lado("")), "Uma figura mudou"],
  [mudanca("figura", NADA, lado("")), "Entrou uma figura"],
  [mudanca("figura", lado(""), NADA), "Saiu uma figura"],
  [mudanca("mudou-de-coluna", lado("450,00"), lado("450,00")), "Mudou de coluna: 450,00"],
  [mudanca("link", lado("https://a.example/pagar"), lado("https://a.example/pague")), "O link mudou: https://a.example/pagar virou https://a.example/pague"],
  [{ ...mudanca("riscado", lado("A multa"), lado("A multa")), em: "antigo" as const }, "Está riscado no antigo: A multa"],
  [{ ...mudanca("coberto", lado("A multa"), lado("A multa")), em: "novo" as const }, "Não se vê no novo: A multa"],
  [mudanca("sinal", lado("Mensal"), lado("Mensal")), "Mudou uma marca ao lado de: Mensal"],
  [{ ...mudanca("aparencia", lado("3.500"), lado("3.500")), duvida: "desenho" as const }, "Não se vê igual nos dois: 3.500. As letras são as mesmas. O desenho não é o mesmo. Olhe nas duas páginas."],
  [{ ...mudanca("aparencia", lado(""), lado("")), duvida: "desenho" as const }, "Um pedaço da página não se vê igual nos dois. O desenho não é o mesmo. Olhe nas duas páginas."],
  [{ ...mudanca("em-branco", NADA, NADA), em: "novo" as const }, "Entrou uma página em branco"],
  [{ ...mudanca("em-branco", NADA, NADA), em: "antigo" as const }, "Saiu uma página em branco"],
  [{ ...mudanca("figura", lado(""), lado("")), duvida: "figura" as const }, "Uma figura mudou. Pode ser a mesma, salva de outro jeito."],
  [{ ...mudanca("saiu", lado("A rega"), NADA), duvida: "ao-lado" as const }, "Saiu: A rega. Pode estar na página que não se leu."],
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
      { qual: "novo", pagina: 8, motivo: "so-palavras" },
      { qual: "novo", pagina: 9, motivo: "so-palavras" },
    ], [12, 12]),
  ).toEqual(["O antigo, p. 1 a 3 e 9: são imagens, e o texto não foi lido", "O novo, p. 4: não abriu", "O novo, p. 8 e 9: têm outra letra ou outro arranjo, e só as palavras foram comparadas", "O novo, p. 7: tem letras que o programa não consegue ler"]);
});

it("quando são todas as páginas, diz do PDF inteiro", () => {
  const todas = (motivo: MotivoDeFora) => [1, 2].map((pagina) => ({ qual: "novo" as const, pagina, motivo }));
  expect(deFora(todas("reconhecida"), [3, 2])).toEqual(["O novo é escaneado, e alguma palavra pode ter sido lida errado"]);
  expect(deFora(todas("em-parte"), [3, 2])).toEqual(["O novo é escaneado, e só uma parte do texto foi lida"]);
  expect(deFora(todas("pela-metade"), [2, 3])).toEqual(["O novo, p. 1 e 2: só abriram em parte"]);
});
