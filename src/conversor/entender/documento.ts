// O que se entendeu do PDF, no meio do caminho: não sabe nada de PDF nem de Word. É o que os testes do "entender" conferem.
import type { ValeConferir } from "../../contratos/conversor.ts";
import type { Imagem } from "../ler/index.ts";
import type { Comentario, LetraLida, LinkLido } from "../ler/tipos.ts";

export interface Estilo {
  letra: LetraLida;
  tamanho: number;
  cor: string;
  sublinhado?: boolean;
  riscado?: boolean;
  posicao?: "sobre" | "sob";
  fundo?: string;
  grifo?: string;
  /** Está sobre uma faixa colorida presa à folha. */
  sobreFaixa?: boolean;
  link?: LinkLido;
  comentarios?: number[];
}

/** Uma fórmula que o texto não consegue mostrar, desenhada, no meio da frase. */
export interface FormulaNaLinha {
  tipo: "formula";
  imagem: Imagem;
  largura: number;
  altura: number;
  /** Quanto dela fica abaixo da linha em que as letras se apoiam. */
  desce: number;
  /** As palavras dela. */
  alt: string;
  /** O da frase em volta: o tamanho da letra, o link, os comentários. */
  estilo: Estilo;
}

export type Trecho = { tipo: "texto"; texto: string; estilo: Estilo } | FormulaNaLinha | { tipo: "quebra" } | { tipo: "tab" } | { tipo: "nota"; nota: number };

export type Alinhamento = "esquerda" | "direita" | "centro" | "justificado";

export interface Borda {
  cor: string;
  grossura: number;
}

export interface Paragrafo {
  tipo: "paragrafo";
  papel: "texto" | "titulo" | "lista" | "legenda" | "sumario";
  /** Do título (1 a 6) ou da lista (0 é o de fora). */
  nivel: number;
  /** Em qual lista de `Documento.listas` está. */
  lista?: number;
  trechos: Trecho[];
  /** Nulo: não deu para saber; vale o do texto comum. */
  alinhamento: Alinhamento | null;
  recuo: { esquerda: number; primeira: number };
  /** O espaço, em pontos, entre este bloco e o de cima. Nulo: o do estilo. */
  antes: number | null;
  /** O espaço até o bloco de baixo, só quando é menor que o do estilo. */
  depois?: number;
  /** A distância entre as linhas dividida pelo tamanho da letra. Nulo quando há uma linha só. */
  entrelinha: number | null;
  fundo?: string;
  moldura?: Borda;
  /** O texto está num quadro: da margem até ele, dos dois lados, e do quadro até o texto. */
  quadro?: { esquerda: number; direita: number; lado: number; cima: number; baixo: number };
  /** Há um traço de lado a lado logo abaixo. */
  tracoAbaixo?: Borda & { vao: number };
  /** Onde, a partir da margem, ficam as paradas da tabulação. */
  paradas?: { x: number; pontilhada: boolean; /** Até ela, um traço: é uma linha para assinar. */ riscada?: boolean }[];
  novaPagina?: boolean;
  novaColuna?: boolean;
  /** Os lugares para onde os links de dentro apontam. */
  ancoras?: string[];
  pagina: number;
}

export interface Celula {
  blocos: Bloco[];
  colunas: number;
  linhas: number;
  fundo?: string;
  bordas: { cima: Borda | null; baixo: Borda | null; esquerda: Borda | null; direita: Borda | null };
  meio?: boolean;
  /** O vão até o texto, quando não é o da tabela. */
  folga?: { esquerda: number; direita: number };
}

export interface LinhaDaTabela {
  altura: number;
  cabecalho: boolean;
  /** Só as células que começam nesta linha. */
  celulas: Celula[];
}

export interface Tabela {
  tipo: "tabela";
  /** Não é tabela para quem lê: só põe lado a lado o que está lado a lado na página. */
  soLugar?: boolean;
  larguras: number[];
  recuo: number;
  linhas: LinhaDaTabela[];
  /** O vão entre a borda e o texto. */
  folga: { cima: number; baixo: number; lado: number };
  antes: number | null;
  novaPagina?: boolean;
  novaColuna?: boolean;
  ancoras?: string[];
  pagina: number;
}

export interface Figura {
  tipo: "figura";
  imagem: Imagem;
  largura: number;
  altura: number;
  alinhamento: Alinhamento;
  recuo: number;
  /** O que a figura mostra, para quem não a vê: a descrição do PDF e as palavras que estão nela. */
  alt: string;
  /** O número da fórmula, "(1.3)": continua texto, na linha dela. */
  numero?: {
    trechos: Trecho[];
    aEsquerda: boolean;
    /** Da margem até onde ele acaba, e até o meio da fórmula. */
    fim: number;
    meio: number;
    /** Quanto a fórmula passa para baixo da linha dele. */
    desce: number;
  };
  /** Presa a um lugar da página, e não no meio do texto. */
  solta?: { x: number; y: number; atras: boolean };
  comentarios?: number[];
  antes: number | null;
  novaPagina?: boolean;
  novaColuna?: boolean;
  ancoras?: string[];
  pagina: number;
}

export type Bloco = Paragrafo | Tabela | Figura;

export type FormatoDoNumero = "decimal" | "decimal0" | "letra" | "LETRA" | "romano" | "ROMANO";

export interface NivelDaLista {
  /** O sinal, ou nulo quando é numerada. */
  sinal: string | null;
  formato: FormatoDoNumero;
  /** "%." ou "(%)": onde o número entra. */
  modelo: string;
  inicio: number;
  /** Da margem até o marcador, e do marcador até o texto. */
  recuo: number;
  vao: number;
}

export type PedacoDaMargem = { tipo: "texto"; texto: string; estilo: Estilo } | { tipo: "pagina" } | { tipo: "paginas" };

/** Uma linha do cabeçalho ou do rodapé: o que fica à esquerda, no meio e à direita. */
export interface LinhaDaMargem {
  esquerda: PedacoDaMargem[];
  centro: PedacoDaMargem[];
  direita: PedacoDaMargem[];
  estilo: Estilo;
  /** O traço de lado a lado que a separa do texto. */
  traco?: { onde: "cima" | "baixo"; borda: Borda; vao: number };
}

export interface Margem {
  todas: LinhaDaMargem[];
  /** Só quando as páginas pares são diferentes. */
  pares: LinhaDaMargem[] | null;
  /** Só quando a primeira página da seção é diferente. */
  primeira: LinhaDaMargem[] | null;
}

export interface Secao {
  largura: number;
  altura: number;
  margens: { cima: number; baixo: number; esquerda: number; direita: number; cabecalho: number; rodape: number };
  colunas: { quantas: number; vao: number };
  /** Continua na mesma página da anterior: só mudou o número de colunas. */
  continua: boolean;
  numeracao: { inicio: number | null; formato: FormatoDoNumero } | null;
  cabecalho: Margem | null;
  rodape: Margem | null;
  blocos: Bloco[];
}

export interface EstiloDoParagrafo {
  estilo: Estilo;
  alinhamento: Alinhamento;
  entrelinha: number | null;
  antes: number;
  depois: number;
}

export interface Documento {
  titulo: string | null;
  autor: string | null;
  idioma: string;
  normal: EstiloDoParagrafo;
  /** Do nível 1 em diante; nulo onde o PDF não usa aquele nível. */
  titulos: (EstiloDoParagrafo | null)[];
  legenda: EstiloDoParagrafo | null;
  lista: EstiloDoParagrafo | null;
  secoes: Secao[];
  listas: NivelDaLista[][];
  notas: { blocos: Paragrafo[] }[];
  numeracaoDasNotas: { inicio: number; porPagina: boolean };
  comentarios: Comentario[];
  conferir: ValeConferir[];
}

/** O que tem letra, link e comentário: tudo menos a quebra, a tabulação e a chamada de nota. */
export const temEstilo = (t: Trecho): t is Extract<Trecho, { estilo: Estilo }> => t.tipo === "texto" || t.tipo === "formula";

export const textoDo = (p: { trechos: Trecho[] }) => p.trechos.map((t) => (t.tipo === "texto" ? t.texto : t.tipo === "formula" ? t.alt : t.tipo === "nota" ? "" : " ")).join("");

/** Os blocos um depois do outro, sem as tabelas que só servem para pôr lado a lado. */
export const emFila = (blocos: readonly Bloco[]): Bloco[] => blocos.flatMap((b) => (b.tipo === "tabela" && b.soLugar ? b.linhas.flatMap((l) => l.celulas.flatMap((c) => emFila(c.blocos))) : [b]));
