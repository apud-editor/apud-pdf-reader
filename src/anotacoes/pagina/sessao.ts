// O QUE A PESSOA ESTÁ FAZENDO com as anotações de um PDF agora: não vai para o arquivo.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";

export interface Sessao {
  /** "Grifar" ligado: basta arrastar sobre o texto. */
  grifando: boolean;
  /**
   * As partes da anotação que o cartão mostra, como estavam da última vez. É o que segura o trecho que se acabou de
   * escolher para comentar e o comentário que a pessoa esvaziou para escrever de novo: nenhum dos dois está na loja.
   */
  aberta: readonly Anotacao[];
  /** Cada vez que o cartão abre é outra: o que se escreve numa abertura é um passo só do desfazer. */
  vez: number;
}

const sessoes = new WeakMap<Leitura["pdf"], Loja<Sessao>>();

export function sessaoDe(leitura: Pick<Leitura, "pdf">): Loja<Sessao> {
  let s = sessoes.get(leitura.pdf);
  if (!s) sessoes.set(leitura.pdf, (s = criarLoja<Sessao>({ grifando: false, aberta: [], vez: 0 })));
  return s;
}
