// A ANOTAÇÃO EM QUE A PESSOA ESTÁ. A página (parte 3a) e o painel (parte 3b) mostram a mesma: clicar numa acende a outra.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja, type Loja } from "../pecas/loja.ts";

export interface Foco {
  /** A escolhida, com um clique, na página ou no painel. */
  escolhida: string | null;
  /** A que está embaixo do mouse. */
  olhada: string | null;
  /** A que tem o comentário aberto para escrever, e onde. */
  escrevendo: { id: string; onde: "pagina" | "painel" } | null;
}

export const SEM_FOCO: Foco = { escolhida: null, olhada: null, escrevendo: null };
const focos = new WeakMap<Leitura["pdf"], Loja<Foco>>();

export function focoDe(leitura: Pick<Leitura, "pdf">): Loja<Foco> {
  let loja = focos.get(leitura.pdf);
  if (!loja) focos.set(leitura.pdf, (loja = criarLoja(SEM_FOCO)));
  return loja;
}
