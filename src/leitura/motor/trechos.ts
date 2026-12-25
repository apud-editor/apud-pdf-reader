// O texto como o PDF.js o entrega, passado para o contrato: na ordem em que foi escrito, com o quadro nas medidas da
// página e o fim de cada linha marcado.
import type { Quadro, Trecho } from "../../contratos/pdf.ts";
import { porNaLinha } from "./formulas.ts";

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
/** Dizem ao programa que letra desenhar no lugar do sinal, e não aparecem: não são texto. */
const INVISIVEIS = /[\ufe00-\ufe0d]/g;

const alturaDe = ({ transform: [, , c = 0, d = 0] }: Pedaco) => Math.hypot(c, d);
const textoDe = (p: Pedaco) => p.str.replace(INVISIVEIS, "");
/** O pedaço vazio só marca a quebra da linha, e o sem altura não se vê. */
export const viraTrecho = (p: Pedaco) => textoDe(p) !== "" && alturaDe(p) > 0;

/** Um pedaço que se vê: onde começa, na linha de base, e até onde vai para cima e para baixo dela. */
export interface Posto {
  texto: string;
  x: number;
  y: number;
  angulo: number;
  comprimento: number;
  altura: number;
  acima: number;
  abaixo: number;
  /** A letra dele fica toda abaixo da linha de base, como a dos sinais grandes do LaTeX. */
  paraBaixo: boolean;
}

function postoDe(p: Pedaco, letras: Letras): Posto {
  const [a = 0, b = 0, , , x = 0, y = 0] = p.transform;
  const altura = alturaDe(p);
  const letra = letras[p.fontName];
  return {
    texto: textoDe(p),
    x,
    y,
    angulo: Math.atan2(b, a),
    comprimento: p.width,
    altura,
    acima: (letra?.ascent || 0.9) * altura,
    abaixo: -Math.abs(letra?.descent || 0.22) * altura,
    paraBaixo: !!letra?.ascent && letra.ascent < 0.1 && letra.descent < -0.4,
  };
}

/** De um pedaço ao outro: quanto andou desde o fim do primeiro, e quanto subiu. */
export function de(a: Posto, b: Posto): { frente: number; acima: number } {
  const [cos, sen] = [Math.cos(b.angulo), Math.sin(b.angulo)];
  const [dx, dy] = [b.x - a.x - a.comprimento * Math.cos(a.angulo), b.y - a.y - a.comprimento * Math.sin(a.angulo)];
  return { frente: dx * cos + dy * sen, acima: dy * cos - dx * sen };
}

export function emTrechos(pedacos: readonly Pedaco[], letras: Letras): Trecho[] {
  const trechos: Trecho[] = [];
  const vistos = pedacos.filter(viraTrecho).map((p) => postoDe(p, letras));
  const juntos = porNaLinha(vistos);
  let antes: Posto | null = null;
  let quebrou = false;
  let i = 0;

  const acabaALinha = () => {
    const ultimo = trechos.at(-1);
    if (ultimo) ultimo.fimDaLinha = true;
  };

  for (const p of pedacos) {
    if (!viraTrecho(p)) {
      // O PDF.js marca a quebra num pedaço sem texto quando a linha seguinte começa outro bloco.
      if (p.hasEOL && textoDe(p) === "") quebrou = true;
      continue;
    }
    const q = vistos[i++]!;
    // Nem toda mudança de linha vem marcada: o que desceu, subiu ou voltou para trás começou outra.
    const { frente, acima } = antes ? de(antes, q) : { frente: 0, acima: 0 };
    if (antes && juntos.has(q)) {
      // Onde o PDF.js viu o fim da linha, ele não pôs o espaço entre as palavras.
      if (quebrou && frente > 0.15 * q.altura && !/\s$/.test(antes.texto) && !/^\s/.test(q.texto)) {
        q.texto = ` ${q.texto}`;
        q.x -= frente * Math.cos(q.angulo);
        q.y -= frente * Math.sin(q.angulo);
        q.comprimento += frente;
      }
    } else if (antes) {
      if (quebrou || Math.abs(q.angulo - antes.angulo) > 0.02 || Math.abs(acima) > 0.6 * Math.max(q.altura, antes.altura) || frente < -q.altura) acabaALinha();
    }

    const [cos, sen] = [Math.cos(q.angulo), Math.sin(q.angulo)];
    const canto = (aoLongo: number, paraCima: number) => ({ x: q.x + aoLongo * cos - paraCima * sen, y: q.y + aoLongo * sen + paraCima * cos });
    const cantos = [canto(0, q.abaixo), canto(q.comprimento, q.abaixo), canto(0, q.acima), canto(q.comprimento, q.acima)];
    const quadro: Quadro = {
      x1: Math.min(...cantos.map((c) => c.x)),
      y1: Math.min(...cantos.map((c) => c.y)),
      x2: Math.max(...cantos.map((c) => c.x)),
      y2: Math.max(...cantos.map((c) => c.y)),
    };
    const trecho: Trecho = { texto: q.texto, quadro, fimDaLinha: false };
    const familia = letras[p.fontName]?.fontFamily;
    if (familia && LETRAS.has(familia)) trecho.letra = familia as Trecho["letra"];
    if (Math.abs(q.angulo) > 0.002) trecho.inclinado = { ...cantos[0]!, angulo: (q.angulo * 180) / Math.PI, comprimento: q.comprimento, altura: q.acima - q.abaixo };
    trechos.push(trecho);
    antes = q;
    quebrou = p.hasEOL;
  }
  acabaALinha();
  return trechos;
}
