// ONDE A MARCA FICA. A prévia e o PDF usam esta mesma conta.
//
// Tudo se conta na folha como a pessoa a vê, já girada, a partir do alto e da esquerda, em 1/72 de polegada. Só no fim
// vira a medida que o arquivo guarda.
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaPagina, tamanhoNaTela } from "../../leitura/medidas.ts";
import type { LugarDaMarca } from "../../ponte/montar.ts";

export type Posicao = "atravessada" | "reta";
/** De um canto a outro, o texto pode ser comprido; uma imagem alta, assim, taparia a folha toda. */
export type Tipo = "texto" | "imagem";

/** Quanto da folha a marca ocupa, no máximo. */
const DA_FOLHA = { atravessada: 0.86, reta: 0.74 } as const;
/** A altura dela não passa disto do lado menor da folha: "X" não pode sair do tamanho da página. */
const MAIOR_ALTURA = { texto: 0.27, imagem: 0.5 } as const;

/** O meio dela é sempre o meio da folha. */
export interface NaFolha {
  largura: number;
  altura: number;
  /** Quanto ela sobe para a direita, em radianos. */
  angulo: number;
}

/** `razao`: a largura da marca dividida pela altura. */
export function naFolha(folha: { largura: number; altura: number }, razao: number, posicao: Posicao, tipo: Tipo): NaFolha {
  const angulo = posicao === "atravessada" ? Math.atan2(folha.altura, folha.largura) : 0;
  const [seno, cosseno] = [Math.sin(angulo), Math.cos(angulo)];
  const cabe = DA_FOLHA[posicao];
  // Inclinada, ela ocupa de lado `cosseno + seno / razao` da largura dela, e de alto, `seno + cosseno / razao`.
  const largura = Math.min(
    (folha.largura * cabe) / (cosseno + seno / razao),
    (folha.altura * cabe) / (seno + cosseno / razao),
    Math.min(folha.largura, folha.altura) * MAIOR_ALTURA[tipo] * razao,
  );
  return { largura, altura: largura / razao, angulo };
}

/** O mesmo lugar, na medida do arquivo: girada, cortada ou noutra unidade, a folha vista em pé tem a marca em pé. */
export function noArquivo(pagina: Pagina, razao: number, posicao: Posicao, tipo: Tipo): LugarDaMarca {
  const folha = tamanhoNaTela(pagina, 1);
  const { largura, altura, angulo } = naFolha(folha, razao, posicao, tipo);
  const [seno, cosseno] = [Math.sin(angulo), Math.cos(angulo)];
  /** Um canto dela, a partir do meio: na tela, para baixo é mais. */
  const canto = (x: number, y: number) =>
    pontoNaPagina(pagina, 1, { x: folha.largura / 2 + x * largura * cosseno + y * altura * seno, y: folha.altura / 2 - x * largura * seno + y * altura * cosseno });
  const [pe, direita, alto] = [canto(-0.5, 0.5), canto(0.5, 0.5), canto(-0.5, -0.5)];
  return { pagina: pagina.numero, conta: [direita.x - pe.x, direita.y - pe.y, alto.x - pe.x, alto.y - pe.y, pe.x, pe.y] };
}
