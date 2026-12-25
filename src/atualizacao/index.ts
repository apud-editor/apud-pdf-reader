// A atualização, com as peças de verdade.
import { criarLoja } from "../pecas/loja.ts";
import { atualizacao } from "../ponte/atualizacao.ts";
import { ponte } from "../ponte/index.ts";
import { criarAtualizador } from "./atualizador.ts";

export const atualizador = criarAtualizador(atualizacao);

/** Este computador recebe versões de teste. As outras pessoas não veem nada disto. */
export const recebeTestes = criarLoja(false);
export const verSeRecebeTestes = () =>
  void atualizacao.recebeTestes().then(
    (sim) => recebeTestes.mudar(() => sim),
    (erro) => console.warn("versões de teste:", erro),
  );

/** Chamado uma vez, no App. O `npm run tauri dev` não procura nada: quem programa não quer a versão de fora por cima. */
export function ligarAAtualizacao(): () => void {
  verSeRecebeTestes();
  return ponte.noPrograma && import.meta.env.DEV ? () => {} : atualizador.ligar();
}
