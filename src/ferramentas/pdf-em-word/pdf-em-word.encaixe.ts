import { pdfEmWord } from "../../conversor/index.ts";
import { motorDeTela } from "../../leitura/motor/index.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { moldeDoWord } from "./pdf-em-word.ts";

export default ferramenta(
  FICHAS["pdf-em-word"],
  // O leitor só se carrega quando aparece uma página para ler.
  moldeDoWord({ pdfEmWord, motor: motorDeTela, criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor() }),
);
