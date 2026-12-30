// Só para o navegador (`npm run dev`), que não imprime sozinho: cada página vira uma foto, com o texto por trás, para a
// tela ter o que mostrar. No programa quem imprime é o Windows, e o texto é texto.
import { pdfDeFolhas } from "./imagens-em-pdf-de-mentira.ts";
import type { ConversorDoWord } from "./word-em-pdf.ts";

const NITIDO = 2;

export const deMentira: ConversorDoWord = {
  temWord: async () => false,
  abrir: async (parar) => ({
    peloWord: () => Promise.reject(new Error("no navegador não há Word")),
    async imprimir(folhas) {
      const { desenharFolha } = await import("../conversor/word/index.ts");
      const textos = [...new DOMParser().parseFromString(folhas.html, "text/html").querySelectorAll(".folha")].map((f) => f.textContent ?? "");
      const prontas = [];
      for (const [i, { largura, altura }] of folhas.tamanhos.entries()) {
        parar.throwIfAborted();
        const tela = document.createElement("canvas");
        (await desenharFolha(folhas, i)).desenhar(tela, NITIDO);
        const foto = await new Promise<Blob | null>((r) => tela.toBlob(r, "image/jpeg", 0.9));
        const jpg = { bytes: new Uint8Array(await foto!.arrayBuffer()), largura: tela.width, altura: tela.height };
        prontas.push({ largura, altura, imagem: { x: 0, y: 0, largura, altura }, jpg, texto: textos[i] });
      }
      return pdfDeFolhas(prontas);
    },
    fechar() {},
  }),
};
