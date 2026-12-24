// A tela e a oficina partem o texto no mesmo lugar: leem os mesmos exemplos e têm a mesma tabela de larguras.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { arrumar, ENTRELINHA, LARGURAS, larguraDe, LETRA, MARGEM, partir } from "./linhas-do-texto.ts";

const ler = (caminho: string) => readFileSync(caminho, "utf8");
const oficina = ler("src-tauri/caixas/oficina/src/aparencia.rs");
const exemplos: { texto: string; largura: number; linhas: string[] }[] = JSON.parse(ler("testes/contratos/texto-na-pagina.json"));

it.each(exemplos)("$texto", ({ texto, largura, linhas }) => {
  expect(partir(texto, largura - 2 * MARGEM)).toEqual(linhas);
});

it("as medidas são as da oficina", () => {
  const tabela = /LARGURAS: \[u16; 224\] = \[([^\]]*)\]/.exec(oficina)![1]!.match(/\d+/g)!.map(Number);
  expect(LARGURAS).toEqual(tabela);
  const medida = (nome: string) => Number(new RegExp(`const ${nome}: f64 = ([\\d.]+)`).exec(oficina)![1]);
  expect([LETRA, ENTRELINHA, MARGEM]).toEqual([medida("LETRA"), medida("ENTRELINHA"), medida("MARGEM")]);
  // "ação" na Helvetica: 556 + 500 + 556 + 556 milésimos.
  expect(larguraDe("ação", 10)).toBeCloseTo(21.68);
});

it("o texto que não cabe na altura diminui em vez de ser cortado, e o que cabe não muda", () => {
  const longo = "Trocar a manta do vaso grande no sábado de manhã, antes da rega.";
  expect(arrumar(longo, 150, 4 * LETRA * ENTRELINHA + 2 * MARGEM)).toEqual({ letra: LETRA, linhas: partir(longo, 146) });
  const { letra, linhas } = arrumar(longo, 150, 40);
  expect(letra).toBeLessThan(LETRA);
  expect(linhas.length * letra * ENTRELINHA).toBeLessThanOrEqual(40 + letra * 0.4);
  expect(linhas.join(" ")).toBe(longo);
});
