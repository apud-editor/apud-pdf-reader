import { pdfEmExcel } from "../../conversor/index.ts";
import { motorDeTela } from "../../leitura/motor/index.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { moldeDoExcel } from "./pdf-em-excel.ts";

export default ferramenta(
  FICHAS["pdf-em-excel"],
  // O leitor só se carrega quando aparece uma página para ler.
  moldeDoExcel({ pdfEmExcel, motor: motorDeTela, criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor() }),
);
