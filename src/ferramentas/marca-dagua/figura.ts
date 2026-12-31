// O DESENHO DA MARCA: o texto ou a imagem da pessoa, feito uma vez e usado em todas as páginas. A prévia e o PDF recebem os
// mesmos pontos. Do texto fica só o desenho: ele não aparece na busca nem se mistura ao que se copia do PDF.
import type { ImagemNaMontagem } from "../../ponte/montar.ts";
import { emBase64, oQueSeVe, pintar, type Cor, type Imagem } from "../assinar/imagem.ts";
import { ErroDeFoto, lerCabecalho } from "../molde/foto.ts";

/** Uma cor só ou, com `cores`, a de cada ponto: vermelho, verde e azul. */
export interface Figura extends Imagem {
  cores?: Uint8Array;
}

/** Moram aqui, e não em tema.css: são as cores que vão para dentro do PDF, iguais em qualquer tema. */
export const CORES = { cinza: [0x80, 0x80, 0x80], vermelho: [0xc8, 0x1e, 0x1e], azul: [0x1f, 0x4f, 0xc4] } as const satisfies Record<string, Cor>;
export type NomeDaCor = keyof typeof CORES;

/** Quanto ela cobre. Mesmo na "Forte", um texto preto embaixo continua bem mais escuro do que ela. */
export const FORCAS = { clara: 0.2, media: 0.35, forte: 0.5 } as const;
export type Forca = keyof typeof FORCAS;

export const razaoDe = ({ largura, altura }: Pick<Figura, "largura" | "altura">) => largura / altura;

// ─── o texto ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const LETRA = `"IBM Plex Sans", sans-serif`;
const PESO = 600;
/** Mais fino que isto não se percebe numa marca que se vê através. */
const [MAIOR_LARGURA, MAIOR_CORPO] = [1600, 320];
/** Em volta, para o que passa da medida da letra. */
const FOLGA = 0.1;

const fonte = (corpo: number) => `${PESO} ${corpo}px ${LETRA}`;

/** Pronta quando os sinais do texto estão na letra. O que ela não tem sai na letra do computador. */
export const abrirLetra = async (texto: string) => void (await document.fonts?.load(fonte(100), texto));

/** Nulo quando nada se vê no texto. */
export function escrever(texto: string, cor: Cor): Figura | null {
  const regua = document.createElement("canvas").getContext("2d");
  if (!regua) return null;
  regua.font = fonte(100);
  const m = regua.measureText(texto);
  const [largura, altura] = [m.actualBoundingBoxLeft + m.actualBoundingBoxRight, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent].map((n) => n / 100) as [number, number];
  if (!(largura > 0 && altura > 0)) return null;
  const corpo = Math.min(MAIOR_CORPO, MAIOR_LARGURA / (largura + 2 * FOLGA));
  return pintar((largura + 2 * FOLGA) * corpo, (altura + 2 * FOLGA) * corpo, cor, (pincel) => {
    pincel.font = fonte(corpo);
    pincel.fillText(texto, (m.actualBoundingBoxLeft / 100 + FOLGA) * corpo, (m.actualBoundingBoxAscent / 100 + FOLGA) * corpo);
  });
}

// ─── a imagem ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** No papel, dá uns 200 pontos por polegada. */
const MAIOR_LADO = 1400;

/** Rejeita com ErroDeFoto, ou com o erro do navegador, quando ela não abre. Nula quando é toda transparente. */
export async function abrirFigura(dados: ArrayBuffer): Promise<Figura | null> {
  if (lerCabecalho(new Uint8Array(dados)).tipo === "heic") throw new ErroDeFoto("heic");
  const inteira = await createImageBitmap(new Blob([dados]), { imageOrientation: "from-image" });
  const menor = Math.min(1, MAIOR_LADO / Math.max(inteira.width, inteira.height));
  const [largura, altura] = [Math.max(1, Math.round(inteira.width * menor)), Math.max(1, Math.round(inteira.height * menor))];
  const tela = new OffscreenCanvas(largura, altura);
  const pincel = tela.getContext("2d", { willReadFrequently: true })!;
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(inteira, 0, 0, largura, altura);
  inteira.close();
  // A beirada transparente não conta: o que se vê é que fica no meio da folha.
  const visto = oQueSeVe(alfaDe(pincel.getImageData(0, 0, largura, altura).data), largura, altura);
  if (!visto) return null;
  const miolo = pincel.getImageData(visto.x, visto.y, visto.largura, visto.altura).data;
  const alfa = alfaDe(miolo);
  if (alfa.includes(0)) corDosVizinhos(miolo, visto.largura, visto.altura);
  const cores = new Uint8Array(3 * alfa.length);
  for (let i = 0; i < alfa.length; i++) for (let c = 0; c < 3; c++) cores[3 * i + c] = miolo[4 * i + c]!;
  return { cor: [0, 0, 0], largura: visto.largura, altura: visto.altura, alfa, cores };
}

function alfaDe(pontos: Uint8ClampedArray): Uint8Array {
  const alfa = new Uint8Array(pontos.length / 4);
  for (let i = 0; i < alfa.length; i++) alfa[i] = pontos[4 * i + 3]!;
  return alfa;
}

/**
 * Um ponto transparente é preto por dentro, e quem mostra o PDF menor do que ele é mistura os vizinhos: a figura ganharia um
 * contorno escuro. Ele passa a ter a cor do ponto mais perto que se vê, e continua sem se ver.
 */
export function corDosVizinhos(pontos: Uint8ClampedArray, largura: number, altura: number) {
  const longe = new Float32Array(largura * altura).fill(Infinity);
  for (let i = 0; i < longe.length; i++) if (pontos[4 * i + 3]! >= QUASE_NADA) longe[i] = 0;
  // Uma ida, com os vizinhos de cima e o da esquerda, e uma volta, com os outros: cada ponto acaba com o mais perto.
  for (const passo of [1, -1]) {
    for (let k = 0; k < longe.length; k++) {
      const i = passo > 0 ? k : longe.length - 1 - k;
      if (!longe[i]) continue;
      const [x, y] = [i % largura, Math.floor(i / largura)];
      for (const [dx, dy, quanto] of VIZINHOS) {
        const [vx, vy] = [x - dx * passo, y - dy * passo];
        const v = vy * largura + vx;
        if (vx < 0 || vx >= largura || vy < 0 || vy >= altura || !(longe[v]! + quanto < longe[i]!)) continue;
        longe[i] = longe[v]! + quanto;
        pontos.copyWithin(4 * i, 4 * v, 4 * v + 3);
      }
    }
  }
}
/** Tão transparente que a cor guardada já não é a de verdade. */
const QUASE_NADA = 16;
const VIZINHOS = [
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
] as const;

// ─── para a tela e para o PDF ─────────────────────────────────────────────────────────────────────────────────────────

const enderecos = new WeakMap<Figura, string>();

/** O endereço para mostrá-la numa `<img>`, igual em todas as páginas. */
export function enderecoDe(figura: Figura): string | undefined {
  const ja = enderecos.get(figura);
  if (ja) return ja;
  const { cor, cores, largura, altura, alfa } = figura;
  const tela = Object.assign(document.createElement("canvas"), { width: largura, height: altura });
  const pincel = tela.getContext("2d");
  if (!pincel) return undefined;
  const pontos = pincel.createImageData(largura, altura);
  for (let i = 0; i < alfa.length; i++) {
    for (let c = 0; c < 3; c++) pontos.data[4 * i + c] = cores ? cores[3 * i + c]! : cor[c]!;
    pontos.data[4 * i + 3] = alfa[i]!;
  }
  pincel.putImageData(pontos, 0, 0);
  const endereco = tela.toDataURL();
  enderecos.set(figura, endereco);
  return endereco;
}

export const naMontagem = ({ cor, cores, largura, altura, alfa }: Figura): ImagemNaMontagem => ({ cor, largura, altura, alfa: emBase64(alfa), ...(cores && { cores: emBase64(cores) }) });
