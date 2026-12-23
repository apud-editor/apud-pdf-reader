// Onde fica cada folha: uma embaixo da outra, no meio. As medidas do espaço entre elas são as do protótipo.
import type { Pagina } from "../contratos/pdf.ts";
import { PIXELS_POR_PONTO, tamanhoNaTela, type Caixa } from "./medidas.ts";

export const ENTRE = 24;
export const EM_CIMA = 28;
export const EMBAIXO = 90;
/** Os dois lados somados. */
export const DOS_LADOS = 72;

export interface Disposicao {
  largura: number;
  altura: number;
  folhas: Caixa[];
}

/** `nitidez` é quantos pontos de luz a tela tem por pixel: cada folha começa e acaba num deles, para não borrar. */
export function dispor(paginas: readonly Pagina[], escala: number, larguraDaJanela: number, nitidez = 1): Disposicao {
  const certo = (v: number) => Math.round(v * nitidez) / nitidez;
  const tamanhos = paginas.map((p) => tamanhoNaTela(p, escala));
  const maior = tamanhos.reduce((m, t) => Math.max(m, t.largura), 0);
  const largura = Math.max(larguraDaJanela, Math.ceil(maior) + DOS_LADOS);
  let y = EM_CIMA;
  const folhas = tamanhos.map((t) => {
    const caixa = { left: certo((largura - t.largura) / 2), top: certo(y), width: certo(t.largura), height: certo(t.altura) };
    y = caixa.top + caixa.height + ENTRE;
    return caixa;
  });
  return { largura, altura: Math.ceil(y - ENTRE + EMBAIXO), folhas };
}

/** A última folha que começa em cima deste ponto (ou a primeira). */
export function folhaEm(d: Disposicao, y: number): number {
  let [de, ate] = [0, d.folhas.length - 1];
  while (de < ate) {
    const meio = (de + ate + 1) >> 1;
    if (d.folhas[meio]!.top <= y) de = meio;
    else ate = meio - 1;
  }
  return de;
}

/** O zoom em que a folha ocupa a largura da janela, e o em que ela cabe inteira. */
export function quantoCabe(p: Pagina, janela: { largura: number; altura: number }) {
  const t = tamanhoNaTela(p, PIXELS_POR_PONTO);
  const largura = (janela.largura - DOS_LADOS) / t.largura;
  return { largura, inteira: Math.min(largura, (janela.altura - 2 * EM_CIMA) / t.altura) };
}

/**
 * Um ponto preso ao papel: a folha, e em que altura e largura dela. Fora da folha, conta pixels a partir da borda,
 * porque o espaço entre elas não cresce com o zoom.
 */
export interface Preso {
  folha: number;
  x: number;
  y: number;
  sobra: number;
}

export function prender(d: Disposicao, x: number, y: number): Preso {
  const folha = folhaEm(d, y);
  const c = d.folhas[folha]!;
  const dentro = Math.min(Math.max(y - c.top, 0), c.height);
  return { folha, x: (x - (c.left + c.width / 2)) / c.width, y: dentro / c.height, sobra: y - c.top - dentro };
}

export function soltar(d: Disposicao, p: Preso): { x: number; y: number } {
  const c = d.folhas[p.folha]!;
  return { x: c.left + c.width / 2 + p.x * c.width, y: c.top + p.y * c.height + p.sobra };
}

const PASSOS = [
  { ate: 2, passo: 0.1 },
  { ate: 4, passo: 0.25 },
  { ate: Infinity, passo: 0.5 },
];
export const MENOR_ZOOM = 0.1;
export const MAIOR_ZOOM = 6;
export const noLimite = (zoom: number) => Math.min(MAIOR_ZOOM, Math.max(MENOR_ZOOM, zoom));

/** O próximo zoom redondo: de 87% vai a 90% ou a 80%. */
export function proximoZoom(zoom: number, sentido: 1 | -1): number {
  const folga = 1e-6 * sentido;
  const { passo } = PASSOS.find((p) => (sentido > 0 ? zoom < p.ate - 1e-6 : zoom <= p.ate + 1e-6))!;
  const n = (zoom + folga) / passo;
  const redondo = (sentido > 0 ? Math.floor(n) + 1 : Math.ceil(n) - 1) * passo;
  return noLimite(Math.round(redondo * 100) / 100);
}
