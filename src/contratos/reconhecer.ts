// O contrato de reconhecer o texto de uma página que é imagem. Quem implementa é src/reconhecer (parte 1e); quem usa
// são "Reconhecer o texto" e "PDF em Word" (etapa 4).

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
