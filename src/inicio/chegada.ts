import { useLayoutEffect, useRef } from "react";

/**
 * A tela do Início chega um instante depois da aba, porque espera saber das pastas. Se até lá ninguém pôs o foco em lugar
 * nenhum, ele vem para ela: o Tab e o PageDown já valem.
 */
export function usarChegada() {
  const tela = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const agora = document.activeElement;
    if (agora === document.body || agora?.matches("[role=tabpanel]")) tela.current?.focus({ preventScroll: true });
  }, []);
  return tela;
}
