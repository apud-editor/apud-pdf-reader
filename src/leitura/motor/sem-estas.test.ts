// @vitest-environment node
// Tirar da imagem as anotações que a tela desenha por cima, sem tirar mais nada.
import { createCanvas } from "@napi-rs/canvas";
import { beforeAll, expect, it } from "vitest";
import type { MotorDeTela, PdfAberto, Quadro } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "./para-testes.ts";

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));

/** Uma página de 200 × 100 pontos, com um grifo amarelo à esquerda, um carimbo vermelho no meio e um campo azul à direita. */
function pdfDeProvaGirado(giro: number): ArrayBuffer {
  const forma = (cor: string) => `<</Type/XObject/Subtype/Form/BBox[0 0 40 40]/Length ${cor.length + 16}>>stream\n${cor} 0 0 40 40 re f\nendstream`;
  const pecas = [
    "<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[7 0 R]>>>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Rotate ${giro}/Contents 4 0 R/Annots[5 0 R 6 0 R 7 0 R]>>`,
    "<</Length 18>>stream\n0 g 0 0 10 10 re f\nendstream",
    "<</Type/Annot/Subtype/Highlight/F 4/Rect[20 30 60 70]/QuadPoints[20 70 60 70 20 30 60 30]/C[1 1 0]/AP<</N 8 0 R>>>>",
    "<</Type/Annot/Subtype/Stamp/F 4/Rect[80 30 120 70]/AP<</N 9 0 R>>>>",
    "<</Type/Annot/Subtype/Widget/FT/Tx/T(campo)/F 4/Rect[140 30 180 70]/AP<</N 10 0 R>>>>",
    forma("1 1 0 rg"),
    forma("1 0 0 rg"),
    forma("0 0 1 rg"),
  ];
  let texto = "%PDF-1.7\n";
  const onde = pecas.map((p, i) => {
    const aqui = texto.length;
    texto += `${i + 1} 0 obj\n${p}\nendobj\n`;
    return aqui;
  });
  const indice = texto.length;
  texto += `xref\n0 ${pecas.length + 1}\n0000000000 65535 f \n${onde.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${pecas.length + 1}/Root 1 0 R>>\nstartxref\n${indice}\n%%EOF`;
  return new TextEncoder().encode(texto).buffer as ArrayBuffer;
}

async function cores(pdf: PdfAberto, semEstas?: string[], parte?: Quadro) {
  const tela = createCanvas(1, 1) as unknown as HTMLCanvasElement;
  await pdf.desenhar(1, tela, 1, undefined, parte, semEstas);
  const { data } = tela.getContext("2d")!.getImageData(0, 0, tela.width, tela.height);
  const conta = { amarelo: 0, vermelho: 0, azul: 0, preto: 0 };
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]! > 128, data[i + 1]! > 128, data[i + 2]! > 128];
    if (r && g && !b) conta.amarelo++;
    else if (r && !g && !b) conta.vermelho++;
    else if (!r && !g && b) conta.azul++;
    else if (!r && !g && !b) conta.preto++;
  }
  return Object.entries(conta).filter(([, n]) => n > 50).map(([cor]) => cor);
}

const TODAS = ["amarelo", "vermelho", "azul", "preto"];

it.each([0, 90, 180, 270])("página girada %i graus: sai só a que se pede, na página inteira e num pedaço", async (giro) => {
  const pdf = await motor.abrir(pdfDeProvaGirado(giro));
  expect(await cores(pdf)).toEqual(TODAS);
  expect(await cores(pdf, ["5R"])).toEqual(["vermelho", "azul", "preto"]);
  const pedaco = { x1: 0, y1: 0, x2: 130, y2: 100 };
  expect(await cores(pdf, undefined, pedaco)).toEqual(["amarelo", "vermelho", "preto"]);
  expect(await cores(pdf, ["5R"], pedaco)).toEqual(["vermelho", "preto"]);
  // O desenho seguinte, que não pediu nada, sai inteiro: a miniatura e a impressão contam com isso.
  expect(await cores(pdf)).toEqual(TODAS);
});

it("dois desenhos ao mesmo tempo não se misturam", async () => {
  const pdf = await motor.abrir(pdfDeProvaGirado(0));
  const [sem, com] = await Promise.all([cores(pdf, ["5R"]), cores(pdf)]);
  expect([sem, com]).toEqual([["vermelho", "azul", "preto"], TODAS]);
});

it("diz onde está cada anotação do arquivo, pelo mesmo nome", async () => {
  const pdf = await motor.abrir(pdfDeProvaGirado(90));
  expect(await pdf.anotacoesDoArquivo!(1)).toEqual([
    { nome: "5R", quadro: { x1: 20, y1: 30, x2: 60, y2: 70 } },
    { nome: "6R", quadro: { x1: 80, y1: 30, x2: 120, y2: 70 } },
    { nome: "7R", quadro: { x1: 140, y1: 30, x2: 180, y2: 70 } },
  ]);
  const deOutro = await motor.abrir(pdfDeProva("anotado-em-outro.pdf"));
  expect((await deOutro.anotacoesDoArquivo!(2)).length).toBeGreaterThan(0);
});
