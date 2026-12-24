// ONDE PÔR A BARRINHA E O CARTÃO: perto do fim do trecho, sem o cobrir e sem sair da janela das folhas.
import type { Caixa } from "../../leitura/medidas.ts";

export interface Tamanho {
  width: number;
  height: number;
}

/** Entre o trecho e a peça. */
const VAO = 8;
const DOS_LADOS = 12;
const DE_CIMA = 8;

/**
 * `linhas` são as do trecho, na ordem de leitura, em pixels da janela. `passa` é quanto a peça passa do fim dele, para a
 * direita. Nulo: não há lugar em que ela caiba sem cobrir o trecho.
 */
export function ondePor(linhas: readonly Caixa[], peca: Tamanho, janela: Tamanho, passa: number): { left: number; top: number } | null {
  const [primeira, ultima] = [linhas[0], linhas.at(-1)];
  if (!primeira || !ultima) return null;
  const prende = (left: number) => Math.max(DOS_LADOS, Math.min(left, janela.width - peca.width - DOS_LADOS));
  const noFim = prende(ultima.left + ultima.width + passa - peca.width);
  const pe = (l: Caixa) => l.top + l.height;
  const deBaixo = Math.max(...linhas.map(pe));
  const deCima = Math.min(...linhas.map((l) => l.top));
  const lugares = [
    { left: noFim, top: pe(ultima) + VAO },
    // Em duas colunas, embaixo do fim pode estar o começo do trecho: encosta na coluna do fim.
    { left: prende(ultima.left), top: pe(ultima) + VAO },
    { left: noFim, top: deBaixo + VAO },
    { left: prende(primeira.left), top: primeira.top - VAO - peca.height },
    { left: prende(primeira.left), top: deCima - VAO - peca.height },
  ];
  const cabe = ({ left, top }: { left: number; top: number }) =>
    top >= DE_CIMA &&
    top + peca.height <= janela.height - DE_CIMA &&
    !linhas.some((l) => l.left < left + peca.width && l.left + l.width > left && l.top < top + peca.height && pe(l) > top);
  const lugar = lugares.find(cabe);
  return lugar ? { left: Math.round(lugar.left), top: Math.round(lugar.top) } : null;
}
