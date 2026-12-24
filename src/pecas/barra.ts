// A BARRA DE BOTÕES NO TECLADO: o Tab para nela uma vez só, no botão em que a pessoa estava, e dali as setas andam. É o
// costume das barras do Windows, e quem não usa o mouse chega às folhas com um Tab, e não com dezessete.
import { useCallback, useEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

const PECAS = "button:not([disabled]), input:not([disabled]), select:not([disabled])";

/** Num campo, a seta anda pelas letras; só na beirada, sem nada escolhido, ela sai dele. */
function saiDoCampo(alvo: Element, para: "antes" | "depois"): boolean {
  if (!(alvo instanceof HTMLInputElement) || alvo.type === "radio" || alvo.type === "checkbox") return true;
  const { selectionStart, selectionEnd, value } = alvo;
  return selectionStart === selectionEnd && selectionStart === (para === "antes" ? 0 : value.length);
}

/** Espalhe no elemento da barra o que recebe. Quem entra, sai ou se desliga dentro dela é acompanhado sozinho. */
export function usarBarra<E extends HTMLElement>(): {
  ref: RefObject<E | null>;
  role: "toolbar";
  onKeyDown: (e: KeyboardEvent) => void;
  onFocus: (e: FocusEvent) => void;
} {
  const ref = useRef<E>(null);
  const daVez = useRef<HTMLElement>(null);
  const pecas = () => [...ref.current!.querySelectorAll<HTMLElement>(PECAS)].filter((p) => !p.closest("[inert]"));

  const arruma = useCallback(() => {
    const todas = pecas();
    if (!daVez.current || !todas.includes(daVez.current)) daVez.current = todas[0] ?? null;
    for (const p of todas) {
      const tab = p === daVez.current ? 0 : -1;
      if (p.tabIndex !== tab) p.tabIndex = tab;
    }
  }, []);

  useEffect(() => {
    arruma();
    const olha = new MutationObserver(arruma);
    olha.observe(ref.current!, { childList: true, subtree: true, attributeFilter: ["disabled"] });
    return () => olha.disconnect();
  }, [arruma]);

  return {
    ref,
    role: "toolbar",
    onFocus: (e) => {
      if (!(e.target instanceof HTMLElement) || !pecas().includes(e.target)) return;
      daVez.current = e.target;
      arruma();
    },
    onKeyDown: (e) => {
      const alvo = e.target as HTMLElement;
      // Um menu aberto daqui mora noutro ponto do documento, mas as teclas dele também passam por aqui.
      if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || !ref.current!.contains(alvo)) return;
      // Depois de um clique, a pessoa está com o mouse: as setas continuam sendo as das folhas.
      if (!alvo.matches(":focus-visible")) return;
      const todas = pecas();
      const i = todas.indexOf(alvo);
      if (i < 0) return;
      const campo = alvo instanceof HTMLInputElement;
      const para =
        e.key === "ArrowRight" && saiDoCampo(alvo, "depois") ? (i + 1) % todas.length
        : e.key === "ArrowLeft" && saiDoCampo(alvo, "antes") ? i - 1
        : e.key === "Home" && !campo ? 0
        : e.key === "End" && !campo ? -1
        : null;
      if (para === null) return;
      e.preventDefault();
      todas.at(para)!.focus();
    },
  };
}
