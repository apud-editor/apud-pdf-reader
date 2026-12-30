// A página de prova: converte um PDF num Chrome de verdade, com o reconhecimento de texto quando se pede.
import type { PedidoDeWord, ValeConferir } from "../../contratos/conversor.ts";
import { criarLeitor } from "../../reconhecer/index.ts";
import { pdfEmExcel, pdfEmWord } from "../index.ts";
import { abrir } from "../ler/pdfjs.ts";
import { motorDoPrograma } from "../motor.ts";

export interface Prova {
  converter(endereco: string, comReconhecimento?: boolean): Promise<{ word: number[]; conferir: ValeConferir[] }>;
  planilha(endereco: string): Promise<{ excel: number[] | null; conferir: ValeConferir[] }>;
}

const ESCALA = 300 / 72;

const prova: Prova = {
  async converter(endereco, comReconhecimento) {
    const pdf = await (await fetch(endereco)).arrayBuffer();
    return comReconhecimento ? lendo(pdf, async (reconhecido) => emNumeros(await pdfEmWord({ pdf, reconhecido }))) : emNumeros(await pdfEmWord({ pdf }));
  },
  async planilha(endereco) {
    const pdf = await (await fetch(endereco)).arrayBuffer();
    const { arquivo, conferir } = await lendo(pdf, (reconhecido) => pdfEmExcel({ pdf, reconhecido }));
    return { excel: arquivo && [...new Uint8Array(await arquivo.arrayBuffer())], conferir };
  },
};

async function lendo<T>(pdf: ArrayBuffer, fazer: (reconhecido: NonNullable<PedidoDeWord["reconhecido"]>) => Promise<T>): Promise<T> {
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

async function emNumeros(r: Awaited<ReturnType<typeof pdfEmWord>>) {
  return { word: [...new Uint8Array(await r.arquivo.arrayBuffer())], conferir: r.conferir };
}

Object.assign(window, { prova });
