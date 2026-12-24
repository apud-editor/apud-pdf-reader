import { expect, it } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import type { TextoDaPagina } from "../texto/linhas.ts";
import { acharIgual, emLetras, linhaDaLetra, linhasDesde, soLetras } from "./onde.ts";

it("compara só as letras e os números, sem acento, maiúscula, hífen nem espaço", () => {
  expect(soLetras("A Água, nº 2.").letras).toBe("aaguano2");
  expect(soLetras("É já").de).toEqual([0, 2, 3]);
  // A palavra partida no fim da linha é a mesma palavra emendada.
  expect(soLetras("drena-\ngem").letras).toBe(soLetras("drenagem").letras);
});

const letras = (t: string) => soLetras(t).letras;

it("acha o mesmo trecho mesmo quando o resto da página mudou", () => {
  const naPagina = letras("Página 7. Uma horta em casa começa pela luz. Regue de manhã cedo, antes do calor.");
  const noTexto = letras("Uma horta em casa começa pela luz. (1) Regue de manhã cedo, antes do calor. O vento também conta.");
  const regue = naPagina.indexOf("regue");
  expect(noTexto.slice(acharIgual(noTexto, naPagina, regue)).startsWith("reguede")).toBe(true);
});

it("de vários iguais, fica com o que está na mesma altura", () => {
  const refrao = letras("a água sobe devagar pela terra. ");
  const texto = refrao.repeat(9);
  for (const vez of [0, 4, 8]) expect(acharIgual(texto, texto, vez * refrao.length)).toBe(vez * refrao.length);
});

it("o que não está lá, ou é curto demais para se ter certeza, não se acha", () => {
  expect(acharIgual(letras("Uma horta em casa começa pela luz."), letras("Outra coisa inteiramente diferente."), 0)).toBe(-1);
  expect(acharIgual(letras("Uma horta em casa começa pela luz."), letras("Um livro que termina com a luz"), letras("Um livro que termina com a").length)).toBe(-1);
});

const folha: Pagina = { numero: 1, largura: 600, altura: 800, giro: 0 };
const linha = (texto: string, x: number, y: number) => ({ texto, angulo: 0, de: x, ate: x + 200, baixo: y, alto: y + 10 });
const pagina = (...linhas: ReturnType<typeof linha>[]) => ({ linhas }) as unknown as TextoDaPagina;

it("as linhas vêm de cima para baixo como se veem, também na página girada", () => {
  const texto = pagina(linha("Primeira", 50, 700), linha("Segunda", 50, 600), linha("***", 50, 550), linha("Terceira", 50, 500));
  const p = emLetras(folha, texto);
  expect(p.letras).toBe("primeirasegundaterceira");
  const quais = (de: number) => linhasDesde(p, de).map((l) => p.letras.slice(l.letra, l.letra + 3));
  expect(quais(0)).toEqual(["pri", "seg", "ter"]);
  expect(quais(150)).toEqual(["seg", "ter"]);
  expect(linhaDaLetra(p, 10)!.letra).toBe(8);
  // De cabeça para baixo, a última é a que está em cima.
  const virada = emLetras({ ...folha, giro: 180 }, texto);
  expect(linhasDesde(virada, 0).map((l) => virada.letras.slice(l.letra, l.letra + 3))).toEqual(["ter", "seg", "pri"]);
});

it("em duas colunas, na mesma altura, a da esquerda vem antes", () => {
  const p = emLetras(folha, pagina(linha("direita", 320, 701), linha("esquerda", 50, 700)));
  expect(linhasDesde(p, 0).map((l) => l.esquerda)).toEqual([50, 320]);
});
