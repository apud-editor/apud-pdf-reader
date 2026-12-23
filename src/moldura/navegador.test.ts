import { afterEach, expect, it, vi } from "vitest";
import { calarONavegador } from "./navegador.ts";

let parar = () => {};
afterEach(() => parar());

const tecla = (key: string, resto: Partial<KeyboardEventInit> = {}) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...resto });
  document.body.dispatchEvent(e);
  return e.defaultPrevented;
};

it("cala o recarregar, o procurar e o imprimir do navegador, e deixa o resto", () => {
  parar = calarONavegador();
  expect([tecla("F5"), tecla("r", { ctrlKey: true }), tecla("R", { ctrlKey: true, shiftKey: true }), tecla("f", { ctrlKey: true }), tecla("p", { ctrlKey: true })]).toEqual([true, true, true, true, true]);
  expect([tecla("c", { ctrlKey: true }), tecla("v", { ctrlKey: true }), tecla("a", { ctrlKey: true }), tecla("f"), tecla("F11"), tecla("Tab")]).toEqual([false, false, false, false, false, false]);
});

it("quem usa o atalho no programa continua recebendo, mesmo tendo começado a ouvir depois", () => {
  parar = calarONavegador();
  const usou = vi.fn((e: KeyboardEvent) => !e.defaultPrevented);
  window.addEventListener("keydown", usou);
  expect(tecla("f", { ctrlKey: true })).toBe(true);
  expect(usou.mock.results[0]!.value).toBe(true);
  window.removeEventListener("keydown", usou);
});

it("o AltGr, que chega como Ctrl e Alt, não é calado", () => {
  parar = calarONavegador();
  expect(tecla("r", { ctrlKey: true, altKey: true })).toBe(false);
});

it("o menu do botão direito só abre nos campos de texto e sobre um trecho selecionado", () => {
  parar = calarONavegador();
  const abre = (el: Element) => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  const campo = document.body.appendChild(document.createElement("input"));
  expect([abre(document.body), abre(campo)]).toEqual([false, true]);
  campo.remove();
  const texto = document.body.appendChild(document.createElement("p"));
  texto.textContent = "um trecho";
  getSelection()!.selectAllChildren(texto);
  expect(abre(texto)).toBe(true);
  getSelection()!.removeAllRanges();
  texto.remove();
});
