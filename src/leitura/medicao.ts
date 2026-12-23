// "Medir este PDF": o item do "Mais" deixa aqui o pedido, e a aba daquele PDF o atende.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja } from "../pecas/loja.ts";

export const pedidoDeMedida = criarLoja<Leitura | null>(null);
export const pedirMedida = (leitura: Leitura) => pedidoDeMedida.mudar(() => leitura);
export const encerrarMedida = () => pedidoDeMedida.mudar(() => null);
