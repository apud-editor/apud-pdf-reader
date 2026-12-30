// QUE ARQUIVO É ESTE, pelo conteúdo e não pelo nome: o Word de hoje (.docx, um zip), o antigo (.doc, uma pasta de fluxos), um
// dos dois com senha, ou outra coisa com o nome trocado.

export type QueWord = "docx" | "doc" | "com-senha" | "nenhum";

export function queWordE(bytes: Uint8Array): QueWord {
  // "PK": o que há dentro do zip só se sabe ao abrir (pacote.ts).
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return "docx";
  try {
    const fluxos = lerFluxos(bytes);
    if (!fluxos) return "nenhum";
    // Um .docx com senha é uma pasta dessas, com o zip cifrado dentro.
    if (fluxos.has("EncryptedPackage")) return "com-senha";
    const documento = fluxos.get("WordDocument")?.(12);
    if (!documento || documento[0] !== 0xec || documento[1] !== 0xa5) return "nenhum";
    return documento[11]! & 1 ? "com-senha" : "doc";
  } catch {
    // Cortado no meio do índice.
    return "nenhum";
  }
}

const SEM_FIM = 0xfffffffa;

/** Os fluxos de um arquivo antigo do Office (CFB), pelo nome. Cada um devolve o seu começo, até `quantos` bytes. */
function lerFluxos(bytes: Uint8Array): Map<string, (quantos: number) => Uint8Array> | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 512 || v.getUint32(0) !== 0xd0cf11e0 || v.getUint32(4) !== 0xa1b11ae1) return null;
  const setor = 1 << v.getUint16(30, true);
  const lugar = (n: number) => (n + 1) * setor;
  const fat: number[] = [];
  const porNaFat = (n: number) => {
    for (let i = 0; i < setor; i += 4) fat.push(v.getUint32(lugar(n) + i, true));
  };
  const daFat = v.getUint32(44, true);
  for (let i = 0; i < Math.min(109, daFat); i++) porNaFat(v.getUint32(76 + 4 * i, true));
  let outro = v.getUint32(68, true);
  for (let i = 0; outro < SEM_FIM && i < 1000; i++) {
    for (let k = 0; k < setor / 4 - 1 && fat.length < (daFat * setor) / 4; k++) porNaFat(v.getUint32(lugar(outro) + 4 * k, true));
    outro = v.getUint32(lugar(outro) + setor - 4, true);
  }
  const corrente = (primeiro: number, quantos: number) => {
    const setores: number[] = [];
    for (let n = primeiro; n < SEM_FIM && setores.length * setor < quantos && setores.length <= fat.length; n = fat[n]!) setores.push(n);
    return setores;
  };
  const fluxos = new Map<string, (quantos: number) => Uint8Array>();
  for (const s of corrente(v.getUint32(48, true), 16 << 20)) {
    for (let e = lugar(s); e < lugar(s) + setor; e += 128) {
      const tamanho = v.getUint16(e + 64, true);
      if (v.getUint8(e + 66) !== 2 || tamanho < 2 || tamanho > 64) continue;
      const nome = Array.from({ length: tamanho / 2 - 1 }, (_, i) => String.fromCharCode(v.getUint16(e + 2 * i, true))).join("");
      const primeiro = v.getUint32(e + 116, true);
      // Os pequenos moram noutra tabela; o do texto de um .doc nunca é pequeno.
      const noComum = v.getUint32(e + 120, true) >= v.getUint32(56, true);
      fluxos.set(nome, (quantos) => {
        if (!noComum) return new Uint8Array();
        const [um] = corrente(primeiro, 1);
        return um === undefined ? new Uint8Array() : bytes.subarray(lugar(um), lugar(um) + Math.min(quantos, setor));
      });
    }
  }
  return fluxos;
}
