// Só para o navegador (`npm run dev`): faz um PDF simples com as mesmas folhas, para a tela ter o que mostrar. Aqui a
// foto é redesenhada; no programa o JPG entra como está.
import type { FolhaDeImagem, Montador } from "./imagens-em-pdf.ts";

async function comoJpg(caminho: string) {
  const foto = await createImageBitmap(await (await fetch(caminho)).blob());
  const tela = new OffscreenCanvas(foto.width, foto.height);
  const pincel = tela.getContext("2d")!;
  pincel.fillStyle = "white";
  pincel.fillRect(0, 0, foto.width, foto.height);
  pincel.drawImage(foto, 0, 0);
  const bytes = new Uint8Array(await (await tela.convertToBlob({ type: "image/jpeg", quality: 0.9 })).arrayBuffer());
  return { bytes, largura: foto.width, altura: foto.height };
}

export function pdfDeFolhas(folhas: readonly (Omit<FolhaDeImagem, "caminho"> & { jpg: { bytes: Uint8Array; largura: number; altura: number }; /** O que se lê por trás da foto. */ texto?: string })[]): Uint8Array {
  const partes: (string | Uint8Array)[] = ["%PDF-1.7\n"];
  const lugares: number[] = [];
  let tamanho = 9;
  const por = (parte: string | Uint8Array) => {
    partes.push(parte);
    tamanho += parte.length;
  };
  const objeto = (n: number, corpo: string, fluxo?: Uint8Array | string) => {
    lugares[n] = tamanho;
    por(`${n} 0 obj\n${corpo}\n`);
    if (fluxo !== undefined) {
      por("stream\n");
      por(fluxo);
      por("\nendstream\n");
    }
    por("endobj\n");
  };
  objeto(1, "<</Type/Catalog/Pages 2 0 R>>");
  objeto(2, `<</Type/Pages/Count ${folhas.length}/Kids[${folhas.map((_, i) => `${3 + 3 * i} 0 R`).join(" ")}]>>`);
  folhas.forEach(({ largura, altura, imagem: q, jpg, texto }, i) => {
    const n = 3 + 3 * i;
    const desenho = `q ${q.largura} 0 0 ${q.altura} ${q.x} ${altura - q.y - q.altura} cm /F Do Q${texto ? ` BT 3 Tr /T 1 Tf 1.2 TL 9 ${(altura - 9).toFixed(2)} Td ${emLinhas(texto)} ET` : ""}`;
    objeto(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${largura} ${altura}]/Resources<</XObject<</F ${n + 2} 0 R>>${texto ? "/Font<</T<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>>>" : ""}>>/Contents ${n + 1} 0 R>>`);
    objeto(n + 1, `<</Length ${desenho.length}>>`, desenho);
    objeto(n + 2, `<</Type/XObject/Subtype/Image/Width ${jpg.largura}/Height ${jpg.altura}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.bytes.length}>>`, jpg.bytes);
  });
  const indice = tamanho;
  por(`xref\n0 ${lugares.length}\n0000000000 65535 f \n${lugares.slice(1).map((l) => `${String(l).padStart(10, "0")} 00000 n \n`).join("")}`);
  por(`trailer\n<</Size ${lugares.length}/Root 1 0 R>>\nstartxref\n${indice}\n%%EOF\n`);
  const pdf = new Uint8Array(tamanho);
  let onde = 0;
  for (const parte of partes) {
    const bytes = typeof parte === "string" ? new TextEncoder().encode(parte) : parte;
    pdf.set(bytes, onde);
    onde += bytes.length;
  }
  return pdf;
}

/** Em linhas que cabem na folha: o que passa da beirada não se lê. */
const emLinhas = (texto: string) => (texto.match(/.{1,240}/gsu) ?? []).map((l) => `(${emWinAnsi(l)}) Tj T*`).join(" ");
/** Escrito com números, para caber num texto simples. O que não tem na lista de letras do PDF vira espaço. */
const emWinAnsi = (texto: string) =>
  [...texto]
    .map((l) => ({ "“": 147, "”": 148, "‘": 145, "’": 146, "–": 150, "—": 151, "•": 149, "…": 133 })[l] ?? l.codePointAt(0)!)
    .map((c) => (c < 32 || c > 255 ? " " : `\\${c.toString(8).padStart(3, "0")}`))
    .join("");

export const montadorDeMentira: Montador = {
  async montar(folhas, aoAndar, parar) {
    const prontas = [];
    for (const folha of folhas) {
      parar.throwIfAborted();
      prontas.push({ ...folha, jpg: await comoJpg(folha.caminho) });
      aoAndar(prontas.length);
    }
    return pdfDeFolhas(prontas);
  },
};
