// EM QUE PDFS AS PÁGINAS ESTÃO SENDO ORGANIZADAS. A tela abre por cima da leitura do PDF, na aba dele.
import { abas, abrirPdf, chave, irPara, ouvirAbas } from "../../moldura/abas.ts";
import { mudouDeLugar } from "../../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../../pecas/loja.ts";
import type { Fonte } from "./mesa.ts";
import { Mesa } from "./mesa.ts";

/** Nulo: já se pediu, mas o PDF ainda está abrindo (ou pedindo a senha). */
const abertas = criarLoja<ReadonlyMap<string, Mesa | null>>(new Map());

const por = (caminho: string, mesa: Mesa | null) => abertas.mudar((a) => new Map(a).set(chave(caminho), mesa));

export const usarPedido = (caminho: string) => usarLoja(abertas).has(chave(caminho));

/** A mesa dura até a pessoa voltar à leitura ou fechar a aba, ainda que o PDF se abra de novo no meio. */
export function mesaDe(fonte: Fonte): Mesa {
  const mesa = abertas.ler().get(chave(fonte.caminho)) ?? new Mesa(fonte);
  // Sem avisar ninguém: quem pergunta é a própria tela, enquanto se desenha.
  (abertas.ler() as Map<string, Mesa | null>).set(chave(fonte.caminho), mesa);
  return mesa;
}

export const organizar = (caminho: string) => {
  if (abertas.ler().has(chave(caminho))) return;
  mudouDeLugar();
  por(caminho, null);
};

export const pararDeOrganizar = (caminho: string) =>
  abertas.mudar((a) => {
    const novas = new Map(a);
    return novas.delete(chave(caminho)) ? novas : a;
  });

/** Da página Ferramentas: o PDF abre na aba dele, já com as páginas para organizar. */
export function abrirEOrganizar(caminho: string, nome: string) {
  irPara("ferramentas");
  abrirPdf(caminho, nome);
  organizar(caminho);
}

ouvirAbas(() => {
  const abertos = new Set(abas().pdfs.map((p) => chave(p.caminho)));
  for (const caminho of abertas.ler().keys()) if (!abertos.has(caminho)) pararDeOrganizar(caminho);
});
