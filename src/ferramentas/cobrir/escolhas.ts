// AS OPÇÕES DA FERRAMENTA, com o que se fez antes, para desfazer e refazer.
import { NENHUMA, type Tarjas } from "./tarjas.ts";

export interface Escolhas {
  modo: "palavras" | "area";
  tarjas: Tarjas;
  antes: readonly Tarjas[];
  depois: readonly Tarjas[];
  /** O que se mexeu por último: levar uma área com as setas, passo a passo, se desfaz de uma vez. */
  mexendo: string | null;
}

export const COMECO: Escolhas = { modo: "palavras", tarjas: NENHUMA, antes: [], depois: [], mexendo: null };

export function comOutras({ tarjas, antes, mexendo: ultima }: Escolhas, novas: Tarjas, mexendo: string | null = null): Partial<Escolhas> {
  if (novas === tarjas) return {};
  return { tarjas: novas, antes: mexendo && mexendo === ultima ? antes : [...antes, tarjas], depois: [], mexendo };
}

export function desfazer({ tarjas, antes, depois }: Escolhas): Partial<Escolhas> {
  return antes.length ? { tarjas: antes.at(-1)!, antes: antes.slice(0, -1), depois: [tarjas, ...depois], mexendo: null } : {};
}

export function refazer({ tarjas, antes, depois }: Escolhas): Partial<Escolhas> {
  return depois.length ? { tarjas: depois[0]!, antes: [...antes, tarjas], depois: depois.slice(1), mexendo: null } : {};
}
