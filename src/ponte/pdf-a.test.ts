import { expect, it } from "vitest";
import exemplos from "../../testes/contratos/pdf-a.json";
import { abrirConvertido, SEM_NADA_A_DIZER, type Convertido } from "./pdf-a.ts";

/** Como pdf_a.rs, do programa, escreve. */
function envelope(convertido: unknown, pdf = "") {
  const dito = new TextEncoder().encode(JSON.stringify(convertido));
  const bytes = new Uint8Array(4 + dito.length + pdf.length);
  new DataView(bytes.buffer).setUint32(0, dito.length, true);
  bytes.set(dito, 4);
  bytes.set(new TextEncoder().encode(pdf), 4 + dito.length);
  return bytes.buffer;
}

it("separa o que se diz da cópia e o PDF novo", () => {
  const [tudo, jaEra] = exemplos satisfies Convertido[];
  const { convertido, pdf } = abrirConvertido(envelope(tudo, "%PDF-1.7"));
  expect(convertido).toEqual(tudo);
  expect(new TextDecoder().decode(pdf)).toBe("%PDF-1.7");
  expect(abrirConvertido(envelope(jaEra))).toEqual({ convertido: { ...SEM_NADA_A_DIZER, jaEra: true }, pdf: new Uint8Array() });
});

it("os dois lados falam dos mesmos campos", () => {
  for (const exemplo of exemplos) expect(Object.keys(exemplo).sort()).toEqual(Object.keys(SEM_NADA_A_DIZER).sort());
});
