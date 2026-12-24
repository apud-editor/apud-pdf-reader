// DA PÁGINA PARA A TELA, E DE VOLTA. É o único lugar em que essa conta é feita.
//
// Na página: pontos do PDF, com a origem embaixo, à esquerda, sem giro (é como o arquivo guarda).
// Na tela: pixels a partir do alto, à esquerda, da folha como a pessoa a vê, já girada.
// `escala` é quantos pixels da tela tem um ponto. A 100%, são 96/72 (o tamanho de verdade da folha).
import type { Pagina, Quadro } from "../contratos/pdf.ts";

export const PIXELS_POR_PONTO = 96 / 72;

export interface Ponto {
  x: number;
  y: number;
}

/** Um retângulo na tela, pronto para virar `style`. */
export interface Caixa {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Folha = Pick<Pagina, "largura" | "altura" | "giro" | "origem" | "unidade">;

const deitada = (p: Folha) => p.giro === 90 || p.giro === 270;

/** O tamanho da folha na tela. Girada de lado, a largura e a altura trocam. */
export function tamanhoNaTela(p: Folha, escala: number): { largura: number; altura: number } {
  const e = escala * (p.unidade ?? 1);
  return deitada(p) ? { largura: p.altura * e, altura: p.largura * e } : { largura: p.largura * e, altura: p.altura * e };
}

/** A folha toda, nas medidas do PDF. */
export function folhaInteira({ origem: { x, y } = { x: 0, y: 0 }, largura, altura }: Folha): Quadro {
  return { x1: x, y1: y, x2: x + largura, y2: y + altura };
}

/**
 * A conta inteira, no formato do `matrix(a, b, c, d, e, f)` do CSS e do canvas: x' = a·x + c·y + e, y' = b·x + d·y + f.
 * Serve para pôr de uma vez uma camada inteira escrita nas medidas da página.
 */
export function matriz(p: Folha, escala: number): [number, number, number, number, number, number] {
  const e = escala * (p.unidade ?? 1);
  const { x, y } = p.origem ?? { x: 0, y: 0 };
  switch (p.giro) {
    case 90:
      return [0, e, e, 0, -y * e, -x * e];
    case 180:
      return [-e, 0, 0, e, (x + p.largura) * e, -y * e];
    case 270:
      return [0, -e, -e, 0, (y + p.altura) * e, (x + p.largura) * e];
    default:
      return [e, 0, 0, -e, -x * e, (y + p.altura) * e];
  }
}

export function pontoNaTela(p: Folha, escala: number, ponto: Ponto): Ponto {
  const [a, b, c, d, e, f] = matriz(p, escala);
  return { x: a * ponto.x + c * ponto.y + e, y: b * ponto.x + d * ponto.y + f };
}

export function pontoNaPagina(p: Folha, escala: number, naTela: Ponto): Ponto {
  const [a, b, c, d, e, f] = matriz(p, escala);
  const det = a * d - b * c;
  const x = naTela.x - e;
  const y = naTela.y - f;
  return { x: (d * x - c * y) / det, y: (a * y - b * x) / det };
}

export function quadroNaTela(p: Folha, escala: number, q: Quadro): Caixa {
  const um = pontoNaTela(p, escala, { x: q.x1, y: q.y1 });
  const outro = pontoNaTela(p, escala, { x: q.x2, y: q.y2 });
  return { left: Math.min(um.x, outro.x), top: Math.min(um.y, outro.y), width: Math.abs(um.x - outro.x), height: Math.abs(um.y - outro.y) };
}

/** Para o que a pessoa arrasta na tela. Os dois pontos podem vir em qualquer ordem. */
export function quadroNaPagina(p: Folha, escala: number, um: Ponto, outro: Ponto): Quadro {
  const a = pontoNaPagina(p, escala, um);
  const b = pontoNaPagina(p, escala, outro);
  return { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
}
