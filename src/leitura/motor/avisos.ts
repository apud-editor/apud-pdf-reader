// O PDF.js não dá erro quando o desenho de uma página não se lê: ele resmunga no console e entrega a página vazia.
// O trabalhador manda esses resmungos para cá, e uma página que saiu vazia com um deles não abriu.

/** O nome de quem recebe. O PDF.js usa a mesma porta e ignora o que não é para ele. */
export const PARA_OS_AVISOS = "avisos-da-leitura";

export interface Aviso {
  targetName: typeof PARA_OS_AVISOS;
  texto: string;
}

export const eAviso = (m: unknown): m is Aviso => (m as Aviso | null)?.targetName === PARA_OS_AVISOS;

/** O resmungo fala de algo que não se leu (e não de um recurso que o PDF.js só não conhece, nem de uma folha em branco). */
export const falaDeEstrago = (texto: string) =>
  !/\bEmpty "\w+" stream/.test(texto) && /\b(flate|lzw|stream|compress\w*|block (header|length)|bad encoding|corrupt\w*|decod\w*|getOperatorList|unexpected|invalid|FormatError|XRefEntryException|missing data)\b/i.test(texto);
