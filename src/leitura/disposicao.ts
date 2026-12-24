// Onde fica cada folha: uma embaixo da outra, ou de duas em duas, no meio. As medidas do espaço entre elas são as do protótipo.
import type { Pagina } from "../contratos/pdf.ts";
import { PIXELS_POR_PONTO, tamanhoNaTela, type Caixa } from "./medidas.ts";

export const ENTRE = 24;
export const EM_CIMA = 28;
export const EMBAIXO = 90;
/** Os dois lados somados. */
export const DOS_LADOS = 72;

/** Uma folha embaixo da outra, ou de duas em duas. */
export interface Jeito {
  juntas: 1 | 2;
  /** Com duas: a primeira fica sozinha, à direita, como a capa de um livro. */
  primeiraSozinha: boolean;
}
export const UMA_A_UMA: Jeito = { juntas: 1, primeiraSozinha: false };

/** As folhas que ficam lado a lado, da primeira à última (a mesma, quando é uma só). */
export interface Linha {
  de: number;
  ate: number;
  top: number;
  altura: number;
}

export interface Disposicao {
  largura: number;
  altura: number;
  folhas: Caixa[];
  linhas: Linha[];
}

/** De qual folha até qual vai a linha em que está a folha `i`. */
export function linhaDaFolha(i: number, quantas: number, { juntas, primeiraSozinha }: Jeito): [number, number] {
  if (juntas === 1) return [i, i];
  const sobra = primeiraSozinha ? 1 : 0;
  if (i < sobra) return [i, i];
  const de = i - ((i - sobra) % 2);
  return [de, Math.min(de + 1, quantas - 1)];
}

/** `nitidez` é quantos pontos de luz a tela tem por pixel: cada folha começa e acaba num deles, para não borrar. */
export function dispor(paginas: readonly Pagina[], escala: number, larguraDaJanela: number, nitidez = 1, jeito = UMA_A_UMA): Disposicao {
  const certo = (v: number) => Math.round(v * nitidez) / nitidez;
  const tamanhos = paginas.map((p) => tamanhoNaTela(p, escala));
  const linhas: { de: number; ate: number; largura: number; recuo: number }[] = [];
  for (let i = 0; i < paginas.length; ) {
    const [de, ate] = linhaDaFolha(i, paginas.length, jeito);
    const uma = tamanhos[de]!.largura;
    if (de < ate) linhas.push({ de, ate, largura: uma + ENTRE + tamanhos[ate]!.largura, recuo: 0 });
    // Sozinha entre pares, guarda o lugar da que falta: a primeira fica à direita, e a última, à esquerda.
    else if (jeito.juntas === 2) linhas.push({ de, ate, largura: 2 * uma + ENTRE, recuo: jeito.primeiraSozinha && i === 0 ? uma + ENTRE : 0 });
    else linhas.push({ de, ate, largura: uma, recuo: 0 });
    i = ate + 1;
  }
  const maior = linhas.reduce((m, l) => Math.max(m, l.largura), 0);
  // Ajustada à largura, a folha dá 409,00000000000006 numa conta de 409: sem a folga, o papel ganharia um pixel que a janela
  // não tem, e com ele uma barra de rolagem embaixo.
  const largura = Math.max(larguraDaJanela, Math.ceil(maior - 1e-6) + DOS_LADOS);
  const folhas: Caixa[] = [];
  let y = EM_CIMA;
  const prontas = linhas.map((l): Linha => {
    const top = certo(y);
    let x = (largura - l.largura) / 2 + l.recuo;
    let altura = 0;
    for (let i = l.de; i <= l.ate; i++) {
      const t = tamanhos[i]!;
      folhas.push({ left: certo(x), top, width: certo(t.largura), height: certo(t.altura) });
      altura = Math.max(altura, certo(t.altura));
      x += t.largura + ENTRE;
    }
    y = top + altura + ENTRE;
    return { de: l.de, ate: l.ate, top, altura };
  });
  return { largura, altura: Math.ceil(y - ENTRE + EMBAIXO), folhas, linhas: prontas };
}

/** A última linha que começa em cima deste ponto (ou a primeira). */
export function linhaEm(d: Disposicao, y: number): number {
  let [de, ate] = [0, d.linhas.length - 1];
  while (de < ate) {
    const meio = (de + ate + 1) >> 1;
    if (d.linhas[meio]!.top <= y) de = meio;
    else ate = meio - 1;
  }
  return de;
}

/** A folha da linha que está mais perto de `x`. Sem ele (ou bem no meio das duas), a primeira. */
export function folhaDaLinha(d: Disposicao, linha: number, x?: number): number {
  const { de, ate } = d.linhas[linha]!;
  if (x === undefined || de === ate) return de;
  const [a, b] = [d.folhas[de]!, d.folhas[ate]!];
  return x - (a.left + a.width) > b.left - x + 1 ? ate : de;
}

export const folhaEm = (d: Disposicao, y: number, x?: number): number => folhaDaLinha(d, linhaEm(d, y), x);

/** O zoom em que as folhas de uma linha ocupam a largura da janela, e o em que elas cabem inteiras. */
export function quantoCabe(linha: readonly Pagina[], janela: { largura: number; altura: number }, juntas: 1 | 2 = 1) {
  const tamanhos = linha.map((p) => tamanhoNaTela(p, PIXELS_POR_PONTO));
  const soma = tamanhos.reduce((s, t) => s + t.largura, 0) * (juntas / linha.length);
  const largura = (janela.largura - DOS_LADOS - ENTRE * (juntas - 1)) / soma;
  return { largura, inteira: Math.min(largura, (janela.altura - 2 * EM_CIMA) / Math.max(...tamanhos.map((t) => t.altura))) };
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
  const folha = folhaEm(d, y, x);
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
