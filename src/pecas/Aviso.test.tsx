import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Avisos, avisar, tirarAviso } from "./Aviso.tsx";
import { achar, clicar, fazer, mostrar } from "./para-testes.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  fazer(() => ["nao", "outro"].forEach(tirarAviso));
  vi.useRealTimers();
});
const naTela = () => document.body.textContent;
const passar = (ms: number) => fazer(() => void vi.advanceTimersByTime(ms));

it("o que só informa some sozinho", () => {
  mostrar(<Avisos />);
  fazer(() => void avisar({ id: "outro", texto: "Trecho copiado" }));
  expect(document.querySelector("[role=status]")!.textContent).toBe("Trecho copiado");
  passar(5000);
  expect(naTela()).toBe("");
});

it("o que oferece uma escolha espera a pessoa, e a escolha o fecha", () => {
  const abrir = vi.fn();
  mostrar(<Avisos />);
  fazer(() => void avisar({ id: "outro", texto: "Pronto", acoes: [{ nome: "Abrir", aoClicar: abrir }] }));
  passar(60_000);
  clicar(achar("button", "Abrir"));
  expect(abrir).toHaveBeenCalledTimes(1);
  expect(naTela()).toBe("");
});

it("o que não foi gravado não some e volta depois de outro aviso", () => {
  mostrar(<Avisos />);
  fazer(() => void avisar({ id: "nao", naoGravou: true, texto: "Não gravou" }));
  expect(document.querySelector("[role=alert]")!.textContent).toBe("Não gravou");
  fazer(() => void avisar({ id: "outro", texto: "Trecho copiado" }));
  expect(naTela()).toBe("Trecho copiado");
  passar(5000);
  expect(naTela()).toBe("Não gravou");
  passar(60_000);
  expect(naTela()).toBe("Não gravou");
  clicar(achar("button", "Fechar"));
  expect(naTela()).toBe("");
});
