// A TELA CHEIA: o monitor inteiro para a folha. Quem é da moldura some; quem é da leitura ouve daqui.
import { criarLoja, usarLoja } from "../pecas/loja.ts";
import { janelaDoPrograma } from "../ponte/janela.ts";

const loja = criarLoja(false);

export const usarTelaCheia = () => usarLoja(loja);
export const emTelaCheia = loja.ler;
export const ouvirTelaCheia = loja.ouvir;

export function telaCheia(sim: boolean) {
  if (sim === loja.ler()) return;
  loja.mudar(() => sim);
  janelaDoPrograma.telaCheia(sim);
}
