// A RESOLUÇÃO ESCRITA NA IMAGEM. O navegador faz o JPG e o PNG sem dizer quantos pontos por polegada têm. Com ela
// escrita, a imagem impressa ou posta de volta num PDF sai do tamanho da página de onde veio.

export async function comResolucao(imagem: Blob, dpi: number): Promise<Blob> {
  const comeco = new Uint8Array(await imagem.slice(0, 64).arrayBuffer());
  if (comeco[0] === 0xff && comeco[1] === 0xd8) return noJpeg(imagem, comeco, Math.max(1, Math.min(0xffff, Math.round(dpi))));
  if (comeco[0] === 0x89 && comeco[1] === 0x50) return noPng(imagem, Math.max(1, Math.round(dpi / 0.0254)));
  return imagem;
}

/** No bloco JFIF, que vem logo depois do começo; se não vier, ele é posto. */
function noJpeg(imagem: Blob, comeco: Uint8Array, dpi: number): Blob {
  const temJfif = comeco[2] === 0xff && comeco[3] === 0xe0 && String.fromCharCode(...comeco.subarray(6, 10)) === "JFIF";
  const [alto, baixo] = [dpi >> 8, dpi & 255];
  if (temJfif) {
    const inicio = comeco.slice(0, 18);
    inicio.set([1, alto, baixo, alto, baixo], 13);
    return new Blob([inicio, imagem.slice(18)], { type: imagem.type });
  }
  const bloco = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, alto, baixo, alto, baixo, 0, 0]);
  return new Blob([bloco, imagem.slice(2)], { type: imagem.type });
}

/** O bloco pHYs, logo depois do IHDR (que acaba no byte 33). Em pontos por metro. */
function noPng(imagem: Blob, porMetro: number): Blob {
  const bloco = new Uint8Array(21);
  const v = new DataView(bloco.buffer);
  v.setUint32(0, 9);
  bloco.set([0x70, 0x48, 0x59, 0x73], 4);
  v.setUint32(8, porMetro);
  v.setUint32(12, porMetro);
  bloco[16] = 1;
  v.setUint32(17, crc32(bloco.subarray(4, 17)));
  return new Blob([imagem.slice(0, 33), bloco, imagem.slice(33)], { type: imagem.type });
}

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
