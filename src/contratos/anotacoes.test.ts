import { describe, expect, it } from "vitest";
import exemplo from "../../testes/contratos/anotacoes.json";
import { CORES, ficouVazia, type Anotacao } from "./anotacoes.ts";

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
