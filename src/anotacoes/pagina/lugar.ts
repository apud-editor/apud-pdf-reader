// ONDE PÔR A BARRINHA E O CARTÃO: perto do fim do trecho, sem o cobrir e sem sair da janela das folhas.
import type { Caixa } from "../../leitura/medidas.ts";

export interface Tamanho {
  width: number;
  height: number;
}

/** Entre o trecho e a peça. */
export const VAO = 8;
const DOS_LADOS = 12;
const DE_CIMA = 8;

/** Quanto a peça passa do fim do trecho, para a direita, ou "do-comeco": as duas começam juntas, à esquerda. */
export type Passa = number | "do-comeco";

/**
 * `linhas` são as do trecho, na ordem de leitura, em pixels da janela. Nulo: não há lugar em que ela caiba sem cobrir o
 * trecho.
 */
export function ondePor(linhas: readonly Caixa[], peca: Tamanho, janela: Tamanho, passa: Passa, vao = VAO): { left: number; top: number } | null {
  const [primeira, ultima] = [linhas[0], linhas.at(-1)];
  if (!primeira || !ultima) return null;
  const prende = (left: number) => Math.max(DOS_LADOS, Math.min(left, janela.width - peca.width - DOS_LADOS));
  const noFim = prende(passa === "do-comeco" ? ultima.left : ultima.left + ultima.width + passa - peca.width);
  const pe = (l: Caixa) => l.top + l.height;
  const deBaixo = Math.max(...linhas.map(pe));
  const deCima = Math.min(...linhas.map((l) => l.top));
  const lugares = [
    { left: noFim, top: pe(ultima) + vao },
    // Em duas colunas, embaixo do fim pode estar o começo do trecho: encosta na coluna do fim.
    { left: prende(ultima.left), top: pe(ultima) + vao },
    { left: noFim, top: deBaixo + vao },
    { left: prende(primeira.left), top: primeira.top - vao - peca.height },
    { left: prende(primeira.left), top: deCima - vao - peca.height },
  ];
  const cabe = ({ left, top }: { left: number; top: number }) =>
    top >= DE_CIMA &&
    top + peca.height <= janela.height - DE_CIMA &&
    !linhas.some((l) => l.left < left + peca.width && l.left + l.width > left && l.top < top + peca.height && pe(l) > top);
  const lugar = lugares.find(cabe);
  return lugar ? { left: Math.round(lugar.left), top: Math.round(lugar.top) } : null;
}

/** Uma área do tamanho da janela não deixa lugar em volta: a peça fica dentro dela, no pé do que se vê. */
export function porDentro(area: Caixa, peca: Tamanho, janela: Tamanho): { left: number; top: number } | null {
  const [de, ate] = [Math.max(0, area.top), Math.min(janela.height, area.top + area.height)];
  if (ate <= de) return null;
  const left = Math.max(DOS_LADOS, Math.min(area.left + VAO, janela.width - peca.width - DOS_LADOS));
  return { left: Math.round(left), top: Math.round(Math.max(DE_CIMA, Math.min(ate + VAO, janela.height - DOS_LADOS - peca.height))) };
}
