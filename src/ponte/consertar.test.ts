import { expect, it } from "vitest";
import { abrirConserto, type Conserto } from "./consertar.ts";

/** Como consertar.rs, do programa, escreve. */
function envelope(conserto: Conserto, pdf = "") {
  const dito = new TextEncoder().encode(JSON.stringify(conserto));
  const bytes = new Uint8Array(4 + dito.length + pdf.length);
  new DataView(bytes.buffer).setUint32(0, dito.length, true);
  bytes.set(dito, 4);
  bytes.set(new TextEncoder().encode(pdf), 4 + dito.length);
  return bytes.buffer;
}

it("separa o que se diz do conserto e o PDF novo", () => {
  const { conserto, pdf } = abrirConserto(envelope({ deu: "em-ordem", paginas: 6 }, "%PDF-1.7"));
  expect(conserto).toEqual({ deu: "em-ordem", paginas: 6 });
  expect(new TextDecoder().decode(pdf)).toBe("%PDF-1.7");
  expect(abrirConserto(envelope({ deu: "nao-e-pdf", o_que: "vazio" })).pdf.length).toBe(0);
});
