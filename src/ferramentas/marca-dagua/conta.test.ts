import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { naFolha, noArquivo, type Posicao, type Tipo } from "./conta.ts";

interface Exemplo {
  nome: string;
  folha: Omit<Pagina, "numero">;
  tipo: Tipo;
  razao: number;
  posicao: Posicao;
  previa: { largura: number; altura: number; graus: number };
  conta: number[];
}
// Os mesmos exemplos passam pela oficina, que desenha e confere o lugar (src-tauri/caixas/oficina/tests/montar.rs).
const exemplos = JSON.parse(readFileSync("testes/contratos/marca-dagua.json", "utf8")) as Exemplo[];
const perto = (n: number) => expect.closeTo(n, 2) as number;

it.each(exemplos.map((e) => [e.nome, e] as const))("o lugar na prévia e no arquivo: folha %s", (_, { folha, tipo, razao, posicao, previa, conta }) => {
  const pagina = { ...folha, numero: 3 };
  const vista = naFolha(tamanhoNaTela(pagina, 1), razao, posicao, tipo);
  expect([vista.largura, vista.altura, (vista.angulo * 180) / Math.PI]).toEqual([previa.largura, previa.altura, previa.graus].map(perto));
  expect(noArquivo(pagina, razao, posicao, tipo)).toEqual({ pagina: 3, conta: conta.map(perto) });
});

it("em folha de qualquer feitio, a marca cabe inteira, e acompanha a diagonal", () => {
  for (const folha of [{ largura: 595, altura: 842 }, { largura: 842, altura: 595 }, { largura: 500, altura: 500 }, { largura: 200, altura: 1500 }, { largura: 1500, altura: 200 }])
    for (const razao of [0.05, 0.5, 1, 2.7, 6, 40])
      for (const tipo of ["texto", "imagem"] as const)
        for (const posicao of ["atravessada", "reta"] as const) {
          const { largura, altura, angulo } = naFolha(folha, razao, posicao, tipo);
          const [seno, cosseno] = [Math.sin(angulo), Math.cos(angulo)];
          expect(largura / altura).toBeCloseTo(razao);
          expect(largura * cosseno + altura * seno).toBeLessThan(folha.largura * 0.87);
          expect(largura * seno + altura * cosseno).toBeLessThan(folha.altura * 0.87);
          expect(Math.tan(angulo)).toBeCloseTo(posicao === "reta" ? 0 : folha.altura / folha.largura);
        }
});
