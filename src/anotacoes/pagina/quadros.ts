// As contas com os quadros de um trecho, nas medidas da página.
import type { Quadro } from "../../contratos/pdf.ts";

/** O arquivo guarda três casas: arredondar já faz a anotação reaberta ser igual à que a pessoa fez. */
export const arredondar = (q: Quadro): Quadro => {
  const casas = (n: number) => Math.round(n * 1000) / 1000;
  return { x1: casas(q.x1), y1: casas(q.y1), x2: casas(q.x2), y2: casas(q.y2) };
};

export const uniao = (qs: readonly Quadro[]): Quadro => ({
  x1: Math.min(...qs.map((q) => q.x1)),
  y1: Math.min(...qs.map((q) => q.y1)),
  x2: Math.max(...qs.map((q) => q.x2)),
  y2: Math.max(...qs.map((q) => q.y2)),
});

/**
 * O miolo de uma linha. Linhas vizinhas encostam ou até se cruzam um pouco pela altura, e duas palavras seguidas
 * encostam de lado: sem a beirada, só sobra cruzamento de verdade. A altura da linha é o lado menor.
 */
function miolo(q: Quadro): Quadro {
  const [l, a] = [q.x2 - q.x1, q.y2 - q.y1];
  const [dx, dy] = l >= a ? [Math.min(0.5, l / 4), a / 4] : [l / 4, Math.min(0.5, a / 4)];
  return { x1: q.x1 + dx, y1: q.y1 + dy, x2: q.x2 - dx, y2: q.y2 - dy };
}

const cruzam = (a: Quadro, b: Quadro) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** Os dois trechos têm letras em comum. */
export function tocam(um: readonly Quadro[], outro: readonly Quadro[]): boolean {
  const miolos = outro.map(miolo);
  return um.map(miolo).some((a) => miolos.some((b) => cruzam(a, b)));
}

/** O trecho `dentro` está inteiro dentro do outro. */
export function contem(fora: readonly Quadro[], dentro: readonly Quadro[]): boolean {
  const tem = (x: number, y: number) => fora.some((q) => x >= q.x1 && x <= q.x2 && y >= q.y1 && y <= q.y2);
  return dentro.map(miolo).every((q) => {
    const [mx, my] = [(q.x1 + q.x2) / 2, (q.y1 + q.y2) / 2];
    return tem(mx, my) && tem(q.x1, my) && tem(q.x2, my) && tem(mx, q.y1) && tem(mx, q.y2);
  });
}
