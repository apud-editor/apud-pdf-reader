// Quem está no meio de algo segura a atualização. As telas estão em atualizacao.chrome.test.ts.
import { expect, it, vi } from "vitest";
import { impressao } from "../ponte/imprimir.ts";
import { impedeDeAtualizar, oQueImpede } from "./impede.ts";

it("uma impressão que foi para o fundo segura até o Windows aceitar tudo, ou até falhar", async () => {
  vi.useFakeTimers();
  expect(oQueImpede()).toBeNull();
  const papel = { largura: 595, altura: 842, util: { x: 0, y: 0, largura: 595, altura: 842 } };
  const trabalho = { impressora: "Impressora da sala", nome: "horta", papel, cor: true, grifos: true, frenteEVerso: false, arquivo: null, lados: [[], []] };
  const mandar = (impressora: string) => impressao.imprimir({ caminho: "horta.pdf", senha: "" }, { ...trabalho, impressora }, () => {}, new AbortController().signal).catch(() => {});
  for (const qual of ["Impressora da sala", "que sumiu"]) {
    const foi = mandar(qual);
    expect(oQueImpede()).toBe("A impressão ainda não terminou.");
    await vi.runAllTimersAsync();
    await foi;
    expect(oQueImpede()).toBeNull();
  }
  vi.useRealTimers();
});

it("a janela aberta com o que a pessoa escreveu também segura; a que só pergunta, não", () => {
  document.body.innerHTML = '<div role="dialog" aria-modal="true"><button>Entendi</button></div>';
  expect(oQueImpede()).toBeNull();
  document.body.innerHTML = '<div role="dialog" aria-modal="true"><input></div>';
  expect(oQueImpede()).toBe("Falta terminar o que está na janela aberta.");
  document.body.innerHTML = "";
});

it("quem saiu da tela não segura mais", () => {
  const soltar = impedeDeAtualizar(() => "Falta algo.");
  expect(oQueImpede()).toBe("Falta algo.");
  soltar();
  expect(oQueImpede()).toBeNull();
});
