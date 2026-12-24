// O pouco que os testes das telas precisam: pôr na página, apertar teclas e clicar, como a pessoa faria.
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { onTestFinished } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function mostrar(tela: ReactNode) {
  const lugar = document.body.appendChild(document.createElement("div"));
  const raiz = createRoot(lugar);
  act(() => raiz.render(tela));
  onTestFinished(() => {
    act(() => raiz.unmount());
    lugar.remove();
  });
  return { mudar: (nova: ReactNode) => act(() => raiz.render(nova)) };
}

/** `apertar("Ctrl+Shift+Tab")`. Vai para onde o foco está. */
export function apertar(atalho: string): KeyboardEvent {
  const partes = atalho.split("+");
  const e = new KeyboardEvent("keydown", {
    key: partes.at(-1)!,
    ctrlKey: partes.includes("Ctrl"),
    shiftKey: partes.includes("Shift"),
    altKey: partes.includes("Alt"),
    bubbles: true,
    cancelable: true,
  });
  act(() => void (document.activeElement ?? document.body).dispatchEvent(e));
  return e;
}

export const fazer = (oque: () => void) => act(oque);
export const clicar = (peca: HTMLElement) => act(() => peca.click());

/** A peça que se pode usar com aquele papel e aquele nome. O que está numa aba de trás não conta. */
export function achar(papel: string, nome: string): HTMLElement {
  const achado = procurar(papel, nome);
  if (!achado) throw new Error(`Não achei "${nome}" (${papel})`);
  return achado;
}

export function procurar(papel: string, nome: string): HTMLElement | undefined {
  const seletor = papel === "button" ? "button:not([role])" : `[role="${papel}"]`;
  return [...document.querySelectorAll<HTMLElement>(seletor)].find(
    (x) => !x.closest("[inert]") && (x.getAttribute("aria-label") ?? x.textContent) === nome,
  );
}

export const nomeDoFoco = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;

/** Desligado, mesmo que ainda guarde o foco (Botao.tsx). */
export const desligado = (peca: HTMLElement) => peca.matches(':disabled, [aria-disabled="true"]');
