import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { guardado } from "./guardado.ts";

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
