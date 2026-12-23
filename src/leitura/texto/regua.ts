import type { Regua } from "./linhas.ts";

let caneta: CanvasRenderingContext2D | null = null;
const guardados = new Map<string, number>();

/** Mede com a letra do computador parecida com a do PDF, em 100 px. Só a proporção importa. */
export const regua: Regua = (texto, letra) => {
  const chave = `${letra}\n${texto}`;
  let medida = guardados.get(chave);
  if (medida === undefined) {
    caneta ??= document.createElement("canvas").getContext("2d");
    if (!caneta) return texto.length;
    caneta.font = `100px ${letra}`;
    medida = caneta.measureText(texto).width;
    if (guardados.size > 5000) guardados.clear();
    guardados.set(chave, medida);
  }
  return medida;
};
