// "Salvar uma cópia…": quem oferece (o "Mais", um aviso, a pergunta ao fechar) deixa aqui o pedido, e a aba daquele PDF
// abre a janela.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja } from "../pecas/loja.ts";

/** `levouTudo`: a cópia foi salva, com tudo o que a pessoa fez. Se não, ela desistiu, ou deixou as anotações de fora. */
type AoTerminar = (levouTudo: boolean) => void;
const esperam = new WeakMap<Leitura, AoTerminar>();

export const pedidoDeCopia = criarLoja<Leitura | null>(null);
/** `aoTerminar`: a cópia é o jeito de fechar o PDF, e quem o fecha espera por ela. */
export function pedirCopia(leitura: Leitura, aoTerminar?: AoTerminar) {
  if (aoTerminar) esperam.set(leitura, aoTerminar);
  else esperam.delete(leitura);
  pedidoDeCopia.mudar(() => leitura);
}
export const largarCopia = (leitura: Leitura) => {
  pedidoDeCopia.mudar((l) => (l === leitura ? null : l));
  acabouDeCopiar(leitura, false);
};
/** Diz a quem fecha o PDF como acabou. Devolve se havia alguém esperando. */
export function acabouDeCopiar(leitura: Leitura, levouTudo: boolean): boolean {
  const aoTerminar = esperam.get(leitura);
  esperam.delete(leitura);
  aoTerminar?.(levouTudo);
  return !!aoTerminar;
}
