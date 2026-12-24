// O CABEÇALHO DE UMA IMAGEM: o que ela é de verdade, pelo começo do conteúdo (o final do nome pode mentir), e quantos
// pontos por polegada ela diz ter. Não desenha nada.

export type TipoDeFoto = "jpg" | "png" | "webp" | "bmp" | "heic";

export interface Cabecalho {
  tipo: TipoDeFoto | null;
  /** Pontos por polegada, quando o arquivo diz e é o mesmo nos dois sentidos. */
  dpi: number | null;
}

/** Como a imagem é, já em pé (a foto "deitada" do celular vem virada). */
export interface Foto {
  largura: number;
  altura: number;
  dpi: number | null;
}

export class ErroDeFoto extends Error {
  constructor(readonly problema: "heic") {
    super(problema);
    this.name = "ErroDeFoto";
  }
}

const HEIC = ["heic", "heix", "heim", "heis", "hevc", "hevx"];

export function lerCabecalho(bytes: Uint8Array): Cabecalho {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const letras = (de: number, quantas: number) => String.fromCharCode(...bytes.subarray(de, de + quantas));
  const nada: Cabecalho = { tipo: null, dpi: null };
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { tipo: "jpg", dpi: doJpeg(bytes, v, letras) };
    if (letras(1, 3) === "PNG" && bytes[0] === 0x89) return { tipo: "png", dpi: doPng(v, letras) };
    if (letras(0, 2) === "BM") return { tipo: "bmp", dpi: porMetro(v.getInt32(38, true), v.getInt32(42, true)) };
    if (letras(0, 4) === "RIFF" && letras(8, 4) === "WEBP") return { tipo: "webp", dpi: doWebp(bytes, v, letras) };
    if (letras(4, 4) === "ftyp") {
      const fim = Math.min(v.getUint32(0), bytes.length);
      const marcas = [letras(8, 4)];
      for (let i = 16; i + 4 <= fim; i += 4) marcas.push(letras(i, 4));
      if (marcas.some((m) => HEIC.includes(m))) return { tipo: "heic", dpi: null };
    }
    return nada;
  } catch {
    // Cortada no meio do cabeçalho: sem a resolução, e quem desenha é que diz se está estragada.
    return nada;
  }
}

type Letras = (de: number, quantas: number) => string;

const iguais = (x: number, y: number) => (x > 0 && y > 0 && Math.abs(x - y) <= x / 100 ? x : null);
const porMetro = (x: number, y: number) => iguais(x * 0.0254, y * 0.0254);

/** A resolução do EXIF vale mais que a do JFIF: é a que a câmera e os programas de foto mantêm. */
function doJpeg(bytes: Uint8Array, v: DataView, letras: Letras): number | null {
  let jfif: number | null = null;
  for (let i = 2; i + 4 <= bytes.length && bytes[i] === 0xff; ) {
    const marca = bytes[i + 1]!;
    if (marca === 0xff) {
      i++;
      continue;
    }
    if (marca === 0xda || marca === 0xd9) break;
    const tamanho = v.getUint16(i + 2);
    if (marca === 0xe0 && letras(i + 4, 5) === "JFIF\0") {
      const unidade = bytes[i + 11]!;
      const vezes = unidade === 1 ? 1 : unidade === 2 ? 2.54 : 0;
      jfif = iguais(v.getUint16(i + 12) * vezes, v.getUint16(i + 14) * vezes);
    }
    if (marca === 0xe1 && letras(i + 4, 6) === "Exif\0\0") {
      const exif = doTiff(bytes.subarray(i + 10, i + 2 + tamanho));
      if (exif !== null) return exif;
    }
    i += 2 + tamanho;
  }
  return jfif;
}

/** O miolo do EXIF é um TIFF: XResolution (0x11A), YResolution (0x11B) e a unidade (0x128). */
function doTiff(bytes: Uint8Array): number | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const curto = bytes[0] === 0x49;
  try {
    const inicio = v.getUint32(4, curto);
    let x = 0;
    let y = 0;
    let unidade = 2;
    for (let i = 0; i < v.getUint16(inicio, curto); i++) {
      const campo = inicio + 2 + 12 * i;
      const nome = v.getUint16(campo, curto);
      if (nome === 0x128) unidade = v.getUint16(campo + 8, curto);
      if (nome !== 0x11a && nome !== 0x11b) continue;
      const onde = v.getUint32(campo + 8, curto);
      const valor = v.getUint32(onde, curto) / v.getUint32(onde + 4, curto);
      if (nome === 0x11a) x = valor;
      else y = valor;
    }
    const vezes = unidade === 2 ? 1 : unidade === 3 ? 2.54 : 0;
    return Number.isFinite(x) && Number.isFinite(y) ? iguais(x * vezes, y * vezes) : null;
  } catch {
    return null;
  }
}

function doPng(v: DataView, letras: Letras): number | null {
  for (let i = 8; i + 12 <= v.byteLength; i += 12 + v.getUint32(i)) {
    const nome = letras(i + 4, 4);
    if (nome === "IDAT") break;
    if (nome === "pHYs") return v.getUint8(i + 16) === 1 ? porMetro(v.getUint32(i + 8), v.getUint32(i + 12)) : null;
  }
  return null;
}

function doWebp(bytes: Uint8Array, v: DataView, letras: Letras): number | null {
  for (let i = 12; i + 8 <= bytes.length; ) {
    const tamanho = v.getUint32(i + 4, true);
    if (letras(i, 4) === "EXIF") {
      const miolo = bytes.subarray(i + 8, i + 8 + tamanho);
      return doTiff(letras(i + 8, 6) === "Exif\0\0" ? miolo.subarray(6) : miolo);
    }
    i += 8 + tamanho + (tamanho & 1);
  }
  return null;
}
