// @vitest-environment node
import "../pecas/para-testes-no-node.ts";
import { expect, it } from "vitest";
import { abrirMontado } from "./montar.ts";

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
