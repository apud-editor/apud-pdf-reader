// O trabalhador que lê o PDF, fora da tela. É o do PDF.js, com uma diferença: o que ele escreveria no console chega
// à tela como aviso (ver avisos.ts). O `import` fica parado no alto: ele começa a ouvir antes da primeira mensagem.
import "pdfjs-dist/build/pdf.worker.min.mjs";
import { PARA_OS_AVISOS } from "./avisos.ts";

const manda = (...partes: unknown[]) => postMessage({ targetName: PARA_OS_AVISOS, texto: partes.join(" ") });
console.warn = manda;
console.info = manda;
