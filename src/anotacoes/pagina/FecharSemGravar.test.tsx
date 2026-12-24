import { expect, it, vi } from "vitest";
import { achar, clicar, mostrar } from "../../pecas/para-testes.tsx";
import { FecharSemGravar } from "./FecharSemGravar.tsx";
import { SO_ANOTOU } from "./gravacao.ts";

const nada = () => {};
const janela = () => document.querySelector("[role=dialog]")!;
const botoes = () => [...janela().querySelectorAll("button")].map((b) => b.textContent).filter(Boolean);

it("quando vale tentar de novo, a cópia é a outra saída", () => {
  const aoCopiar = vi.fn();
  mostrar(<FecharSemGravar oQueFalta={SO_ANOTOU} nome="Horta" motivo="trancado" aoFicar={nada} aoTentar={nada} aoCopiar={aoCopiar} aoFechar={nada} />);
  expect(botoes()).toEqual(["Fechar sem gravar", "Salvar uma cópia…", "Tentar de novo"]);
  clicar(achar("button", "Salvar uma cópia…"));
  expect(aoCopiar).toHaveBeenCalledOnce();
});

it("quando tentar daria no mesmo, a cópia é a saída, e a frase diz o que houve", () => {
  mostrar(<FecharSemGravar oQueFalta={SO_ANOTOU} nome="Horta" motivo="mudou-no-disco" tirou="páginas" aoFicar={nada} aoTentar={nada} aoCopiar={nada} aoFechar={nada} />);
  expect(janela().textContent).toContain("Outro programa tirou páginas deste PDF. Suas anotações não foram gravadas. Se fechar agora, elas se perdem.");
  expect(botoes()).toEqual(["Fechar sem gravar", "Salvar uma cópia…"]);
  expect(document.activeElement?.textContent).toBe("Salvar uma cópia…");
});

it("o que se perde pode ser o que a pessoa preencheu", () => {
  mostrar(<FecharSemGravar oQueFalta={{ anotou: false, preencheu: true }} nome="Ficha" motivo="trancado" aoFicar={nada} aoTentar={nada} aoCopiar={nada} aoFechar={nada} />);
  expect(janela().textContent).toContain("Outro programa está usando este PDF. O que você preencheu não foi gravado. Se fechar agora, vai se perder.");
  mostrar(<FecharSemGravar oQueFalta={{ anotou: true, preencheu: true }} nome="Ficha" motivo="mudou-no-disco" tirou="campos" aoFicar={nada} aoTentar={nada} aoCopiar={nada} aoFechar={nada} />);
  expect(document.body.textContent).toContain("Outro programa tirou campos deste PDF. O que você preencheu e anotou não foi gravado. Se fechar agora, vai se perder.");
});
