// Em que PDFs a tela de imprimir está aberta. O botão da barra pede aqui, e a aba daquele PDF a mostra.
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja, usarLoja } from "../pecas/loja.ts";

const abertas = criarLoja<readonly Leitura[]>([]);

export const estaImprimindo = (leitura: Leitura) => abertas.ler().includes(leitura);
export const usarImprimindo = (leitura: Leitura) => usarLoja(abertas).includes(leitura);
export const abrirImprimir = (leitura: Leitura) => abertas.mudar((a) => (a.includes(leitura) ? a : [...a, leitura]));
export const fecharImprimir = (leitura: Leitura) => abertas.mudar((a) => (a.includes(leitura) ? a.filter((l) => l !== leitura) : a));
