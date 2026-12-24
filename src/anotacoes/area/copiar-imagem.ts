// "COPIAR COMO IMAGEM": o pedaço da página, desenhado de novo do próprio PDF, e não fotografado da tela.
import type { Leitura } from "../../encaixes/index.ts";
import { PIXELS_POR_PONTO, tamanhoNaTela } from "../../leitura/medidas.ts";
import { avisar } from "../../pecas/Aviso.tsx";
import { LojaDaAba } from "../pagina/loja-da-aba.ts";
import type { AreaNova } from "../pagina/sessao.ts";

/**
 * O dobro do tamanho no papel: quem cola uma imagem larga no Word a vê encolher até a largura do texto, e ela continua
 * nítida ali e na impressora.
 */
const VEZES = 2;
/** Uma folha enorme inteira não pode ocupar a memória toda. */
const PIXELS_DEMAIS = 24e6;

type Pedaco = Pick<AreaNova, "pagina" | "quadro">;

/** Quantos pixels tem um ponto do PDF na imagem de um pedaço deste tamanho (em pontos). */
export function escalaDaImagem(largura: number, altura: number): number {
  const escala = PIXELS_POR_PONTO * VEZES;
  return Math.min(escala, Math.sqrt(PIXELS_DEMAIS / (largura * altura)));
}

/** Os nossos grifos e textos que já estavam no arquivo ao abrir. O que outro programa fez é parte da página. */
export function nossasNaImagem(leitura: Pick<Leitura, "anotacoes">, pagina: number): string[] {
  const loja = leitura.anotacoes;
  if (!(loja instanceof LojaDaAba)) return [];
  return loja.lidas().flatMap((a) => (!a.deFora && (a.pagina ?? 1) === pagina ? (loja.noPdfJs(a.id) ?? []) : []));
}

export async function desenharPedaco(leitura: Leitura, { pagina, quadro }: Pedaco): Promise<Blob> {
  const folha = await leitura.pdf.pagina(pagina);
  const pedaco = tamanhoNaTela({ ...folha, largura: quadro.x2 - quadro.x1, altura: quadro.y2 - quadro.y1 }, 1);
  const tela = document.createElement("canvas");
  try {
    await leitura.pdf.desenhar(pagina, tela, escalaDaImagem(pedaco.largura, pedaco.altura), undefined, quadro, nossasNaImagem(leitura, pagina));
    return await new Promise<Blob>((sim, nao) => tela.toBlob((b) => (b ? sim(b) : nao(new Error("a imagem não saiu"))), "image/png"));
  } finally {
    tela.width = tela.height = 0;
  }
}

/** Devolve se copiou. O que aconteceu, a pessoa lê no aviso. */
export async function copiarComoImagem(leitura: Leitura, pedaco: Pedaco): Promise<boolean> {
  try {
    // A imagem vai como promessa: o pedido precisa sair no próprio clique, e desenhar demora mais que ele.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": desenharPedaco(leitura, pedaco) })]);
    avisar({ id: "copiado", texto: "Imagem copiada" });
    return true;
  } catch (erro) {
    console.error(erro);
    avisar({ id: "copiado", texto: "Não deu para copiar a imagem" });
    return false;
  }
}
