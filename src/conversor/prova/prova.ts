// A página de prova: converte um PDF num Chrome de verdade, com o reconhecimento de texto quando se pede.
import type { ValeConferir } from "../../contratos/conversor.ts";
import { pdfEmExcel, pdfEmWord } from "../index.ts";
import { lendo } from "./lendo.ts";

export interface Prova {
  converter(endereco: string, comReconhecimento?: boolean): Promise<{ word: number[]; conferir: ValeConferir[] }>;
  planilha(endereco: string): Promise<{ excel: number[] | null; conferir: ValeConferir[] }>;
}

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

async function emNumeros(r: Awaited<ReturnType<typeof pdfEmWord>>) {
  return { word: [...new Uint8Array(await r.arquivo.arrayBuffer())], conferir: r.conferir };
}

Object.assign(window, { prova });
