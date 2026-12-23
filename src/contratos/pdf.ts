// O contrato entre as telas e quem desenha as páginas. As telas só conhecem isto: assim dá para trocar o motor
// (hoje, o PDF.js) sem refazer nenhuma. Quem implementa é src/leitura/motor (parte 1b).
//
// AS MEDIDAS: tudo em pontos do PDF (1/72 de polegada), com a origem embaixo, à esquerda, na página sem giro.
// É a medida que o arquivo usa, e por isso a mesma da oficina (Rust) e das anotações. A conversão para a tela
// mora só em src/leitura.

/** Um retângulo na página. Sempre x1 < x2 e y1 < y2. */
export interface Quadro {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type Giro = 0 | 90 | 180 | 270;

export interface Pagina {
  /** Começa em 1, como a pessoa vê. */
  numero: number;
  largura: number;
  altura: number;
  giro: Giro;
}

/** Um pedaço do texto, na ordem de leitura. */
export interface Trecho {
  texto: string;
  quadro: Quadro;
  /** O trecho termina a linha. */
  fimDaLinha: boolean;
}

/** Um lugar dentro do PDF. Sem `y`, o alto da página. */
export interface Lugar {
  pagina: number;
  y?: number;
}

export interface ItemDoSumario {
  titulo: string;
  lugar: Lugar | null;
  filhos: ItemDoSumario[];
}

export type Link = { quadro: Quadro } & ({ tipo: "dentro"; lugar: Lugar } | { tipo: "fora"; endereco: string });

export interface Informacoes {
  titulo: string | null;
  autor: string | null;
  criado: string | null;
  mudado: string | null;
}

export interface PdfAberto {
  readonly paginas: number;
  readonly temSenha: boolean;
  /** Rejeita com ErroDaPagina quando só aquela página está estragada. */
  pagina(numero: number): Promise<Pagina>;
  /** Desenha na tela dada. `escala` 1 = 1 ponto por pixel da tela. `parar` cancela sem erro. */
  desenhar(numero: number, tela: HTMLCanvasElement, escala: number, parar?: AbortSignal): Promise<void>;
  /** Vazio quando a página é imagem (PDF escaneado). */
  texto(numero: number): Promise<Trecho[]>;
  links(numero: number): Promise<Link[]>;
  sumario(): Promise<ItemDoSumario[]>;
  informacoes(): Promise<Informacoes>;
  fechar(): Promise<void>;
}

export type MotivoDoErro = "pede-senha" | "senha-errada" | "estragado" | "outro";

export class ErroAoAbrir extends Error {
  constructor(
    readonly motivo: MotivoDoErro,
    mensagem = motivo as string,
  ) {
    super(mensagem);
    this.name = "ErroAoAbrir";
  }
}

export class ErroDaPagina extends Error {
  constructor(readonly numero: number) {
    super(`A página ${numero} não abriu`);
    this.name = "ErroDaPagina";
  }
}

export interface MotorDeTela {
  /** Rejeita com ErroAoAbrir. */
  abrir(dados: ArrayBuffer, senha?: string): Promise<PdfAberto>;
}
