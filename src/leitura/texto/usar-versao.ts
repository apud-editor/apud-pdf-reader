import { useSyncExternalStore } from "react";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { selecaoDe } from "./selecao.ts";

/** Muda quando o texto da página passa a ser outro (era imagem, e foi lida): ponha nas dependências de quem o pede. */
export function usarVersaoDoTexto(pdf: PdfAberto, numero: number | null): number {
  const selecao = selecaoDe(pdf);
  return useSyncExternalStore(selecao.aoMudarTexto, () => (numero === null ? 0 : selecao.versao(numero)));
}
