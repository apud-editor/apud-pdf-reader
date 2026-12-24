// Em que PDFs a tela de imprimir está aberta. O botão da barra pede aqui, e a aba daquele PDF a mostra.
import type { Leitura } from "../encaixes/index.ts";
import { mudouDeLugar } from "../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../pecas/loja.ts";

const abertas = criarLoja<readonly Leitura[]>([]);

export const estaImprimindo = (leitura: Leitura) => abertas.ler().includes(leitura);
export const usarImprimindo = (leitura: Leitura) => usarLoja(abertas).includes(leitura);
export function abrirImprimir(leitura: Leitura) {
  if (estaImprimindo(leitura)) return;
  mudouDeLugar();
  abertas.mudar((a) => [...a, leitura]);
}
export const fecharImprimir = (leitura: Leitura) => abertas.mudar((a) => (a.includes(leitura) ? a.filter((l) => l !== leitura) : a));
