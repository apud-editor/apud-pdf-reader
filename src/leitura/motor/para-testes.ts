// O motor de verdade fora da janela, para os testes: o mesmo PDF.js, com o trabalhador na mesma linha de execução.
// Chame num teste com `// @vitest-environment node`.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type * as Pdfjs from "pdfjs-dist";
import { criarMotor } from "./motor.ts";

export async function motorDosTestes() {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs" as string)) as typeof Pdfjs;
  const ouvintes = new Set<(texto: string) => void>();
  const manda = (...partes: unknown[]) => ouvintes.forEach((f) => f(partes.join(" ")));
  console.info = manda;
  console.warn = manda;
  return criarMotor({
    pdfjs,
    pastas: fileURLToPath(new URL("../../../node_modules/pdfjs-dist/", import.meta.url)),
    novoTrabalhador: (verbosity) => ({ worker: new pdfjs.PDFWorker({ verbosity }), ouvir: (f) => void ouvintes.add(f), quebrou: new Promise<never>(() => {}), fechar: () => {} }),
  });
}

export function pdfDeProva(nome: string): ArrayBuffer {
  return new Uint8Array(readFileSync(new URL(`../../../testes/pdfs/${nome}`, import.meta.url))).buffer as ArrayBuffer;
}
