// "Informações do PDF…": o item do "Mais" deixa aqui o pedido, e a aba daquele PDF abre a janela.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja } from "../pecas/loja.ts";

export const pedidoDeInformacoes = criarLoja<Leitura | null>(null);
export const abrirInformacoes = (leitura: Leitura) => pedidoDeInformacoes.mudar(() => leitura);
export const fecharInformacoes = (leitura: Leitura) => pedidoDeInformacoes.mudar((l) => (l === leitura ? null : l));
