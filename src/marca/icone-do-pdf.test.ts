// O ícone do arquivo PDF no Windows: `src-tauri/windows/pdf.ico`, montado por `scripts/icone-do-pdf.py`.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("cada tamanho do ícone tem o desenho feito para ele", () => {
  const ico = readFileSync("src-tauri/windows/pdf.ico");
  // Cabeçalho de 6 bytes e uma ficha de 16 por tamanho; a largura 0 quer dizer 256.
  const tamanhos = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
  const desenhos = readdirSync("src-tauri/windows/pdf-icone").map((nome) => parseInt(nome));
  expect(tamanhos).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  expect(desenhos.sort((a, b) => a - b)).toEqual(tamanhos);
});
