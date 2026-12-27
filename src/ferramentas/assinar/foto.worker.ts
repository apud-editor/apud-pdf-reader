// Abre a foto e tira o papel dela fora da tela, num trabalhador próprio, para o programa não travar.
import type { Imagem } from "./imagem.ts";
import { tirarFundo } from "./tirar-fundo.ts";

/** `imagem` nula: não há assinatura na foto. Sem resposta, `estragada`: o navegador não a abre. */
export type RespostaDaFoto = { imagem: Imagem | null } | { estragada: true };

/** Mais que isto não deixa a assinatura mais nítida, e a conta demora. */
const MAIOR_LADO = 1600;

async function olhar(foto: Blob): Promise<Imagem | null> {
  const inteira = await createImageBitmap(foto, { imageOrientation: "from-image" });
  const menor = Math.min(1, MAIOR_LADO / Math.max(inteira.width, inteira.height));
  const [largura, altura] = [Math.max(1, Math.round(inteira.width * menor)), Math.max(1, Math.round(inteira.height * menor))];
  const pincel = new OffscreenCanvas(largura, altura).getContext("2d", { willReadFrequently: true })!;
  // Uma imagem de fundo transparente é um desenho em papel branco.
  pincel.fillStyle = "#fff";
  pincel.fillRect(0, 0, largura, altura);
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(inteira, 0, 0, largura, altura);
  inteira.close();
  return tirarFundo(pincel.getImageData(0, 0, largura, altura));
}

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  const resposta: RespostaDaFoto = await olhar(data).then(
    (imagem) => ({ imagem }),
    () => ({ estragada: true }),
  );
  self.postMessage(resposta);
};
