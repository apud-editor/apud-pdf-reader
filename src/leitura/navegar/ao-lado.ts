// O pedaço que a pessoa deixou preso ao lado da leitura. Um por PDF.
import type { Lugar, PdfAberto } from "../../contratos/pdf.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import type { Recorte } from "./recorte.ts";

export const AO_LADO = "ao-lado";

export interface Preso {
  recorte: Recorte;
  /** Para onde o link leva: "Ir até" vai ao mesmo lugar que ele. */
  lugar: Lugar;
  nome: string;
}

const lojas = new WeakMap<PdfAberto, Loja<Preso | null>>();

export function presoDe(pdf: PdfAberto): Loja<Preso | null> {
  let loja = lojas.get(pdf);
  if (!loja) lojas.set(pdf, (loja = criarLoja<Preso | null>(null)));
  return loja;
}
