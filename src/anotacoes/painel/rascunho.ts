// O que a pessoa começou a escrever em "+ Anotar". Mora fora do painel: fechá-lo ou trocar de aba não apaga nada.
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";

export interface Rascunho {
  aberto: boolean;
  texto: string;
  onde: "pagina" | "pdf";
}

export const SEM_RASCUNHO: Rascunho = { aberto: false, texto: "", onde: "pagina" };
const rascunhos = new WeakMap<Leitura["pdf"], Loja<Rascunho>>();

export function rascunhoDe(leitura: Pick<Leitura, "pdf">): Loja<Rascunho> {
  let loja = rascunhos.get(leitura.pdf);
  if (!loja) rascunhos.set(leitura.pdf, (loja = criarLoja(SEM_RASCUNHO)));
  return loja;
}
