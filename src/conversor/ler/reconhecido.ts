// O texto que o reconhecimento achou numa página que é imagem, nas mesmas medidas do texto de um PDF comum.
import type { Bloco, Linha } from "../../contratos/reconhecer.ts";
import type { LetraLida, Pedaco } from "./tipos.ts";

const LETRA: LetraLida = { nome: "", negrito: false, italico: false, serifa: false, mono: false };
const SOBE = /[\p{Lu}\p{N}bdfhkltß!?()[\]{}'"“”‘’/|]/u;
const DESCE = /[gjpqyçQ,;()[\]{}|/]/u;

const DO_MEIO = 0.47;
const DE_CIMA = 0.7;
const DE_BAIXO = 0.21;

const mediana = (ns: number[]) => [...ns].sort((a, b) => a - b)[Math.floor((ns.length - 1) / 2)]!;

/**
 * Pela altura das palavras se chega ao tamanho da letra: a imagem não o diz. Cada palavra se mede sozinha, porque numa
 * folha torta a linha inteira é mais alta do que a letra.
 */
function medir(l: Linha): { tamanho: number; base: number } {
  const medidas = l.palavras.map((p) => {
    const desce = DESCE.test(p.texto) ? DE_BAIXO : 0;
    const tamanho = (p.y2 - p.y1) / ((SOBE.test(p.texto) ? DE_CIMA : DO_MEIO) + desce);
    return { tamanho, base: p.y2 - desce * tamanho, letras: p.texto.length };
  });
  return { tamanho: mediana(medidas.flatMap((m) => Array<number>(m.letras).fill(m.tamanho))), base: mediana(medidas.map((m) => m.base)) };
}

/** `escala` é quantos pontos da imagem cabem em 1 ponto da página. */
export function paraPedacos(blocos: Bloco[], escala: number): Pedaco[] {
  const linhas = blocos.flatMap((b, bloco) => b.linhas.map((l, linha) => ({ l: { palavras: l.palavras.filter((p) => p.texto.trim()) }, bloco, linha }))).filter((o) => o.l.palavras.length);
  const medidas = linhas.map((o) => medir(o.l));
  const comum = medidas.length ? mediana(medidas.flatMap((m, i) => linhas[i]!.l.palavras.map(() => m.tamanho))) : 0;
  return linhas.flatMap(({ l, bloco, linha }, i) => {
    const m = medidas[i]!;
    // As medidas balançam de uma linha para outra: o que está perto da letra comum é a letra comum, e as maiores vão de 3 em 3 pontos.
    const perto = Math.abs(m.tamanho - comum) < comum * 0.22;
    const pontos = (perto ? comum : m.tamanho) / escala;
    const tamanho = Math.max(4, perto || m.tamanho < comum ? Math.round(pontos * 2) / 2 : Math.round(pontos / 3) * 3);
    return l.palavras.map((p, k): Pedaco => {
      const seguinte = l.palavras[k + 1];
      const junto = !!seguinte && seguinte.x1 > p.x2 && (seguinte.x1 - p.x2) / escala < tamanho;
      const xs = Array.from({ length: p.texto.length + 1 }, (_, n) => (p.x1 + ((p.x2 - p.x1) * n) / p.texto.length) / escala);
      if (junto) xs.push(seguinte.x1 / escala);
      return { texto: junto ? `${p.texto} ` : p.texto, xs, base: m.base / escala, tamanho, letra: LETRA, cor: "000000", marca: null, op: -1, lido: { bloco, linha } };
    });
  });
}
