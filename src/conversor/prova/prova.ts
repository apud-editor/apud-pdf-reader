// A página de prova: converte um PDF num Chrome de verdade, com o reconhecimento de texto quando se pede.
import type { ValeConferir } from "../../contratos/conversor.ts";
import type { Bloco } from "../../contratos/reconhecer.ts";
import { criarLeitor } from "../../reconhecer/index.ts";
import { pdfEmWord } from "../index.ts";
import { abrir } from "../ler/pdfjs.ts";
import { motorDoPrograma } from "../motor.ts";

export interface Prova {
  converter(endereco: string, comReconhecimento?: boolean): Promise<{ word: number[]; conferir: ValeConferir[] }>;
}

const ESCALA = 300 / 72;

const prova: Prova = {
  async converter(endereco, comReconhecimento) {
    const pdf = await (await fetch(endereco)).arrayBuffer();
    if (!comReconhecimento) return emNumeros(await pdfEmWord({ pdf }));
    const leitor = criarLeitor({ maximo: 1 });
    const { doc, fechar } = await abrir(motorDoPrograma, pdf);
    try {
      const reconhecido = async (pagina: number): Promise<{ blocos: Bloco[]; escala: number }> => {
        const folha = await doc.getPage(pagina);
        const vista = folha.getViewport({ scale: ESCALA });
        const tela = document.createElement("canvas");
        [tela.width, tela.height] = [Math.round(vista.width), Math.round(vista.height)];
        await folha.render({ canvas: tela, viewport: vista }).promise;
        const imagem = await new Promise<Blob>((r) => tela.toBlob((b) => r(b!), "image/png"));
        return { blocos: await leitor.ler(imagem, "por"), escala: ESCALA };
      };
      return emNumeros(await pdfEmWord({ pdf, reconhecido }));
    } finally {
      await fechar();
      await leitor.fechar();
    }
  },
};

async function emNumeros(r: Awaited<ReturnType<typeof pdfEmWord>>) {
  return { word: [...new Uint8Array(await r.arquivo.arrayBuffer())], conferir: r.conferir };
}

Object.assign(window, { prova });
