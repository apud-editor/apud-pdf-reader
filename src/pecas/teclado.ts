import { useEffect, useRef } from "react";
import { camadaLivre, usarCamada } from "./Camada.tsx";

const NOMES: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc", " ": "Espaço" };

/** O nome de um atalho, escrito como na dica do mouse: "Ctrl+Shift+S", "F4", "Esc". */
export function nomeDoAtalho(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey">): string {
  const tecla = NOMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // Num sinal, o Shift já faz parte da tecla ("+" é Shift e "=" em muitos teclados).
  const sinal = tecla.length === 1 && !/[\p{L}\p{N}←→↑↓]/u.test(tecla);
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && !sinal && "Shift", tecla].filter(Boolean).join("+");
}

const escrevendo = (alvo: EventTarget | null) =>
  alvo instanceof HTMLElement && (alvo.isContentEditable || alvo.matches("input:not([type=checkbox],[type=radio]), textarea, select"));

/**
 * Atalhos que valem onde quer que o foco esteja, enquanto quem chamou estiver na tela: os de uma aba param quando ela sai
 * da frente ou quando uma janela a cobre. As teclas sem Ctrl nem Alt (menos F1 a F12) não valem enquanto a pessoa escreve
 * num campo. Devolva `false` para dizer "não era comigo".
 */
export function usarAtalhos(atalhos: Record<string, (e: KeyboardEvent) => void | false>, ligado = true) {
  const camada = usarCamada();
  const agora = useRef(atalhos);
  useEffect(() => {
    agora.current = atalhos;
  });
  useEffect(() => {
    if (!ligado) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.getModifierState("AltGraph") || !camadaLivre(camada)) return;
      if (!e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key) && escrevendo(e.target)) return;
      const faz = agora.current[nomeDoAtalho(e)];
      if (faz && faz(e) !== false) e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ligado, camada]);
}

const FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const focaveis = (dentro: Element): HTMLElement[] =>
  [...dentro.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((x) => x.tabIndex >= 0 && !x.closest("[inert]"));
