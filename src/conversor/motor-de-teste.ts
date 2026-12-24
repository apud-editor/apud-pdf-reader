// O PDF.js do Node, para os testes.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { join } from "node:path";
import { falaDeEstrago } from "../leitura/motor/avisos.ts";
import type { ModuloPdfJs, MotorDoPdf } from "./ler/pdfjs.ts";

const pasta = (nome: string) => join(process.cwd(), "node_modules", "pdfjs-dist", nome) + "/";

// Aqui o PDF.js trabalha na mesma linha de execução: o que ele resmunga sai no console.
let estragos = 0;
const ouvir = (...partes: unknown[]) => {
  if (falaDeEstrago(partes.join(" "))) estragos++;
};
console.warn = ouvir;
console.info = ouvir;

export const motorDeTeste: MotorDoPdf = {
  pdfjs: pdfjs as unknown as ModuloPdfJs,
  opcoes: () => ({ cMapUrl: pasta("cmaps"), standardFontDataUrl: pasta("standard_fonts"), wasmUrl: pasta("wasm"), iccUrl: pasta("iccs") }),
  estragos: () => estragos,
};
