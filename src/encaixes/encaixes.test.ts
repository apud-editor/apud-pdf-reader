import { expect, it } from "vitest";
import { encaixesDe, organizar, type Encaixe } from "./index.ts";

const Nada = () => null;
const tela = (id: string, ordem: number): Encaixe => ({ onde: "tela", id, ordem, Componente: Nada });

it("põe na ordem pedida e, no empate, pelo código", () => {
  expect(organizar([tela("c", 20), tela("b", 10), tela("a", 10)]).get("tela")!.map((e) => e.id)).toEqual(["a", "b", "c"]);
});

it("recusa dois encaixes iguais no mesmo lugar", () => {
  expect(() => organizar([tela("a", 10), tela("a", 20)])).toThrow(/Dois encaixes/);
});

it("os encaixes de todas as partes combinam entre si", () => {
  for (const onde of ["tela", "lateral", "barra", "folha", "painel", "mais", "ferramenta"] as const) expect(Array.isArray(encaixesDe(onde))).toBe(true);
});
