// AS CONTAS DA GRADE: quantas cabem, onde fica cada uma e quais estão perto da vista. Com milhares de PDFs, só estas
// existem na página.
import type { Modo } from "./escolhas.ts";

/** As medidas do protótipo, em pixels. `passo`: de uma linha até a outra. */
export const MEDIDAS = {
  miniaturas: { largura: 150, vao: 24, altura: 272, passo: 308 },
  lista: { largura: 0, vao: 0, altura: 50, passo: 50 },
} as const;

/** O que já se desenha antes de aparecer, em pixels. */
const FOLGA = 400;

export function colunasEm(largura: number, modo: Modo): number {
  if (modo === "lista") return 1;
  const { largura: l, vao } = MEDIDAS.miniaturas;
  return Math.max(1, Math.floor((largura + vao) / (l + vao)));
}

export const linhasDe = (quantos: number, colunas: number) => Math.ceil(quantos / colunas);

export function lugarDe(i: number, largura: number, modo: Modo): { x: number; y: number } {
  const colunas = colunasEm(largura, modo);
  const { largura: l, passo } = MEDIDAS[modo];
  // As colunas encostam nas duas beiradas, e a sobra se divide entre elas.
  const entre = colunas > 1 ? (largura - l) / (colunas - 1) : 0;
  return { x: Math.round((i % colunas) * entre), y: Math.floor(i / colunas) * passo };
}

/** `escondido`: quantos pixels da grade já passaram para cima da vista. `ate` não entra. */
export function faixaVisivel(escondido: number, altura: number, colunas: number, modo: Modo): { de: number; ate: number } {
  const { passo } = MEDIDAS[modo];
  // Sem altura (antes de a janela aparecer), uma tela comum.
  const fim = escondido + (altura || 900) + FOLGA;
  return { de: Math.max(0, Math.floor((escondido - FOLGA) / passo)) * colunas, ate: Math.max(1, Math.ceil(fim / passo)) * colunas };
}
