// Um PDF estragado que se remontou: o que está na tela só existe na memória.
import { ErroDaPagina, type PdfAberto } from "../contratos/pdf.ts";

const perdidas = new WeakMap<PdfAberto, readonly number[]>();
const NENHUMA: readonly number[] = [];

/** As que se perderam estão em branco no PDF remontado: quem for desenhá-las fica sabendo que não abriram. */
export function marcarRemontado(pdf: PdfAberto, quais: readonly number[]) {
  perdidas.set(pdf, quais);
  if (!quais.length) return;
  const desenhar = pdf.desenhar.bind(pdf);
  pdf.desenhar = (numero, ...resto) => (quais.includes(numero) ? Promise.reject(new ErroDaPagina(numero)) : desenhar(numero, ...resto));
}

export const foiRemontado = (pdf: PdfAberto) => perdidas.has(pdf);
export const paginasPerdidas = (pdf: PdfAberto) => perdidas.get(pdf) ?? NENHUMA;
