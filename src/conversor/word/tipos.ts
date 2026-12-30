// O que passa de quem monta os pedaços para quem os põe nas páginas.
import type { Letra, Paragrafo, Parada } from "./estilos.ts";

/** Um ponto vale dez pixels enquanto se mede: assim nada se arredonda, e só na hora de imprimir a folha encolhe. */
export const PT = 10;
export const px = (pt: number) => `${Math.round(pt * PT * 100) / 100}px`;

/** O que não deu para fazer igual. */
export type Falta = "grafico" | "desenho" | "figura" | "formula" | "anexo" | "numero";

/** Onde fica um desenho solto na página. */
export interface Posicao {
  de: string;
  alinhar?: string;
  onde?: number;
  /** Em parte do tamanho da página ou da margem. */
  parte?: number;
}
export interface Solto {
  e: HTMLElement;
  largura: number;
  altura: number;
  h: Posicao;
  v: Posicao;
  volta: "nada" | "lado" | "embaixo";
  atras: boolean;
  /** De quem está na frente para quem está atrás. */
  ordem: number;
  longe: { cima: number; direita: number; baixo: number; esquerda: number };
}

export interface Info {
  p?: Paragrafo;
  comOProximo?: boolean;
  junto?: boolean;
  semViuva?: boolean;
  quebraAntes?: boolean;
  /** Só numa linha de tabela. */
  inteira?: boolean;
  colunas?: number[];
  /** Continua um que começou na coluna de antes. */
  continua?: boolean;
  tabela?: TabelaPronta;
}

export interface TabelaPronta {
  casca: HTMLTableElement;
  cabeca: HTMLTableRowElement[];
}

export interface Margens {
  cima: number;
  direita: number;
  baixo: number;
  esquerda: number;
  cabeca: number;
  pe: number;
  /** Margens que não cedem lugar ao cabeçalho. */
  cimaFixa: boolean;
  baixoFixa: boolean;
}
export interface Secao {
  largura: number;
  altura: number;
  margens: Margens;
  tipo: "nextPage" | "continuous" | "evenPage" | "oddPage" | "nextColumn";
  colunas: { largura: number; vao: number }[];
  linhaEntre: boolean;
  /** Pela página: "default", "first", "even". */
  cabecas: Record<string, string>;
  pes: Record<string, string>;
  primeiraDiferente: boolean;
  comeca: number | null;
  formato: string | null;
  naAltura: string;
  bordas: Element | null;
}

export type Item =
  | { tipo: "bloco"; e: HTMLElement }
  | { tipo: "linhas"; tabela: TabelaPronta; linhas: HTMLTableRowElement[] }
  | { tipo: "quebra"; onde: "pagina" | "coluna" }
  | { tipo: "secao"; secao: Secao; numero: number };

export interface Onde {
  /** A parte do arquivo, para achar as figuras e os endereços. */
  parte: string;
  /** Quanto cabe de lado a lado, em pontos. */
  largura: number;
  lugar: "corpo" | "cabeca" | "nota" | "caixa";
  paragrafo?: Paragrafo;
  letra?: Letra;
  /** Texto de cor automática, aqui, sai branco. */
  escuro?: boolean;
  naTabela?: boolean;
  /** O número da nota que se está escrevendo. */
  nota?: string;
}

export type { Parada };
