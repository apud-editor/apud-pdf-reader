// PDF em Word. Quem usa chama `pdfEmWord`; o resto da pasta só é carregado nessa hora.
import type { PdfEmWord } from "../contratos/conversor.ts";

export const pdfEmWord: PdfEmWord = async (pedido) => {
  const [{ criarPdfEmWord }, { motorDoPrograma }] = await Promise.all([import("./converter.ts"), import("./motor.ts")]);
  return criarPdfEmWord(motorDoPrograma)(pedido);
};
