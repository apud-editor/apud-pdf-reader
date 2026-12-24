// @vitest-environment node
import { expect, it } from "vitest";
import { motorDosTestes, pdfDeProva } from "../leitura/motor/para-testes.ts";
import { abrirMontado, conferirMontado } from "./montar.ts";

it("separa os avisos do PDF que vem atrás deles", () => {
  const avisos = [{ aviso: "sem-senha", fonte: 0 }, { aviso: "pagina-em-branco", fonte: 1, pagina: 3 }];
  const [json, pdf] = [new TextEncoder().encode(JSON.stringify(avisos)), new TextEncoder().encode("%PDF-1.7")];
  const tudo = new Uint8Array(4 + json.length + pdf.length);
  new DataView(tudo.buffer).setUint32(0, json.length, true);
  tudo.set(json, 4);
  tudo.set(pdf, 4 + json.length);
  const montado = abrirMontado(tudo.buffer);
  expect(montado.avisos).toEqual(avisos);
  expect(new TextDecoder().decode(montado.pdf)).toBe("%PDF-1.7");
});

it("o PDF novo só passa se o PDF.js o abre com o número certo de páginas, e os bytes continuam inteiros", async () => {
  const motor = await motorDosTestes();
  const pdf = new Uint8Array(pdfDeProva("horta.pdf"));
  const tamanho = pdf.length;
  await conferirMontado(motor, pdf, 6);
  expect(pdf.length).toBe(tamanho);
  await expect(conferirMontado(motor, pdf, 7)).rejects.toMatchObject({ motivo: "outro" });
  await expect(conferirMontado(motor, new Uint8Array(pdfDeProva("estragado.pdf")), 1)).rejects.toThrow();
});
