import { beforeEach, expect, it, vi } from "vitest";
import type { Encaixe } from "../encaixes/index.ts";
import { abas, esvaziarAbas } from "../moldura/abas.ts";
import { achar, clicar, mostrar, procurar } from "../pecas/para-testes.tsx";
import { COM_DESENHO } from "./desenhos.tsx";
import { FICHAS, type Ficha } from "./fichas.ts";
import tela from "./ferramentas.encaixe.tsx";

const existem = vi.hoisted(() => ({ fichas: [] as unknown[] }));
vi.mock("../encaixes/index.ts", () => ({
  encaixesDe: (onde: Encaixe["onde"]) => (onde === "ferramenta" ? existem.fichas : []),
}));
beforeEach(() => esvaziarAbas());

it("sem ferramenta nenhuma, a linha não aparece na barra lateral; com a primeira, aparece", () => {
  existem.fichas = [];
  expect(tela.nome).toBeUndefined();
  existem.fichas = [FICHAS.dividir];
  expect(tela.nome).toBe("Ferramentas");
});

it("a página só mostra as que existem, cada uma na sua fileira, e abre a escolhida", () => {
  existem.fichas = [FICHAS.juntar, FICHAS.dividir, FICHAS.reconhecer];
  mostrar(<tela.Componente />);
  expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Organizar e diminuir", "Proteger e reconhecer"]);
  expect(procurar("button", "PDF em Word")).toBeUndefined();
  clicar(achar("button", "Dividir"));
  expect(abas().inicio).toEqual({ ferramenta: "dividir", arquivo: undefined });
});

it("toda ferramenta tem desenho, e nenhuma ordem se repete", () => {
  const fichas: Ficha[] = Object.values(FICHAS);
  for (const [chave, f] of Object.entries(FICHAS)) {
    expect(f.id).toBe(chave);
    expect(COM_DESENHO).toContain(f.id);
  }
  expect(new Set(fichas.map((f) => f.ordem)).size).toBe(fichas.length);
  // As duas que estão desenhadas e ficaram para depois da primeira versão.
  expect(COM_DESENHO.filter((id) => !(id in FICHAS))).toEqual(["pdf-em-excel", "word-em-pdf"]);
});
