// ONDE CADA ASSINATURA FICA. A tela, as miniaturas e o PDF usam esta mesma conta.
//
// Tudo se conta na folha como a pessoa a vê, já girada, a partir do alto e da esquerda, em 1/72 de polegada. Só no fim
// vira a medida que o arquivo guarda.
import { mover, type Folha } from "../../anotacoes/area/quadro-novo.ts";
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaPagina, type Caixa, type Ponto } from "../../leitura/medidas.ts";
import type { DesenhoNaPagina } from "../../ponte/montar.ts";
import type { Imagem, Qual } from "./imagem.ts";

export const CM = 72 / 2.54;

/** A largura com que cada uma nasce. */
const NASCE: Record<Qual, number> = { assinatura: 6 * CM, rubrica: 2 * CM };
const MENOR = CM;
/** Da beirada da folha até a rubrica das outras páginas. */
const DA_BEIRADA = CM;
/** Quanto os botões − e + mudam de cada vez. */
const PASSO = 1.15;

const razao = ({ largura, altura }: Pick<Imagem, "largura" | "altura">) => largura / altura;

/** Com esta largura, na proporção dela, sem ser pequena demais nem passar da folha. O canto do alto, à esquerda, fica. */
function comLargura(caixa: Pick<Caixa, "left" | "top">, largura: number, r: number, folha: Folha): Caixa {
  const width = Math.min(Math.max(largura, MENOR), folha.largura, folha.altura * r);
  return { left: caixa.left, top: caixa.top, width, height: width / r };
}

/** Uma nova, com o meio neste ponto da folha. */
export function nova(imagem: Imagem, qual: Qual, meio: Ponto, folha: Folha): Caixa {
  const c = comLargura({ left: 0, top: 0 }, NASCE[qual], razao(imagem), folha);
  return mover(c, meio.x - c.width / 2, meio.y - c.height / 2, folha);
}

/** Pelos botões: cresce ou diminui sem sair do meio dela. */
export function mudarTamanho(caixa: Caixa, maior: boolean, folha: Folha): Caixa {
  const c = comLargura(caixa, caixa.width * (maior ? PASSO : 1 / PASSO), caixa.width / caixa.height, folha);
  return mover(c, (caixa.width - c.width) / 2, (caixa.height - c.height) / 2, folha);
}

/** Por um dos cantos, na proporção. O canto oposto não sai do lugar. */
export function esticar(caixa: Caixa, { x, y }: { x: -1 | 1; y: -1 | 1 }, dx: number, dy: number, folha: Folha): Caixa {
  const r = caixa.width / caixa.height;
  const [direita, pe] = [caixa.left + caixa.width, caixa.top + caixa.height];
  // Até a beirada da folha, do lado para onde ela cresce.
  const cabe = Math.min(x > 0 ? folha.largura - caixa.left : direita, (y > 0 ? folha.altura - caixa.top : pe) * r);
  // Os dois lados puxam: vale o quanto se andou na diagonal dela.
  const quer = caixa.width * (1 + (x * dx * caixa.width + y * dy * caixa.height) / (caixa.width ** 2 + caixa.height ** 2));
  const width = Math.min(Math.max(quer, MENOR), Math.max(cabe, MENOR));
  const height = width / r;
  return { left: x > 0 ? caixa.left : direita - width, top: y > 0 ? caixa.top : pe - height, width, height };
}

/** O lugar da rubrica em qualquer folha: a distância até as duas beiradas mais perto dela. */
export interface Ancora {
  aDireita: boolean;
  embaixo: boolean;
  deLado: number;
  doAlto: number;
  largura: number;
}
export const CANTO: Ancora = { aDireita: true, embaixo: true, deLado: DA_BEIRADA, doAlto: DA_BEIRADA, largura: NASCE.rubrica };

export function ancorar({ left, top, width, height }: Caixa, folha: Folha): Ancora {
  const [direita, pe] = [folha.largura - left - width, folha.altura - top - height];
  const [aDireita, embaixo] = [direita < left, pe < top];
  return { aDireita, embaixo, deLado: aDireita ? direita : left, doAlto: embaixo ? pe : top, largura: width };
}

export function naFolha({ aDireita, embaixo, deLado, doAlto, largura }: Ancora, imagem: Imagem, folha: Folha): Caixa {
  const c = comLargura({ left: 0, top: 0 }, largura, razao(imagem), folha);
  // Numa folha menor, ela encosta na beirada em vez de sair.
  return mover(c, aDireita ? folha.largura - deLado - c.width : deLado, embaixo ? folha.altura - doAlto - c.height : doAlto, folha);
}

/** O mesmo lugar, na medida do arquivo. O desenho gira junto com a página, para ficar em pé quando ela é vista. */
export function noArquivo(pagina: Pagina, { left, top, width, height }: Caixa): Omit<DesenhoNaPagina, "imagem"> {
  const unidade = pagina.unidade ?? 1;
  return { pagina: pagina.numero, ...pontoNaPagina(pagina, 1, { x: left, y: top + height }), largura: width / unidade, altura: height / unidade, giro: pagina.giro };
}
