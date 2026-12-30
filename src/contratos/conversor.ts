// O contrato do PDF em Word e do PDF em Excel. O miolo é de src/conversor; as telas, de src/ferramentas.
import type { Giro } from "./pdf.ts";
import type { Bloco } from "./reconhecer.ts";

export interface PedidoDeWord {
  pdf: ArrayBuffer;
  senha?: string;
  /** Começam em 1. Sem isto, todas. */
  paginas?: number[];
  /**
   * O texto lido de uma página que é imagem, em pixels da imagem desenhada na escala dada. Sem isto, ela vai como imagem.
   * `giro` (o do `Exame`) diz quanto girar a página para o texto ficar em pé: a folha do Word sai virada. `inclinacao`
   * (a do `Exame`), quanto ela ainda está torta.
   */
  reconhecido?: (pagina: number) => Promise<{ blocos: Bloco[]; escala: number; giro?: Giro; inclinacao?: number } | null>;
  /** Chamado a cada página pronta. */
  aoAndar?: (prontas: number, total: number) => void;
  parar?: AbortSignal;
}

/** Um ponto que a pessoa deve olhar no Word. A tela escreve a frase a partir do motivo. */
export interface ValeConferir {
  pagina: number;
  motivo: "tabela-incerta" | "texto-reconhecido" | "ordem-incerta" | "desenho-virou-imagem" | "formula-virou-imagem" | "letra-trocada" | "pagina-nao-abriu" | "pagina-virou-imagem";
}

export interface WordPronto {
  arquivo: Blob;
  conferir: ValeConferir[];
}

export type PdfEmWord = (pedido: PedidoDeWord) => Promise<WordPronto>;

export interface PedidoDeExcel extends PedidoDeWord {
  /** Todas as tabelas numa aba só, uma embaixo da outra. Sem isto, cada uma tem a sua. */
  juntas?: boolean;
}

export interface ExcelPronto {
  /** `null` quando não há tabela nenhuma: não se faz uma planilha vazia. */
  arquivo: Blob | null;
  tabelas: number;
  conferir: ValeConferir[];
}

export type PdfEmExcel = (pedido: PedidoDeExcel) => Promise<ExcelPronto>;
