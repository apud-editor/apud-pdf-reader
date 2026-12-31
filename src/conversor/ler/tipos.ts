// O que se lê de uma página, antes de entender qualquer coisa. Os testes do "entender" montam isto à mão.
//
// AS MEDIDAS: pontos (1/72 de polegada), com a origem no alto, à esquerda, da página como a pessoa a vê.

import type { FiguraPedida } from "../entender/separar.ts";

export interface Caixa {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A letra (fonte) de um pedaço, como o PDF a chama. */
export interface LetraLida {
  nome: string;
  negrito: boolean;
  italico: boolean;
  serifa: boolean;
  mono: boolean;
  /** Não veio no PDF: quem a desenha é uma parecida, do leitor ou do computador. */
  deReserva?: true;
}

/** Letras seguidas, na mesma linha, com a mesma cara. */
export interface Pedaco {
  texto: string;
  /** Onde começa cada letra do texto, e onde a última termina: sempre `texto.length + 1`. */
  xs: number[];
  /** A linha em que as letras se apoiam. */
  base: number;
  tamanho: number;
  letra: LetraLida;
  /** Seis dígitos, sem o #. */
  cor: string;
  /** O pedaço da estrutura do PDF de que faz parte. */
  marca: string | null;
  /** O PDF diz que é enfeite da página: cabeçalho, rodapé. */
  enfeite?: boolean;
  /** Escrito mais de um grau torto em relação à maior parte da página. */
  torto?: boolean;
  /** Para onde vai a escrita de um pedaço torto, em radianos: `xs` são distâncias nesta direção. */
  angulo?: number;
  /** Está na página, mas não aparece: é o texto reconhecido por trás de uma imagem. */
  invisivel?: boolean;
  /** O pedido do desenho que o escreveu. */
  op: number;
  /** Os outros pedidos, quando foi escrito aos poucos: são todos precisos para desenhá-lo inteiro. */
  outrosOps?: number[];
  /** Bloco e linha que o reconhecimento de texto achou. */
  lido?: { bloco: number; linha: number };
  sublinhado?: boolean;
  riscado?: boolean;
  /** A cor que está pintada atrás só deste trecho. */
  fundo?: string;
  /** Está sobre uma faixa colorida que fica presa à folha: uma letra clara continua clara. */
  sobreFaixa?: boolean;
  /** A cor do grifo da pessoa. */
  grifo?: string;
  link?: LinkLido;
  /** Os comentários presos a este trecho. */
  comentarios?: number[];
  /** Não é texto: é a chamada desta nota de rodapé. */
  nota?: number;
  /** Não é texto: é uma fórmula que o texto não consegue mostrar, e vai como imagem nesta linha. */
  formula?: FiguraPedida;
  /** É de uma fórmula que continua texto: o número pequeno é índice ou expoente, e não a chamada de uma nota. */
  deFormula?: boolean;
}

export type LinkLido = { fora: string } | { dentro: { pagina: number; y: number | null } };

/** Um traço reto, deitado ou em pé. */
export interface Traco {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  grossura: number;
  cor: string;
  op: number;
  marca: string | null;
}

/** Um retângulo pintado. */
export interface Fundo extends Caixa {
  cor: string;
  op: number;
  marca: string | null;
}

/** Qualquer outro desenho: curva, linha torta, degradê. */
export interface Desenho extends Caixa {
  op: number;
  marca: string | null;
  /** Um traço branco: só se vê se houver uma cor debaixo dele. */
  branco?: boolean;
  /** É um retângulo de cantos redondos: a cor de dentro e a da linha, se tiver. */
  redondo?: { cor: string | null; linha: { cor: string; grossura: number } | null };
}

export interface ImagemLida extends Caixa {
  op: number;
  marca: string | null;
  /** Quantos pontos da imagem cabem em 1 ponto da página. */
  densidade: number;
}

/** Um nó da estrutura que alguns PDFs guardam por dentro. */
export interface No {
  papel: string;
  filhos: (No | { marca: string })[];
  alt?: string;
  linhas?: number;
  colunas?: number;
}

export interface Comentario {
  pagina?: number;
  numero: number;
  texto: string;
  autor: string;
  data: Date | null;
  /** Onde ele se prende, quando não é a um trecho grifado. */
  ponto: { x: number; y: number } | null;
}

/** Um rabisco da pessoa (tinta, seta, forma): vai como imagem, no lugar. */
export interface Rabisco extends Caixa {
  anotacao: string;
}

export interface PaginaLida {
  numero: number;
  largura: number;
  altura: number;
  textos: Pedaco[];
  tracos: Traco[];
  fundos: Fundo[];
  desenhos: Desenho[];
  imagens: ImagemLida[];
  estrutura: No | null;
  comentarios: Comentario[];
  rabiscos: Rabisco[];
  /** Não se leu desenho nenhum nesta página, e o PDF.js reclamou. A que está em branco de verdade não reclama. */
  estragada: boolean;
}

export interface ItemDoSumarioLido {
  titulo: string;
  nivel: number;
  pagina: number | null;
}

export interface SobreOPdf {
  titulo: string | null;
  autor: string | null;
  /** Como "pt-BR". Nulo quando o PDF não diz. */
  idioma: string | null;
  sumario: ItemDoSumarioLido[];
}

export const largura = (c: Caixa) => c.x2 - c.x1;
export const altura = (c: Caixa) => c.y2 - c.y1;
export const area = (c: Caixa) => Math.max(0, largura(c)) * Math.max(0, altura(c));
export const juntar = (a: Caixa, b: Caixa): Caixa => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) });
export const juntarTodas = (cs: Caixa[]): Caixa => cs.reduce((a, c) => juntar(a, c), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
export const encostam = (a: Caixa, b: Caixa, folga = 0) => a.x1 <= b.x2 + folga && b.x1 <= a.x2 + folga && a.y1 <= b.y2 + folga && b.y1 <= a.y2 + folga;
export const contem = (fora: Caixa, x: number, y: number, folga = 0) => x >= fora.x1 - folga && x <= fora.x2 + folga && y >= fora.y1 - folga && y <= fora.y2 + folga;
export const intersecao = (a: Caixa, b: Caixa): Caixa => ({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) });

/** O espaço que as letras ocupam, da ponta do "h" ao pé do "p". */
export function caixaDo(p: Pedaco): Caixa {
  return { x1: p.xs[0]!, y1: p.base - p.tamanho * 0.75, x2: p.xs[p.xs.length - 1]!, y2: p.base + p.tamanho * 0.22 };
}

export function recortar(p: Pedaco, de: number, ate: number): Pedaco {
  return { ...p, texto: p.texto.slice(de, ate), xs: p.xs.slice(de, ate + 1) };
}

/** Parte os pedaços nas bordas da caixa e muda só o que está dentro dela. */
export function mudarDentro(textos: Pedaco[], dentro: Caixa, mudar: (p: Pedaco) => void): Pedaco[] {
  const saida: Pedaco[] = [];
  for (const p of textos) {
    const c = caixaDo(p);
    const meio = p.base - p.tamanho * 0.3;
    if (p.torto || meio < dentro.y1 || meio > dentro.y2 || c.x2 <= dentro.x1 || c.x1 >= dentro.x2) {
      saida.push(p);
      continue;
    }
    const cabe = (i: number) => {
      const x = (p.xs[i]! + p.xs[i + 1]!) / 2;
      return x >= dentro.x1 && x <= dentro.x2;
    };
    let i = 0;
    while (i < p.texto.length) {
      const sim = cabe(i);
      let j = i + 1;
      while (j < p.texto.length && cabe(j) === sim) j++;
      const parte = i === 0 && j === p.texto.length ? p : recortar(p, i, j);
      if (sim) mudar(parte);
      saida.push(parte);
      i = j;
    }
  }
  return saida;
}
