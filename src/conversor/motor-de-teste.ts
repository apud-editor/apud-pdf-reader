// O PDF.js do Node, para os testes.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { join } from "node:path";
import type { ModuloPdfJs, MotorDoPdf } from "./ler/pdfjs.ts";

const pasta = (nome: string) => join(process.cwd(), "node_modules", "pdfjs-dist", nome) + "/";

export const motorDeTeste: MotorDoPdf = {
  pdfjs: pdfjs as unknown as ModuloPdfJs,
  opcoes: () => ({ cMapUrl: pasta("cmaps"), standardFontDataUrl: pasta("standard_fonts"), wasmUrl: pasta("wasm"), iccUrl: pasta("iccs") }),
};
