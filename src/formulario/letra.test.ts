// A letra de um campo na tela tem o tamanho que a oficina põe no arquivo: os dois leem os mesmos exemplos.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { emVariasLinhas, nasCasas, numaLinha } from "./letra.ts";

interface Exemplo {
  como: "uma linha" | "várias linhas" | "casas";
  texto: string;
  largo: number;
  alto: number;
  margem: number;
  pedido: number;
  casas?: number;
  letra: number;
}
const exemplos: Exemplo[] = JSON.parse(readFileSync("testes/contratos/letra-do-campo.json", "utf8"));

it.each(exemplos)("$como: $texto ($largo × $alto, pedido $pedido)", ({ como, texto, largo, alto, margem, pedido, casas, letra }) => {
  const dentro = { largo, alto };
  const saiu =
    como === "uma linha" ? numaLinha(texto, dentro, margem, pedido)
    : como === "casas" ? nasCasas(dentro, casas!, pedido)
    : emVariasLinhas(texto, dentro, { dosLados: margem, doAlto: margem }, pedido);
  expect(saiu).toBeCloseTo(letra, 2);
});
