import { expect, it } from "vitest";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import { coresPorPagina } from "./Paginas.tsx";

it("os pontinhos: as cores dos grifos e das áreas de cada página, sem repetir, na ordem dos menus", () => {
  const uma = (tipo: string, pagina: number, cor: string | null) => ({ tipo, pagina, cor }) as Anotacao;
  const lista = [uma("grifo", 2, "verde"), uma("grifo", 2, "amarelo"), uma("area", 2, "verde"), uma("grifo", 3, null), uma("sublinhado", 4, null)];
  expect([...coresPorPagina(lista)]).toEqual([[2, ["amarelo", "verde"]]]);
});
