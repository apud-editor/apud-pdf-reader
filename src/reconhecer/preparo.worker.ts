// Arruma a imagem fora da tela, num trabalhador próprio, para o programa não travar.
import { anguloDaArrumacao, clarearFundo, examinar, paraCinza, paraPgm, tamanhoGirado, tirarPontinhos, type Cinza, type Tamanho } from "./imagem.ts";
import type { Exame } from "../contratos/reconhecer.ts";

export interface Arrumada {
  /** A imagem pronta para o Tesseract. */
  pgm: Uint8Array<ArrayBuffer>;
  original: Tamanho;
  exame: Exame;
}

export type RespostaDoPreparo = { arrumada: Arrumada } | { erro: string };

function desenhar(largura: number, altura: number) {
  const tela = new OffscreenCanvas(largura, altura);
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Não deu para desenhar a imagem");
  return { tela, ctx };
}

function cinzaDe(ctx: OffscreenCanvasRenderingContext2D, { largura, altura }: Tamanho): Cinza {
  return paraCinza(ctx.getImageData(0, 0, largura, altura).data, largura, altura);
}

async function arrumar(imagem: ImageBitmap | Blob): Promise<Arrumada> {
  const bitmap = imagem instanceof Blob ? await createImageBitmap(imagem) : imagem;
  const original = { largura: bitmap.width, altura: bitmap.height };
  const de = desenhar(original.largura, original.altura);
  de.ctx.fillStyle = "#fff";
  de.ctx.fillRect(0, 0, original.largura, original.altura);
  de.ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const clara = tirarPontinhos(clarearFundo(cinzaDe(de.ctx, original)));
  const exame = examinar(clara);
  const angulo = anguloDaArrumacao(exame);
  if (angulo === 0) return { pgm: paraPgm(clara), original, exame };

  const rgba = new ImageData(original.largura, original.altura);
  const pontos = new Uint32Array(rgba.data.buffer);
  for (let i = 0; i < pontos.length; i++) pontos[i] = 0xff000000 | (clara.dados[i]! * 0x010101);
  de.ctx.putImageData(rgba, 0, 0);

  const girado = tamanhoGirado(original, angulo);
  const para = desenhar(girado.largura, girado.altura);
  para.ctx.fillStyle = "#fff";
  para.ctx.fillRect(0, 0, girado.largura, girado.altura);
  para.ctx.imageSmoothingQuality = "high";
  para.ctx.translate(girado.largura / 2, girado.altura / 2);
  para.ctx.rotate((angulo * Math.PI) / 180);
  para.ctx.drawImage(de.tela, -original.largura / 2, -original.altura / 2);
  return { pgm: paraPgm(cinzaDe(para.ctx, girado)), original, exame };
}

self.onmessage = async ({ data }: MessageEvent<ImageBitmap | Blob>) => {
  try {
    const arrumada = await arrumar(data);
    self.postMessage({ arrumada } satisfies RespostaDoPreparo, { transfer: [arrumada.pgm.buffer] });
  } catch (erro) {
    self.postMessage({ erro: erro instanceof Error ? erro.message : String(erro) } satisfies RespostaDoPreparo);
  }
};
