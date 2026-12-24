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
  /** O canto de baixo, à esquerda, quando a página não começa no zero (página recortada). */
  origem?: { x: number; y: number };
  /** Quanto vale um ponto desta página, quando não é 1/72 de polegada (folhas enormes). */
  unidade?: number;
}

/** Onde fica um texto inclinado: o canto de baixo, à esquerda, dele, o ângulo (graus, contra o relógio) e o tamanho. */
export interface Inclinado {
  x: number;
  y: number;
  angulo: number;
  comprimento: number;
  altura: number;
}

/** Um pedaço do texto, na ordem de leitura. */
export interface Trecho {
  texto: string;
  quadro: Quadro;
  /** O trecho termina a linha. */
  fimDaLinha: boolean;
  /** O jeito da letra. Ajuda a achar cada letra dentro do trecho. Sem isto, "sans-serif". */
  letra?: "serif" | "sans-serif" | "monospace";
  /** Só no texto que não está deitado na página. O `quadro` é então o retângulo reto em volta dele. */
  inclinado?: Inclinado;
}

/** Um lugar dentro do PDF. Sem `y`, o alto da página. Numa página deitada (giro 90 ou 270), quem diz a altura é o `x`. */
export interface Lugar {
  pagina: number;
  x?: number;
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
  /** O idioma que o PDF diz ter ("pt-BR", "en"). */
  idioma?: string | null;
}

/** Uma parte da página como quem fez o PDF a descreveu: um título, uma lista, uma figura com as palavras dela. */
export interface Marcado {
  /** O nome que o PDF dá: "H1", "P", "L", "LI", "Table", "TR", "TH", "TD", "Figure"… */
  papel: string;
  /** O que a figura mostra, em palavras. */
  descricao?: string;
  /** De que uma célula de título é título. */
  tituloDe?: "coluna" | "linha";
  /** `trechos`: de qual até qual (sem ela) dos que `texto` devolve, a partir de zero. */
  filhos: readonly (Marcado | { trechos: readonly [de: number, ate: number] })[];
}

export interface Estrutura {
  raiz: Marcado;
  /** Quantos trechos a página tinha quando isto se leu: com outro número, os de `filhos` já não são os mesmos. */
  trechos: number;
}

export interface PdfAberto {
  readonly paginas: number;
  readonly temSenha: boolean;
  /** Rejeita com ErroDaPagina quando só aquela página está estragada. */
  pagina(numero: number): Promise<Pagina>;
  /**
   * Desenha na tela dada. `escala` 1 = 1 ponto por pixel da tela. `parar` cancela sem erro.
   * `parte` desenha só aquele pedaço da página, e a tela fica do tamanho dele.
   * `semEstas` deixa fora da imagem algumas das anotações do arquivo, pelo `nome` que `anotacoesDoArquivo` dá: são as que
   * a tela desenha por cima. Sem isto, a imagem sai com todas (é o que serve às miniaturas e à impressão).
   */
  desenhar(numero: number, tela: HTMLCanvasElement, escala: number, parar?: AbortSignal, parte?: Quadro, semEstas?: readonly string[]): Promise<void>;
  /** Onde está cada anotação que veio no arquivo. Pode faltar. */
  anotacoesDoArquivo?(numero: number): Promise<{ nome: string; quadro: Quadro }[]>;
  /** Vazio quando a página é imagem (PDF escaneado). */
  texto(numero: number): Promise<Trecho[]>;
  /** Avisa quando o texto de uma página passa a ser outro: era imagem, e foi lida. Devolve como parar de ouvir. Pode faltar. */
  aoMudarTexto?(aviso: (numero: number) => void): () => void;
  /** O que é título, lista, tabela e figura na página, e em que ordem se lê. Nula quando o arquivo não diz. Pode faltar. */
  estrutura?(numero: number): Promise<Estrutura | null>;
  links(numero: number): Promise<Link[]>;
  sumario(): Promise<ItemDoSumario[]>;
  informacoes(): Promise<Informacoes>;
  /** Onde estão as fotos de uma página que já se desenhou inteira. Nula antes disso, ou quando o motor não sabe dizer. */
  fotos?(numero: number): readonly Quadro[] | null;
  /** Com duas páginas lado a lado, o PDF pede que a primeira fique sozinha, como uma capa. */
  primeiraSozinha?(): Promise<boolean>;
  /** O arquivo como ele era ao abrir, byte por byte. Serve à cópia de um PDF que não está mais no disco. Pode faltar. */
  bytes?(): Promise<Uint8Array>;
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
  /** Rejeita com ErroAoAbrir. `parar` desiste no meio, para um PDF que nunca acaba de abrir. */
  abrir(dados: ArrayBuffer, senha?: string, parar?: AbortSignal): Promise<PdfAberto>;
}
