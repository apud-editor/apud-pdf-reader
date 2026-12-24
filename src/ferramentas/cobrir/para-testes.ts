// Folhas de mentira: um texto comum, com as letras postas como numa página de máquina de escrever.
import type { Letras } from "../../ponte/cobrir.ts";
import { lerFolha, type Folha } from "./folha.ts";

export const LARGURA_DA_LETRA = 6;
export const LINHA = 14;

/** Cada linha do texto é uma linha da folha. Três espaços seguidos ou mais são o vão de uma tabela. */
export function letrasDe(texto: string): Letras {
  const sinais: number[] = [];
  const quadros: number[] = [];
  let [x, y] = [60, 780];
  for (const l of Array.from(texto)) {
    sinais.push(l.codePointAt(0)!);
    quadros.push(x, y, x + LARGURA_DA_LETRA, y + 10);
    if (l === "\n") [x, y] = [60, y - LINHA];
    else x += LARGURA_DA_LETRA;
  }
  return { sinais: Uint32Array.from(sinais), quadros: Float32Array.from(quadros) };
}

export const folhaDe = (texto: string): Folha => lerFolha(letrasDe(texto));
