// O texto que o reconhecimento achou numa página que é imagem, nas mesmas medidas do texto de um PDF comum.
import type { Giro } from "../../contratos/pdf.ts";
import type { Bloco, Linha } from "../../contratos/reconhecer.ts";
import type { LetraLida, Pedaco } from "./tipos.ts";

const LETRA: LetraLida = { nome: "", negrito: false, italico: false, serifa: false, mono: false };
// O pingo do i e o acento sobem tanto quanto a letra maiúscula.
const SOBE = /[\p{Lu}\p{N}bdfhijkltßáàâãäéèêëíìîïóòôõöúùûüñ!?()[\]{}'"“”‘’/|]/u;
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

/** As palavras de uma folha escaneada de lado ou de cabeça para baixo, como se ela tivesse sido virada antes de ler. */
export function emPe(blocos: Bloco[], giro: Giro, { largura, altura }: { largura: number; altura: number }): Bloco[] {
  if (!giro) return blocos;
  const ponto = (x: number, y: number): [number, number] => (giro === 90 ? [altura - y, x] : giro === 180 ? [largura - x, altura - y] : [y, largura - x]);
  return blocos.map((b) => ({
    linhas: b.linhas.map((l) => ({
      palavras: l.palavras.map((p) => {
        const [ax, ay] = ponto(p.x1, p.y1);
        const [bx, by] = ponto(p.x2, p.y2);
        return { ...p, x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) };
      }),
    })),
  }));
}

/** Menos torta que isto, não faz diferença. */
const QUASE_RETA = 0.15;

/**
 * As palavras de uma folha torta, como se ela tivesse sido posta reta. Sem isto a margem anda de uma linha para outra, e
 * cada linha parece um parágrafo. `inclinacao`: em graus, positiva quando as linhas descem para a direita.
 */
export function desentortar(blocos: Bloco[], inclinacao = 0): Bloco[] {
  if (Math.abs(inclinacao) < QUASE_RETA) return blocos;
  const [cos, sen] = [Math.cos((inclinacao * Math.PI) / 180), Math.sin((inclinacao * Math.PI) / 180)];
  const [s, resto] = [Math.abs(sen), cos * cos - sen * sen];
  // Em torno do meio do texto, para ele não sair do lugar na folha.
  const todas = blocos.flatMap((b) => b.linhas.flatMap((l) => l.palavras));
  const meio = (de: number[], ate: number[]) => (Math.min(...de) + Math.max(...ate)) / 2;
  const [cx, cy] = [meio(todas.map((p) => p.x1), todas.map((p) => p.x2)), meio(todas.map((p) => p.y1), todas.map((p) => p.y2))];
  return blocos.map((b) => ({
    linhas: b.linhas.map((l) => ({
      palavras: l.palavras.map((p) => {
        const [x, y] = [(p.x1 + p.x2) / 2 - cx, (p.y1 + p.y2) / 2 - cy];
        const [mx, my] = [cx + x * cos + y * sen, cy + y * cos - x * sen];
        // A caixa que veio é reta, em volta da palavra torta: a palavra é menor que ela.
        const [l, a] = [p.x2 - p.x1, p.y2 - p.y1];
        const [largura, altura] = [Math.max((l * cos - a * s) / resto, 1), Math.max((a * cos - l * s) / resto, 1)];
        return { ...p, x1: mx - largura / 2, x2: mx + largura / 2, y1: my - altura / 2, y2: my + altura / 2 };
      }),
    })),
  }));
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
