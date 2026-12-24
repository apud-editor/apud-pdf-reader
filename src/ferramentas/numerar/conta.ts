// ONDE CADA NÚMERO VAI, E O QUE ESTÁ ESCRITO NELE. A prévia e o PDF usam esta mesma conta.
//
// Tudo se conta na folha como a pessoa a vê, já girada, a partir do alto e da esquerda, em 1/72 de polegada. Só no fim
// vira a medida que o arquivo guarda.
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaPagina, tamanhoNaTela } from "../../leitura/medidas.ts";
import type { NumeroNaPagina } from "../../ponte/montar.ts";

export type Lugar = `${"em-cima" | "embaixo"}-${"esquerda" | "meio" | "direita"}`;
export type Como = "numero" | "de-tantas" | "pagina";

export interface Opcoes {
  lugar: Lugar;
  como: Como;
  comecar: number;
  primeiro: number;
}

/** Numa folha A4. Nas maiores e nas menores, tudo cresce e diminui junto. */
const LETRA = 10;
const AO_LADO = 36;
/** Da beirada até o meio da altura do número. */
const ATE_A_BEIRADA = 50;
const LADO_DA_A4 = 595;

/** A largura de cada letra da Helvetica, em milésimos do tamanho. São só as que aparecem aqui. */
const LARGURAS: Record<string, number> = { " ": 278, i: 222, P: 667 };
export const larguraDo = (texto: string) => [...texto].reduce((soma, letra) => soma + (LARGURAS[letra] ?? 556), 0) / 1000;
/** Da linha de baixo até o meio de um algarismo. */
const MEIO_DO_ALGARISMO = 0.355;

/** As opções que valem para um PDF deste tamanho: num de uma página, começa nela. */
export const queValem = (opcoes: Opcoes, total: number): Opcoes => ({ ...opcoes, comecar: Math.min(opcoes.comecar, total) });

/** O que se escreve na página `n`. Nulo nas que ficam sem número. */
export function textoDa(n: number, total: number, { como, comecar, primeiro }: Opcoes): string | null {
  if (n < comecar) return null;
  const numero = primeiro + n - comecar;
  if (como === "de-tantas") return `${numero} de ${primeiro + total - comecar}`;
  return como === "pagina" ? `Página ${numero}` : `${numero}`;
}

export interface NaFolha {
  /** Onde o texto começa, e a linha em que ele se apoia. */
  x: number;
  y: number;
  largura: number;
  tamanho: number;
  /** O meio da altura dos algarismos. */
  meio: number;
}

export function naFolha({ largura, altura }: { largura: number; altura: number }, texto: string, lugar: Lugar): NaFolha {
  const vezes = Math.min(4, Math.max(0.5, Math.min(largura, altura) / LADO_DA_A4));
  const tamanho = LETRA * vezes;
  const doTexto = larguraDo(texto) * tamanho;
  const [deCima, deLado] = [lugar.startsWith("em-cima"), lugar.split("-").at(-1)];
  const x = deLado === "esquerda" ? AO_LADO * vezes : deLado === "meio" ? (largura - doTexto) / 2 : largura - AO_LADO * vezes - doTexto;
  const meio = deCima ? ATE_A_BEIRADA * vezes : altura - ATE_A_BEIRADA * vezes;
  return { x, y: meio + MEIO_DO_ALGARISMO * tamanho, largura: doTexto, tamanho, meio };
}

/** O mesmo lugar, na medida do arquivo. O texto gira junto com a página, para ficar em pé quando ela é vista. */
export function noArquivo(pagina: Pagina, texto: string, lugar: Lugar): NumeroNaPagina {
  const { x, y, tamanho } = naFolha(tamanhoNaTela(pagina, 1), texto, lugar);
  return { pagina: pagina.numero, texto, ...pontoNaPagina(pagina, 1, { x, y }), tamanho: tamanho / (pagina.unidade ?? 1), giro: pagina.giro };
}
