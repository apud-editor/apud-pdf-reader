// @vitest-environment node
import { expect, it, vi } from "vitest";
import { motorDosTestes, pdfDeProva } from "../../leitura/motor/para-testes.ts";
import { conferirPdf } from "./conferir.ts";
import { ErroDaFerramenta } from "./tipos.ts";

it("o PDF novo só passa se o PDF.js o abre com o número certo de páginas, e os bytes continuam inteiros", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const motor = await motorDosTestes();
  // Vem atrás de outra coisa, como o programa o manda.
  const prova = new Uint8Array(pdfDeProva("horta.pdf"));
  const tudo = new Uint8Array(4 + prova.length);
  tudo.set(prova, 4);
  const pdf = tudo.subarray(4);
  await conferirPdf(motor, pdf, 6);
  expect(pdf).toEqual(prova);
  await expect(conferirPdf(motor, pdf, 7)).rejects.toThrow(ErroDaFerramenta);
  await expect(conferirPdf(motor, new Uint8Array(pdfDeProva("estragado.pdf")), 1)).rejects.toThrow(ErroDaFerramenta);
});
