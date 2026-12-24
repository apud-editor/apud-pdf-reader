// @vitest-environment node
// Para onde os links e o sumário levam, com o motor de verdade, em PDFs que não estão certos.
import { expect, it } from "vitest";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { achatar } from "./sumario.ts";

/** Um PDF de duas páginas. Os links da primeira levam à página 2, à 99 e a uma folha que não existe no arquivo. */
function comLinksQuebrados(): ArrayBuffer {
  const link = (destino: string, y: number) => `<</Type/Annot/Subtype/Link/Rect[50 ${y} 150 ${y + 20}]/Dest[${destino}/XYZ 0 700 0]>>`;
  const objetos = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>",
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Annots[${link("4 0 R", 600)}${link("98", 500)}${link("77 0 R", 400)}]>>`,
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]>>",
  ];
  let pdf = "%PDF-1.7\n";
  const onde = objetos.map((o, i) => {
    const aqui = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return aqui;
  });
  const indice = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n${onde.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 5/Root 1 0 R>>\nstartxref\n${indice}\n%%EOF`;
  return new TextEncoder().encode(pdf).buffer as ArrayBuffer;
}

it("um link para uma página que não existe não vira link; os outros continuam", async () => {
  const pdf = await (await motorDosTestes()).abrir(comLinksQuebrados());
  expect((await pdf.links(1)).map((l) => l.tipo === "dentro" && l.lugar.pagina)).toEqual([2]);
});

it("o PDF com o índice do arquivo estragado tem o sumário e os links do PDF bom", async () => {
  const motor = await motorDosTestes();
  const [bom, ruim] = [await motor.abrir(pdfDeProva("horta.pdf")), await motor.abrir(pdfDeProva("sem-indice.pdf"))];
  const nomes = achatar(await ruim.sumario()).map((n) => [n.id, n.titulo, n.lugar]);
  expect(nomes).toHaveLength(10);
  expect(nomes).toEqual(achatar(await bom.sumario()).map((n) => [n.id, n.titulo, n.lugar]));
  expect(await ruim.links(5)).toEqual(await bom.links(5));
});
