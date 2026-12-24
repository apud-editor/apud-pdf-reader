// O texto como o PDF.js o entrega, passado para o contrato: na ordem em que foi escrito, com o quadro nas medidas da
// página e o fim de cada linha marcado.
import type { Quadro, Trecho } from "../../contratos/pdf.ts";

/** O que se usa de um pedaço de texto do PDF.js. */
export interface Pedaco {
  str: string;
  transform: number[];
  width: number;
  fontName: string;
  hasEOL: boolean;
}

export type Letras = Record<string, { ascent: number; descent: number; fontFamily: string }>;

const LETRAS = new Set(["serif", "sans-serif", "monospace"]);

const alturaDe = ({ transform: [, , c = 0, d = 0] }: Pedaco) => Math.hypot(c, d);
/** O pedaço vazio só marca a quebra da linha, e o sem altura não se vê. */
export const viraTrecho = (p: Pedaco) => p.str !== "" && alturaDe(p) > 0;

export function emTrechos(pedacos: readonly Pedaco[], letras: Letras): Trecho[] {
  const trechos: Trecho[] = [];
  let antes: { x: number; y: number; angulo: number; altura: number } | null = null;

  const acabaALinha = () => {
    const ultimo = trechos.at(-1);
    if (ultimo) ultimo.fimDaLinha = true;
  };

  for (const p of pedacos) {
    // O PDF.js marca a quebra num pedaço sem texto quando a linha seguinte começa outro bloco.
    if (p.str === "") {
      if (p.hasEOL) acabaALinha();
      continue;
    }
    const [a = 0, b = 0, , , x = 0, y = 0] = p.transform;
    const altura = alturaDe(p);
    if (!altura) continue;
    const angulo = Math.atan2(b, a);
    const [cos, sen] = [Math.cos(angulo), Math.sin(angulo)];

    // Nem toda mudança de linha vem marcada: o que desceu, subiu ou voltou para trás começou outra.
    if (antes) {
      const [dx, dy] = [x - antes.x, y - antes.y];
      const paraOLado = Math.abs(dy * cos - dx * sen);
      const paraFrente = dx * cos + dy * sen;
      if (Math.abs(angulo - antes.angulo) > 0.02 || paraOLado > 0.6 * Math.max(altura, antes.altura) || paraFrente < -altura) acabaALinha();
    }

    const letra = letras[p.fontName];
    const acima = (letra?.ascent || 0.9) * altura;
    const abaixo = -Math.abs(letra?.descent || 0.22) * altura;
    const canto = (aoLongo: number, paraCima: number) => ({ x: x + aoLongo * cos - paraCima * sen, y: y + aoLongo * sen + paraCima * cos });
    const cantos = [canto(0, abaixo), canto(p.width, abaixo), canto(0, acima), canto(p.width, acima)];
    const quadro: Quadro = {
      x1: Math.min(...cantos.map((q) => q.x)),
      y1: Math.min(...cantos.map((q) => q.y)),
      x2: Math.max(...cantos.map((q) => q.x)),
      y2: Math.max(...cantos.map((q) => q.y)),
    };
    const trecho: Trecho = { texto: p.str, quadro, fimDaLinha: p.hasEOL };
    if (letra && LETRAS.has(letra.fontFamily)) trecho.letra = letra.fontFamily as Trecho["letra"];
    if (Math.abs(angulo) > 0.002) trecho.inclinado = { ...cantos[0]!, angulo: (angulo * 180) / Math.PI, comprimento: p.width, altura: acima - abaixo };
    trechos.push(trecho);
    antes = { x: x + p.width * cos, y: y + p.width * sen, angulo, altura };
  }
  acabaALinha();
  return trechos;
}
