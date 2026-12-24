// @vitest-environment node
import { expect, it } from "vitest";
import combinado from "../../testes/contratos/cobrir.json";
import { abrirCoberto, abrirLetras, type Coberto, type Trecho } from "./cobrir.ts";

// O mesmo que tests/cobrir.rs da oficina lê: mudou um nome de um lado só, um dos dois cai.
const coberto: Coberto = combinado.coberto;
combinado.trechos as unknown as Trecho[];

it("lê as letras de cada página, também as de uma página sem nenhuma", () => {
  const paginas = [[["J", [10, 20, 16.5, 30]], ["\n", [16.5, 20, 16.5, 30]]], [], [["😀", [1, 2, 3, 4]]]] as [string, number[]][][];
  const bytes = new DataView(new ArrayBuffer(paginas.reduce((n, p) => n + 4 + 20 * p.length, 0)));
  let i = 0;
  for (const letras of paginas) {
    bytes.setUint32(i, letras.length, true);
    i += 4;
    for (const [sinal, quadro] of letras) {
      // O fim de linha não está escrito no PDF: vem com o primeiro bit ligado.
      bytes.setUint32(i, (sinal.codePointAt(0)! | (sinal === "\n" ? 1 << 31 : 0)) >>> 0, true);
      quadro.forEach((n, k) => bytes.setFloat32(i + 4 + 4 * k, n, true));
      i += 20;
    }
  }
  expect(abrirLetras(bytes).map((l) => [String.fromCodePoint(...l.sinais), [...l.quadros]])).toEqual([
    ["J\n", [10, 20, 16.5, 30, 16.5, 20, 16.5, 30]],
    ["", []],
    ["😀", [1, 2, 3, 4]],
  ]);
});

it("separa o resumo do PDF que vem atrás dele", () => {
  const [json, pdf] = [new TextEncoder().encode(JSON.stringify(coberto)), new TextEncoder().encode("%PDF-1.7")];
  const tudo = new Uint8Array([...new Uint8Array(Uint32Array.of(json.length).buffer), ...json, ...pdf]);
  const aberto = abrirCoberto(tudo.buffer);
  expect(aberto.resumo).toEqual(coberto);
  expect(new TextDecoder().decode(aberto.pdf)).toBe("%PDF-1.7");
});
