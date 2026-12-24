// O contrato de reconhecer o texto de uma página que é imagem. Quem implementa é src/reconhecer (parte 1e); quem usa
// são "Reconhecer o texto" e "PDF em Word" (etapa 4).

import type { Giro } from "./pdf.ts";

export const IDIOMAS = ["por", "spa", "eng", "fra"] as const;
export type Idioma = (typeof IDIOMAS)[number];

/** Uma palavra lida, em pixels da imagem recebida, com a origem no alto, à esquerda. */
export interface Palavra {
  texto: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** De 0 a 100. O que fica baixo vira "Vale conferir". */
  certeza: number;
}

export interface Linha {
  palavras: Palavra[];
}

/** Um bloco de texto da página, na ordem de leitura. */
export interface Bloco {
  linhas: Linha[];
}

export interface Leitor {
  /** `parar` cancela. Várias chamadas ao mesmo tempo são divididas entre os trabalhadores. */
  ler(imagem: ImageBitmap | Blob, idioma: Idioma, parar?: AbortSignal): Promise<Bloco[]>;
  fechar(): Promise<void>;
}

/** O que se descobriu sobre a imagem ao arrumá-la para ler. */
export interface Exame {
  /** Quanto girar a imagem, no sentido do relógio, para o texto ficar em pé. 180 é de cabeça para baixo. */
  giro: Giro;
  /** A torção que sobra, em graus: positiva quando as linhas descem para a direita. */
  inclinacao: number;
}

export interface PaginaLida extends Exame {
  blocos: Bloco[];
}

/** O leitor que src/reconhecer entrega: o `Leitor`, dizendo também como a imagem estava. */
export interface LeitorDePaginas extends Leitor {
  /** Quantas páginas são lidas ao mesmo tempo. Quem tem muitas não precisa desenhar mais que isso de cada vez. */
  readonly trabalhadores: number;
  lerPagina(imagem: ImageBitmap | Blob, idioma: Idioma, parar?: AbortSignal): Promise<PaginaLida>;
}

/** Uma linha lida, já no lugar dela na página: em pontos do PDF, sem o giro. O mesmo de caixas/oficina/src/reconhecido.rs. */
export interface LinhaLida {
  /** Onde a linha começa: o ponto em que a primeira letra se apoia. */
  x: number;
  y: number;
  /** Para onde o texto corre, em graus, no sentido contrário ao do relógio. */
  angulo: number;
  /** O tamanho da letra. */
  tamanho: number;
  /** Cada palavra, a que distância do começo da linha ela está e quanto mede. */
  palavras: [texto: string, de: number, mede: number][];
}
