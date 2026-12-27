import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Imagem } from "./imagem.ts";

const imagem = (vermelho: number): Imagem => ({ cor: [vermelho, 0, 0], largura: 2, altura: 1, alfa: Uint8Array.from([0, 255]) });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

/** Como se a pessoa fechasse o programa e abrisse de novo. */
async function abrir() {
  vi.resetModules();
  const { mostrar, achar, clicar } = await import("../../pecas/para-testes.tsx");
  const { Avisos } = await import("../../pecas/Aviso.tsx");
  const { createElement } = await import("react");
  const minhas = await import("./guardadas.ts");
  let tenho!: ReturnType<typeof minhas.usarMinhas>;
  mostrar(createElement(() => ((tenho = minhas.usarMinhas()), createElement(Avisos))));
  return {
    cores: () => [tenho.assinatura, tenho.rubrica].map((i) => i?.cor[0] ?? null),
    trocar: (...a: Parameters<typeof minhas.trocar>) => act(() => minhas.trocar(...a)),
    apagar: (qual: "assinatura" | "rubrica") => act(() => minhas.apagar(qual)),
    desfazer: () => clicar(achar("button", "Desfazer")),
    texto: () => document.body.textContent!,
  };
}

it("guardada, ela está lá quando o programa abre de novo", async () => {
  let programa = await abrir();
  expect(programa.cores()).toEqual([null, null]);
  programa.trocar("assinatura", imagem(1), true);
  programa.trocar("rubrica", imagem(2), true);
  programa = await abrir();
  expect(programa.cores()).toEqual([1, 2]);
});

it("sem “Guardar”, vale até sair, e nada vai para o disco", async () => {
  let programa = await abrir();
  programa.trocar("assinatura", imagem(1), false);
  expect([programa.cores()[0], localStorage.length]).toEqual([1, 0]);
  programa = await abrir();
  expect(programa.cores()).toEqual([null, null]);
});

it("apagar tira do computador, e desfazer traz de volta a que valia", async () => {
  let programa = await abrir();
  programa.trocar("assinatura", imagem(1), true);
  programa.trocar("assinatura", imagem(7), false);
  programa.apagar("assinatura");
  expect(programa.texto()).toContain("Assinatura apagada");
  expect([programa.cores()[0], localStorage.getItem("leitor:assinatura")]).toEqual([null, '{"imagem":null}']);
  programa.desfazer();
  expect(programa.cores()[0]).toBe(7);
  programa = await abrir();
  expect(programa.cores()[0]).toBe(1);
  programa.apagar("assinatura");
  programa = await abrir();
  expect(programa.cores()[0]).toBeNull();
});

it("o que se guardou estragado não derruba a tela", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.setItem("leitor:assinatura", '{"imagem":{"cor":[0,0,0],"largura":900');
  localStorage.setItem("leitor:rubrica", '{"imagem":{"cor":[0,0,0],"largura":900,"altura":2,"alfa":"AAE="}}');
  const programa = await abrir();
  expect(programa.cores()).toEqual([null, null]);
  programa.trocar("rubrica", imagem(2), true);
  expect((await abrir()).cores()).toEqual([null, 2]);
});

it("sem espaço para gravar, a pessoa fica sabendo, e a assinatura continua valendo", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const programa = await abrir();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("cheio", "QuotaExceededError");
  });
  programa.trocar("assinatura", imagem(1), true);
  expect(programa.cores()[0]).toBe(1);
  expect(programa.texto()).toContain("A assinatura não ficou guardada");
});
