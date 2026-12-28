import { useEffect } from "react";
import { usarLoja } from "../../pecas/loja.ts";
import { perguntaDeVarios, perguntarAoSair } from "./ao-sair.ts";
import { SalvarAoFechar } from "./SalvarAoFechar.tsx";

/** A pergunta de quem fecha o programa com vários PDFs por salvar. Cobre a janela inteira: não é de aba nenhuma. */
export function SalvarAntesDeSair() {
  const pergunta = usarLoja(perguntaDeVarios);
  useEffect(perguntarAoSair, []);
  if (!pergunta) return null;
  const { nomes, responder } = pergunta;
  return <SalvarAoFechar nomes={nomes} aoSalvar={responder} aoNaoSalvar={() => responder([])} aoVoltar={() => responder(null)} />;
}
