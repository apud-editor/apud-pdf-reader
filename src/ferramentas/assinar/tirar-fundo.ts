// TIRAR O PAPEL DE UMA FOTO, e ficar só com a assinatura. Sem a tela: roda num trabalhador (foto.worker.ts).
import type { Cor, Imagem } from "./imagem.ts";

export interface Foto {
  /** Vermelho, verde, azul e transparência de cada ponto, como a `ImageData` do navegador. */
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** O papel é visto em blocos deste lado, em pontos da foto. */
const BLOCO = 16;
/** Em papel pautado, as linhas se juntam ao traço e vão até a beirada: aí se tenta de novo, só com o que é mais escuro. */
const TENTATIVAS = [1, 1.7, 2.8];
/** Em volta da assinatura, para a ponta do traço não sair cortada. */
const FOLGA = 6;
/** Lápis e caneta fraca escurecem até esta luz, na mesma cor, para se lerem no papel. */
const LUZ = 80;

/** Uma medida por bloco do papel. */
interface Grade {
  valores: Float32Array;
  largura: number;
  altura: number;
}

/** Nula quando não há uma assinatura na foto. */
export function tirarFundo(foto: Foto): Imagem | null {
  const { data, width: w, height: h } = foto;
  const papel = [0, 1, 2].map((canal) => papelDe(foto, canal));
  const papelEm = (canal: number, x: number, y: number) => Math.max(8, entre(papel[canal]!, x / BLOCO - 0.5, y / BLOCO - 0.5));

  // Quanto cada ponto é mais escuro do que o papel dali.
  const escuro = new Float32Array(w * h);
  for (let y = 0, k = 0; y < h; y++)
    for (let x = 0; x < w; x++, k++) {
      let maior = 0;
      for (let c = 0; c < 3; c++) maior = Math.max(maior, 1 - data[4 * k + c]! / papelEm(c, x, y));
      escuro[k] = maior;
    }

  // O corte sai do ruído da própria foto.
  const amostra = Float32Array.from({ length: Math.ceil(escuro.length / 7) }, (_, i) => escuro[i * 7]!).sort();
  const meio = amostra[amostra.length >> 1]!;
  const ruido = amostra[Math.floor(amostra.length * 0.84)]! - meio;
  const corte = Math.max(0.1, meio + 5 * ruido);
  for (const vezes of TENTATIVAS) {
    const achou = corte * vezes < 0.6 && acharTracos(foto, escuro, corte * vezes, papelEm);
    if (achou) return achou;
  }
  return null;
}

/** A cor do papel em cada pedaço: o claro de cada bloco, fechado (some o traço) e alisado (fica a sombra). */
function papelDe({ data, width: w, height: h }: Foto, canal: number): Grade {
  const [largura, altura] = [Math.ceil(w / BLOCO), Math.ceil(h / BLOCO)];
  const valores = new Float32Array(largura * altura);
  const bloco: number[] = [];
  for (let j = 0; j < altura; j++)
    for (let i = 0; i < largura; i++) {
      bloco.length = 0;
      for (let y = j * BLOCO; y < Math.min(h, (j + 1) * BLOCO); y += 2) for (let x = i * BLOCO; x < Math.min(w, (i + 1) * BLOCO); x += 2) bloco.push(data[4 * (y * w + x) + canal]!);
      bloco.sort((a, b) => a - b);
      valores[j * largura + i] = bloco[Math.floor(bloco.length * 0.8)]!;
    }
  const fechado = filtrar(filtrar({ valores, largura, altura }, 3, Math.max), 3, Math.min);
  return filtrar(fechado, 1, null);
}

/** Cada valor vira o maior, o menor ou (sem conta) a média dos vizinhos, até `raio` blocos dele. */
function filtrar({ valores, largura, altura }: Grade, raio: number, conta: ((a: number, b: number) => number) | null): Grade {
  const passo = (de: Float32Array, dx: number, dy: number) => {
    const para = new Float32Array(de.length);
    for (let y = 0; y < altura; y++)
      for (let x = 0; x < largura; x++) {
        let v = conta ? de[y * largura + x]! : 0;
        for (let i = -raio; i <= raio; i++) {
          const vizinho = de[Math.min(altura - 1, Math.max(0, y + i * dy)) * largura + Math.min(largura - 1, Math.max(0, x + i * dx))]!;
          v = conta ? conta(v, vizinho) : v + vizinho;
        }
        para[y * largura + x] = conta ? v : v / (2 * raio + 1);
      }
    return para;
  };
  return { valores: passo(passo(valores, 1, 0), 0, 1), largura, altura };
}

/** O valor entre os quatro blocos em volta do ponto. */
function entre({ valores, largura, altura }: Grade, x: number, y: number): number {
  const [px, py] = [Math.min(largura - 1, Math.max(0, x)), Math.min(altura - 1, Math.max(0, y))];
  const [i, j] = [Math.floor(px), Math.floor(py)];
  const [a, b] = [px - i, py - j];
  const [i2, j2] = [Math.min(largura - 1, i + 1), Math.min(altura - 1, j + 1)];
  const em = (n: number, m: number) => valores[m * largura + n]!;
  return (em(i, j) * (1 - a) + em(i2, j) * a) * (1 - b) + (em(i, j2) * (1 - a) + em(i2, j2) * a) * b;
}

/** Pontos escuros ligados entre si. */
interface Grupo {
  pontos: number;
  /** O mais escuro deles. */
  forte: number;
  naBeirada: boolean;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** De cada ponto, o número do grupo dele (0, nenhum), e os grupos. */
function juntar(escuro: Float32Array, w: number, h: number, baixo: number): { dono: Int32Array; grupos: (Grupo | null)[] } {
  const dono = new Int32Array(escuro.length);
  const pilha = new Int32Array(escuro.length);
  const grupos: (Grupo | null)[] = [null];
  for (let comeco = 0; comeco < escuro.length; comeco++) {
    if (dono[comeco] || escuro[comeco]! < baixo) continue;
    const g: Grupo = { pontos: 0, forte: 0, naBeirada: false, x0: w, x1: 0, y0: h, y1: 0 };
    const id = grupos.push(g) - 1;
    let topo = 0;
    pilha[topo++] = comeco;
    dono[comeco] = id;
    while (topo) {
      const k = pilha[--topo]!;
      const x = k % w;
      const y = (k - x) / w;
      g.pontos++;
      g.forte = Math.max(g.forte, escuro[k]!);
      g.x0 = Math.min(g.x0, x);
      g.x1 = Math.max(g.x1, x);
      g.y0 = Math.min(g.y0, y);
      g.y1 = Math.max(g.y1, y);
      if (!x || !y || x === w - 1 || y === h - 1) g.naBeirada = true;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const q = yy * w + xx;
          if (dono[q] || escuro[q]! < baixo) continue;
          dono[q] = id;
          pilha[topo++] = q;
        }
    }
  }
  return { dono, grupos };
}

function acharTracos({ data, width: w, height: h }: Foto, escuro: Float32Array, baixo: number, papelEm: (canal: number, x: number, y: number) => number): Imagem | null {
  const n = w * h;
  const { dono, grupos } = juntar(escuro, w, h, baixo);
  // Fora: os pontinhos, e o que encosta na beirada (a mesa).
  const serve = (g: Grupo | null): g is Grupo => !!g && !g.naBeirada && g.pontos >= n * 2e-5 && g.forte >= baixo * 1.5;
  const maior = grupos.reduce<Grupo | null>((m, g) => (serve(g) && g.pontos > (m?.pontos ?? 0) ? g : m), null);
  if (!maior) return null;
  // O pingo do i é pequeno, mas tão escuro quanto o resto. A sujeira é pequena e clara.
  const bom = grupos.map((g) => serve(g) && g.forte >= maior.forte * 0.5);
  const bons = grupos.filter((_g, i): _g is Grupo => bom[i]!);
  const total = bons.reduce((soma, g) => soma + g.pontos, 0);
  if (total < n * 3e-4 || total > n * 0.25) return null;
  const [x0, y0] = [Math.min(...bons.map((g) => g.x0)), Math.min(...bons.map((g) => g.y0))];
  const [x1, y1] = [Math.max(...bons.map((g) => g.x1)), Math.max(...bons.map((g) => g.y1))];
  if (x1 - x0 < 40 || y1 - y0 < 12) return null;

  // A transparência vai do corte até o escuro comum da tinta. A cor é a média da tinta, com a luz do papel descontada.
  const fortes: number[] = [];
  for (let k = 0; k < n; k += 3) if (bom[dono[k]!]) fortes.push(escuro[k]!);
  fortes.sort((a, b) => a - b);
  const cheio = Math.max(baixo + 0.05, fortes[Math.floor(fortes.length * 0.6)] ?? 0);
  const [esquerda, alto] = [Math.max(0, x0 - FOLGA), Math.max(0, y0 - FOLGA)];
  const largura = Math.min(w - 1, x1 + FOLGA) - esquerda + 1;
  const altura = Math.min(h - 1, y1 + FOLGA) - alto + 1;
  const alfa = new Uint8Array(largura * altura);
  const soma = [0, 0, 0];
  let inteiros = 0;
  for (let y = 0, i = 0; y < altura; y++)
    for (let x = 0; x < largura; x++, i++) {
      const k = (y + alto) * w + x + esquerda;
      if (!bom[dono[k]!]) continue;
      const quanto = Math.min(1, Math.max(0, (escuro[k]! - baixo * 0.7) / (cheio - baixo * 0.7)));
      alfa[i] = Math.round(255 * quanto);
      if (quanto < 1) continue;
      inteiros++;
      for (let c = 0; c < 3; c++) soma[c]! += Math.min(1, data[4 * k + c]! / papelEm(c, x + esquerda, y + alto));
    }
  const [r, g, b] = soma.map((s) => (255 * s) / Math.max(1, inteiros)) as [number, number, number];
  const clareza = Math.max(1, 0.3 * r + 0.59 * g + 0.11 * b);
  return { cor: [r, g, b].map((c) => Math.round(c * Math.min(1, LUZ / clareza))) as unknown as Cor, largura, altura, alfa };
}
