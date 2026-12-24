// "Salvar uma cópia…": quem oferece (o "Mais", um aviso, a pergunta ao fechar) deixa aqui o pedido, e a aba daquele PDF
// abre a janela.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja } from "../pecas/loja.ts";

export const pedidoDeCopia = criarLoja<Leitura | null>(null);
export const pedirCopia = (leitura: Leitura) => pedidoDeCopia.mudar(() => leitura);
export const largarCopia = (leitura: Leitura) => pedidoDeCopia.mudar((l) => (l === leitura ? null : l));
