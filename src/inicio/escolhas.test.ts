import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => localStorage.clear());

it("favoritar, tirar do Início e desfazer", async () => {
  vi.resetModules();
  const { favoritar, favoritos, tirados, tirarDoInicio } = await import("./escolhas.ts");
  favoritar({ caminho: "C:\\Casa\\a.pdf", nome: "a.pdf" }, true);
  favoritar({ caminho: "c:/casa/A.pdf", nome: "a.pdf" }, true);
  expect(favoritos.ler()).toHaveLength(1);
  favoritar({ caminho: "C:\\CASA\\a.pdf", nome: "a.pdf" }, false);
  expect(favoritos.ler()).toEqual([]);
  tirarDoInicio("C:\\Casa\\a.pdf", "a");
  expect(Object.keys(tirados.ler())).toEqual(["c:\\casa\\a.pdf"]);
});
