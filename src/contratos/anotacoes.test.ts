import { describe, expect, it } from "vitest";
import exemplo from "../../testes/contratos/anotacoes.json";
import { codigoDaParte, CORES, ficouVazia, irmas, type Anotacao } from "./anotacoes.ts";

const lista = exemplo as Anotacao[];

describe("o exemplo que o TypeScript e o Rust leem", () => {
  it("tem os cinco tipos, e cada código uma vez só", () => {
    expect(new Set(lista.map((a) => a.tipo))).toEqual(new Set(["grifo", "sublinhado", "area", "texto", "nota"]));
    expect(new Set(lista.map((a) => a.id)).size).toBe(lista.length);
  });

  it("só usa as cores do contrato e quadros na ordem certa", () => {
    for (const a of lista) {
      if ("cor" in a && a.cor !== null) expect(CORES).toContain(a.cor);
      const quadros = "quadros" in a ? a.quadros : "quadro" in a ? [a.quadro] : [];
      for (const q of quadros) expect(q.x1 < q.x2 && q.y1 < q.y2).toBe(true);
    }
  });
});

describe("ficouVazia", () => {
  const comentado = lista.find((a) => a.id === "a2")!;
  it("o trecho só comentado some quando o comentário fica vazio", () => {
    expect(ficouVazia(comentado)).toBe(false);
    expect(ficouVazia({ ...comentado, comentario: " \n" } as Anotacao)).toBe(true);
  });
  it("o grifo com cor fica, mesmo sem comentário", () => {
    expect(ficouVazia({ ...comentado, cor: "azul", comentario: "" } as Anotacao)).toBe(false);
  });
});

it("as partes de um trecho que atravessa páginas se acham pelo código, na ordem das páginas", () => {
  const grifo = (id: string, pagina: number, deFora = false) => ({ ...(exemplo as Anotacao[])[0]!, id, pagina, deFora }) as Anotacao;
  const lista = [grifo(codigoDaParte("x", 2), 4), grifo("y", 3), grifo(codigoDaParte("x", 1), 3), grifo("x~3", 5, true)];
  expect(irmas(lista, lista[0]!).map((a) => a.id)).toEqual(["x~1", "x~2"]);
  expect(irmas(lista, lista[1]!)).toEqual([lista[1]]);
  // Um código assim vindo de outro programa não quer dizer nada.
  expect(irmas(lista, lista[3]!)).toEqual([lista[3]]);
});
