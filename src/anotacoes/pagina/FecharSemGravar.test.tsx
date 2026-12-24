import { expect, it, vi } from "vitest";
import { achar, clicar, mostrar } from "../../pecas/para-testes.tsx";
import { FecharSemGravar } from "./FecharSemGravar.tsx";

const nada = () => {};
const janela = () => document.querySelector("[role=dialog]")!;
const botoes = () => [...janela().querySelectorAll("button")].map((b) => b.textContent).filter(Boolean);

it("quando vale tentar de novo, a cópia é a outra saída", () => {
  const aoCopiar = vi.fn();
  mostrar(<FecharSemGravar nome="Horta" motivo="trancado" aoFicar={nada} aoTentar={nada} aoCopiar={aoCopiar} aoFechar={nada} />);
  expect(botoes()).toEqual(["Fechar sem gravar", "Salvar uma cópia…", "Tentar de novo"]);
  clicar(achar("button", "Salvar uma cópia…"));
  expect(aoCopiar).toHaveBeenCalledOnce();
});

it("quando tentar daria no mesmo, a cópia é a saída, e a frase diz o que houve", () => {
  mostrar(<FecharSemGravar nome="Horta" motivo="mudou-no-disco" perdeuPaginas aoFicar={nada} aoTentar={nada} aoCopiar={nada} aoFechar={nada} />);
  expect(janela().textContent).toContain("Outro programa tirou páginas deste PDF. Suas anotações não foram gravadas. Se fechar agora, elas se perdem.");
  expect(botoes()).toEqual(["Fechar sem gravar", "Salvar uma cópia…"]);
  expect(document.activeElement?.textContent).toBe("Salvar uma cópia…");
});
