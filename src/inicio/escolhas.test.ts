import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { guardado } from "./escolhas.ts";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const lista = () => guardado<readonly string[]>("prova", [], (l) => (Array.isArray(l) ? (l as string[]) : null));

it("guarda e lê de volta", () => {
  lista().mudar(() => ["a"]);
  expect(lista().ler()).toEqual(["a"]);
});

it("o que não se consegue ler fica à parte, e não se perde na próxima gravação", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.setItem("prova", '["a", "b');
  const l = lista();
  expect(l.ler()).toEqual([]);
  l.mudar(() => ["novo"]);
  expect(localStorage.getItem("prova:estragado")).toBe('["a", "b');
});

it("sem espaço para gravar, vale enquanto o programa está aberto", () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  const l = lista();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("cheio", "QuotaExceededError");
  });
  l.mudar(() => ["a"]);
  expect(l.ler()).toEqual(["a"]);
  expect(aviso).toHaveBeenCalled();
});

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
