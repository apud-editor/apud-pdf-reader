// @vitest-environment node
// Num arquivo só dele: o defeito só aparecia no primeiro PDF aberto depois de o programa começar.
import { createCanvas } from "@napi-rs/canvas";
import { expect, it } from "vitest";
import { motorDosTestes, pdfDeProva } from "./para-testes.ts";

it("o primeiro PDF aberto também conta a página que saiu vazia por estrago", async () => {
  const pdf = await (await motorDosTestes()).abrir(pdfDeProva("conteudo-estragado.pdf"));
  await expect(pdf.desenhar(4, createCanvas(1, 1) as unknown as HTMLCanvasElement, 0.3)).rejects.toMatchObject({ name: "ErroDaPagina", numero: 4 });
});
