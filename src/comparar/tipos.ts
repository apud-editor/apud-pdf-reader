// COMPARAR DOIS PDFS: o que entra, o que sai. Quem usa chama `comparar`, em index.ts.
import type { Lugar, Quadro } from "../contratos/pdf.ts";

export type Qual = "antigo" | "novo";

/** Um pedaço de linha para riscar ou sublinhar. */
export interface Marca {
  pagina: number;
  quadro: Quadro;
}

/** Um lado de uma mudança. Vazio (sem texto e sem marcas) quando naquele PDF não há nada: o `lugar` diz onde seria. */
export interface Lado {
  texto: string;
  marcas: readonly Marca[];
  lugar: Lugar;
}

/**
 * - `trocou`: isto virou aquilo.
 * - `entrou`, `saiu`: só está num dos dois.
 * - `mudou-de-lugar`: o trecho é o mesmo, e está em outro ponto do texto.
 * - `mudou-de-coluna`: é o mesmo, na mesma linha, em outra coluna: da Entrada para a Saída, do Sim para o Não.
 * - `numeracao`: daqui em diante, os números das cláusulas (ou das figuras, das notas) andaram. O texto delas é o mesmo.
 * - `riscado`: o texto é o mesmo, e num dos dois tem um traço por cima.
 * - `coberto`: o texto é o mesmo, e num dos dois não se vê: tem uma caixa por cima, ou é da cor do papel.
 * - `link`: o texto é o mesmo, e o endereço para onde ele leva é outro.
 * - `sinal`: a bolinha, o quadradinho ou o desenho pequeno junto do texto não é mais o mesmo.
 * - `figura`: uma imagem ou um desenho não é mais o mesmo.
 * - `em-branco`: uma página em branco que só um dos dois tem.
 * - `aparencia`: as palavras são as mesmas, e a página, vista, não é.
 */
export type TipoDaMudanca = "trocou" | "entrou" | "saiu" | "mudou-de-lugar" | "mudou-de-coluna" | "numeracao" | "riscado" | "coberto" | "link" | "sinal" | "figura" | "em-branco" | "aparencia";

/** Por que uma mudança pode não ser uma. */
export type Duvida =
  /** Pode ser só uma letra lida errado, numa página que era imagem. */
  | "leitura"
  /** Está ao lado de uma página que não se leu: pode estar nela. */
  | "ao-lado"
  /** As palavras são as mesmas, e o desenho delas não. */
  | "desenho"
  /** Pode ser a mesma figura, salva de outro jeito. */
  | "figura"
  /** O outro programa pode ter arrumado a linha do jeito dele. */
  | "lugar";

export interface Mudanca {
  tipo: TipoDaMudanca;
  antigo: Lado;
  novo: Lado;
  /** Em qual dos dois está `riscado`, ou `coberto`, ou a página a mais. */
  em?: Qual;
  /** Só nas que valem conferir. */
  duvida?: Duvida;
}

/** Por que uma página ficou fora da comparação, inteira ou em parte. */
export type MotivoDeFora =
  /** Não se leu: está estragada. */
  | "nao-abriu"
  /** Leu-se até um ponto, e dali em diante não. */
  | "pela-metade"
  /** É uma imagem, e o texto dela não foi reconhecido. */
  | "imagem"
  /** É uma imagem, e só uma parte do que está escrito nela foi reconhecida. */
  | "em-parte"
  /** Tem letras que o PDF desenha sem dizer quais são. */
  | "letras"
  /** É uma imagem, e o texto dela foi reconhecido: pode faltar, ou sobrar, uma palavra. */
  | "reconhecida"
  /** Tem outra letra, ou outro arranjo: as palavras se compararam, e o desenho da página não. */
  | "so-palavras";

export interface DeFora {
  qual: Qual;
  pagina: number;
  motivo: MotivoDeFora;
}

/** O que os dois, ou um deles, têm e não entrou na comparação. */
export type NaoComparado = "figuras" | "anotacoes" | "links" | "anexos";

export interface Resultado {
  /** Na ordem do texto. */
  mudancas: readonly Mudanca[];
  /** O que pode ser mudança, e pode ser só o jeito de um dos dois: uma letra lida errado numa imagem, uma foto salva de novo. */
  conferir: readonly Mudanca[];
  fora: readonly DeFora[];
  /** Os dois não têm quase nada em comum: as listas vêm vazias. */
  nadaEmComum: boolean;
  naoComparados: readonly NaoComparado[];
  /** Pontos que se correspondem nos dois, em ordem, para eles rolarem juntos: posições contadas em folhas. */
  pares: readonly (readonly [antigo: number, novo: number])[];
}

/** Só isto permite dizer que o texto dos dois é igual: tudo se leu, tudo se comparou, e nada ficou em dúvida. */
export const saoIguais = (r: Resultado) => !(r.mudancas.length + r.conferir.length + r.fora.length + r.naoComparados.length) && !r.nadaEmComum;
