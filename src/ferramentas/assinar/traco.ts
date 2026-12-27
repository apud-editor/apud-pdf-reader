// O QUE A PESSOA RISCA com o mouse, o touchpad, o dedo ou a caneta.
import type { Ponto } from "../../leitura/medidas.ts";
import { MAIOR_LARGURA, pintar, type Cor, type Imagem } from "./imagem.ts";

export type Traco = readonly Ponto[];

/** O lugar de desenhar, em pontos da tela. */
export const PAPEL = { largura: 524, altura: 214 };
export const GROSSURA = 3;
/** Mais perto que isto, o tremor da mão e o arredondado do mouse apareceriam. */
const PERTO = 2;
/** Uma rubrica pequena fica nítida no papel sem virar uma imagem enorme. */
const MAIS_NITIDA = 8;

export const longe = (a: Ponto, b: Ponto) => Math.hypot(a.x - b.x, a.y - b.y) >= PERTO;

/** Curvas entre os pontos do meio: o traço passa liso, sem bico em cada ponto. Um ponto sozinho é um pingo. */
export function caminho(traco: Traco): string {
  const [primeiro, ...resto] = traco;
  if (!primeiro) return "";
  const n = (v: number) => +v.toFixed(2);
  let d = `M${n(primeiro.x)} ${n(primeiro.y)}`;
  if (!resto.length) return `${d}h.01`;
  for (let i = 0; i < resto.length - 1; i++) {
    const [p, depois] = [resto[i]!, resto[i + 1]!];
    d += `Q${n(p.x)} ${n(p.y)} ${n((p.x + depois.x) / 2)} ${n((p.y + depois.y) / 2)}`;
  }
  const fim = resto.at(-1)!;
  return `${d}L${n(fim.x)} ${n(fim.y)}`;
}

/** O que se vê no lugar de desenhar: o que saiu dele não entra. */
export function pintarTracos(tracos: readonly Traco[], cor: Cor): Imagem | null {
  const pontos = tracos.flat();
  if (!pontos.length) return null;
  const [xs, ys] = [pontos.map((p) => p.x), pontos.map((p) => p.y)];
  const menor = (v: number[]) => Math.max(0, v.reduce((a, b) => Math.min(a, b)) - GROSSURA);
  const maior = (v: number[], ate: number) => Math.min(ate, v.reduce((a, b) => Math.max(a, b)) + GROSSURA);
  const [x, y] = [menor(xs), menor(ys)];
  const [largura, altura] = [maior(xs, PAPEL.largura) - x, maior(ys, PAPEL.altura) - y];
  if (largura <= 0 || altura <= 0) return null;
  const vezes = Math.min(MAIS_NITIDA, MAIOR_LARGURA / largura);
  return pintar(largura * vezes, altura * vezes, cor, (pincel) => {
    pincel.scale(vezes, vezes);
    pincel.translate(-x, -y);
    pincel.lineWidth = GROSSURA;
    pincel.lineCap = pincel.lineJoin = "round";
    for (const t of tracos) pincel.stroke(new Path2D(caminho(t)));
  });
}
