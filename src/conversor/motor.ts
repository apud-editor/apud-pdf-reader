// O PDF.js do programa. As pastas dele (letras de reserva, tabelas de letras orientais, decodificadores de imagem) são as
// mesmas da tela de leitura e vão dentro do programa: nada é buscado na internet.
import * as pdfjs from "pdfjs-dist";
import Trabalhador from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import { ENDERECO_DAS_PASTAS } from "../leitura/motor/enderecos.ts";
import type { MotorDoPdf } from "./ler/pdfjs.ts";

const portas = new WeakMap<object, Worker>();

export const motorDoPrograma: MotorDoPdf = {
  pdfjs,
  opcoes: () => {
    // Um trabalhador só deste PDF: o da tela de leitura segue livre.
    const porta = new Trabalhador();
    const worker = new pdfjs.PDFWorker({ port: porta as unknown as null });
    portas.set(worker, porta);
    const pastas = new URL(`${import.meta.env.BASE_URL}${ENDERECO_DAS_PASTAS}`, document.baseURI).href;
    return { worker, cMapUrl: `${pastas}cmaps/`, standardFontDataUrl: `${pastas}standard_fonts/`, wasmUrl: `${pastas}wasm/`, iccUrl: `${pastas}iccs/` };
  },
  fechar: ({ worker }) => {
    (worker as pdfjs.PDFWorker).destroy();
    portas.get(worker as object)?.terminate();
  },
};
