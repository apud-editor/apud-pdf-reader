// O NOME DIGITADO, em três letras de mão. As letras vêm junto com o programa e só se abrem quando a janela pede; o que vai
// para o PDF é o desenho do nome, e não a letra.
import "@fontsource/caveat/latin-500.css";
import "@fontsource/caveat/latin-ext-500.css";
import "@fontsource/dancing-script/latin-500.css";
import "@fontsource/dancing-script/latin-ext-500.css";
import "@fontsource/mrs-saint-delafield/latin-400.css";
import "@fontsource/mrs-saint-delafield/latin-ext-400.css";
import { MAIOR_LARGURA, pintar, TINTAS, type Imagem } from "./imagem.ts";

export interface Letra {
  familia: string;
  peso: number;
  /** O tamanho em que ela aparece na janela. As três têm alturas muito diferentes. */
  corpo: number;
}

export const LETRAS: readonly Letra[] = [
  { familia: "Mrs Saint Delafield", peso: 400, corpo: 43 },
  { familia: "Dancing Script", peso: 500, corpo: 25 },
  { familia: "Caveat", peso: 500, corpo: 29 },
];

/** A medida se tira neste corpo, e vale na proporção para os outros. */
const CORPO = 100;
/** Em volta do nome, para o alisado da beirada e para a letra que o computador acerta aos pontos da tela. */
export const FOLGA = 6;

const fonte = ({ familia, peso }: Letra, corpo: number) => `${peso} ${corpo}px "${familia}"`;

/** Pronta quando os sinais do nome estão nas três. */
export const abrirLetras = (nome: string) => Promise.all(LETRAS.map((l) => document.fonts.load(fonte(l, CORPO), nome)));

/** O que o nome ocupa de verdade: as pontas destas letras saem muito da largura que elas dizem ter. */
export interface Medida {
  esquerda: number;
  acima: number;
  largura: number;
  altura: number;
}

let regua: CanvasRenderingContext2D | null | undefined;
export function medir(nome: string, letra: Letra): Medida | null {
  regua ??= document.createElement("canvas").getContext("2d");
  if (!regua) return null;
  regua.font = fonte(letra, CORPO);
  const { actualBoundingBoxLeft: esquerda, actualBoundingBoxRight: direita, actualBoundingBoxAscent: acima, actualBoundingBoxDescent: abaixo } = regua.measureText(nome);
  const [largura, altura] = [esquerda + direita, acima + abaixo];
  return largura > 0 && altura > 0 ? { esquerda: esquerda + FOLGA, acima: acima + FOLGA, largura: largura + 2 * FOLGA, altura: altura + 2 * FOLGA } : null;
}

export function escrever(nome: string, letra: Letra): Imagem | null {
  const m = medir(nome, letra);
  if (!m) return null;
  const vezes = Math.min(3, MAIOR_LARGURA / m.largura);
  return pintar(m.largura * vezes, m.altura * vezes, TINTAS.azul, (pincel) => {
    pincel.scale(vezes, vezes);
    pincel.font = fonte(letra, CORPO);
    pincel.fillText(nome, m.esquerda, m.acima);
  });
}

const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);

/** "Joana da Silva Prates": JSP. */
export const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter((p) => p && !LIGACOES.has(p.toLowerCase()))
    .map((p) => [...p][0]!.toUpperCase())
    .join("");
