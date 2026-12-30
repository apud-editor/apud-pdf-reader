// PDF em Word e PDF em Excel. Quem usa chama `pdfEmWord` ou `pdfEmExcel`; o resto da pasta só é carregado nessa hora.
import type { ExcelPronto, PdfEmExcel, PdfEmWord, WordPronto } from "../contratos/conversor.ts";

const pecas = () => Promise.all([import("./converter.ts"), import("./motor.ts"), import("./fora-da-tela.ts")]);

export const pdfEmWord: PdfEmWord = async (pedido) => {
  const [[{ criarPdfEmWord }, { motorDoPrograma }, { acabadorForaDaTela }], { default: Trabalhador }] = await Promise.all([pecas(), import("./acabar.worker.ts?worker")]);
  return criarPdfEmWord(motorDoPrograma, () => acabadorForaDaTela<WordPronto>(new Trabalhador()))(pedido);
};

export const pdfEmExcel: PdfEmExcel = async (pedido) => {
  const [[{ criarPdfEmExcel }, { motorDoPrograma }, { acabadorForaDaTela }], { default: Trabalhador }] = await Promise.all([pecas(), import("./planilha/acabar.worker.ts?worker")]);
  return criarPdfEmExcel(motorDoPrograma, () => acabadorForaDaTela<ExcelPronto>(new Trabalhador()))(pedido);
};
