// Nas páginas de prova: o reconhecimento de texto de verdade, para as páginas que são imagem.
import type { PedidoDeWord } from "../../contratos/conversor.ts";
import { criarLeitor } from "../../reconhecer/index.ts";
import { abrir } from "../ler/pdfjs.ts";
import { motorDoPrograma } from "../motor.ts";

const ESCALA = 300 / 72;

export async function lendo<T>(pdf: ArrayBuffer, fazer: (reconhecido: NonNullable<PedidoDeWord["reconhecido"]>) => Promise<T>): Promise<T> {
  const leitor = criarLeitor({ maximo: 1 });
  const { doc, fechar } = await abrir(motorDoPrograma, pdf);
  try {
    return await fazer(async (pagina) => {
      const folha = await doc.getPage(pagina);
      const vista = folha.getViewport({ scale: ESCALA });
      const tela = document.createElement("canvas");
      [tela.width, tela.height] = [Math.round(vista.width), Math.round(vista.height)];
      await folha.render({ canvas: tela, viewport: vista }).promise;
      const imagem = await new Promise<Blob>((r) => tela.toBlob((b) => r(b!), "image/png"));
      return { ...(await leitor.lerPagina(imagem, "por")), escala: ESCALA };
    });
  } finally {
    await fechar();
    await leitor.fechar();
  }
}
