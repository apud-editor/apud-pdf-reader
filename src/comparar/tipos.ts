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
 * - `numeracao`: daqui em diante, os números das cláusulas (ou das figuras, das notas) andaram. O texto delas é o mesmo.
 * - `figura`: uma imagem ou um desenho não é mais o mesmo.
 */
export type TipoDaMudanca = "trocou" | "entrou" | "saiu" | "mudou-de-lugar" | "numeracao" | "figura";

export interface Mudanca {
  tipo: TipoDaMudanca;
  antigo: Lado;
  novo: Lado;
}

/** Por que uma página ficou fora da comparação, inteira ou em parte. */
export type MotivoDeFora =
  /** Não se leu: está estragada. */
  | "nao-abriu"
  /** É uma imagem, e o texto dela não foi reconhecido. */
  | "imagem"
  /** Tem letras que o PDF desenha sem dizer quais são. */
  | "letras";

export interface DeFora {
  qual: Qual;
  pagina: number;
  motivo: MotivoDeFora;
}

export interface Resultado {
  /** Na ordem do texto. */
  mudancas: readonly Mudanca[];
  /** Diferenças numa página que era imagem: pode ser mudança, e pode ser uma letra lida errado. */
  conferir: readonly Mudanca[];
  fora: readonly DeFora[];
  /** Os dois não têm quase nada em comum: as listas vêm vazias. */
  nadaEmComum: boolean;
  /** As figuras também foram comparadas. */
  comFiguras: boolean;
  /** Um dos dois tem comentários, grifos, rabiscos ou carimbos de alguém: eles não se comparam. */
  comAnotacoes: boolean;
  /** Pontos que se correspondem nos dois, em ordem, para eles rolarem juntos: posições contadas em folhas. */
  pares: readonly (readonly [antigo: number, novo: number])[];
}
