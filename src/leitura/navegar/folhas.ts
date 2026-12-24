import type { Pagina, Lugar } from "../../contratos/pdf.ts";
import { pontoNaTela } from "../medidas.ts";

/**
 * As folhas da aba em que esta peça está (no lado a lado, as do lado dela): é para lá que o foco volta, para as setas e o
 * PageDown valerem logo.
 */
export const folhasPertoDe = (el: Element) => (el.closest("[data-lado]") ?? el.closest("[role=tabpanel]") ?? document).querySelector<HTMLElement>("[data-foco]");

export const focarAsFolhas = (el: Element) => folhasPertoDe(el)?.focus({ preventScroll: true });

export const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A que altura da folha, em pixels, está um lugar dela. Sem altura no lugar, o alto. */
export function alturaNaFolha(p: Pagina, escala: number, lugar: Lugar): number {
  const altura = p.giro % 180 ? lugar.x : lugar.y;
  return altura === undefined ? 0 : pontoNaTela(p, escala, { x: lugar.x ?? 0, y: lugar.y ?? 0 }).y;
}
