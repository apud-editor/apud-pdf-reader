// A CONTA DAS FOLHAS DE "IMAGENS EM PDF": o tamanho de cada folha e onde a foto cai nela. É a única: a prévia na tela e
// o PDF que sai usam esta, e a oficina só cumpre.
import type { Foto } from "../molde/foto.ts";

export type Folha = "a4" | "foto";
export type Posicao = "pe" | "deitada";
export type Margem = "sem" | "pequena" | "grande";

export interface Opcoes {
  folha: Folha;
  posicao: Posicao;
  margem: Margem;
  juntar: boolean;
}

/** Em pontos do PDF (1/72 de polegada). */
export const A4 = { largura: 595.28, altura: 841.89 };
/** 1 e 2 cm. */
export const MARGENS: Record<Margem, number> = { sem: 0, pequena: 28.35, grande: 56.69 };

/** Onde a foto cai na folha, a partir do canto de cima, à esquerda. */
export interface Quadro {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface FolhaPronta {
  largura: number;
  altura: number;
  imagem: Quadro;
}

const redondo = (n: number) => Math.round(n * 1000) / 1000;

/** A resolução que o arquivo diz só vale se for de verdade: 72 ou menos é o que a câmera escreve quando não sabe. */
const fazSentido = (dpi: number) => dpi > 72.5 && dpi <= 2400;
/** A altura de uma folha A0: maior que isto, a resolução estava errada. */
const MAIOR_FOLHA = 3370;
const MENOR_FOLHA = 72;

/** A folha do tamanho da foto: pelos pontos por polegada dela; sem eles, como na tela (96), sem passar de uma A4. */
export function tamanhoDaFoto({ largura, altura, dpi }: Foto): { largura: number; altura: number } {
  const maior = Math.max(largura, altura);
  let porPonto = dpi && fazSentido(dpi) ? 72 / dpi : 0;
  if (maior * porPonto > MAIOR_FOLHA || maior * porPonto < MENOR_FOLHA) porPonto = 0;
  if (!porPonto) porPonto = Math.min(72 / 96, A4.altura / maior);
  // O PDF não aceita folha com menos de 3 pontos de lado: uma imagem muito fina ganha a folha mínima.
  return { largura: redondo(Math.max(3, largura * porPonto)), altura: redondo(Math.max(3, altura * porPonto)) };
}

export function folhaDaFoto(foto: Foto, { folha, posicao, margem }: Omit<Opcoes, "juntar">): FolhaPronta {
  if (folha === "foto") {
    const t = tamanhoDaFoto(foto);
    return { ...t, imagem: { x: 0, y: 0, ...t } };
  }
  const { largura, altura } = posicao === "pe" ? A4 : { largura: A4.altura, altura: A4.largura };
  const borda = MARGENS[margem];
  // Cabe inteira dentro das margens, no meio, sem cortar e sem esticar.
  const vezes = Math.min((largura - 2 * borda) / foto.largura, (altura - 2 * borda) / foto.altura);
  const l = foto.largura * vezes;
  const a = foto.altura * vezes;
  return { largura, altura, imagem: { x: redondo((largura - l) / 2), y: redondo((altura - a) / 2), largura: redondo(l), altura: redondo(a) } };
}
