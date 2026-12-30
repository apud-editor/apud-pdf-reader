import { motorDeTela } from "../../leitura/motor/index.ts";
import { conversorDoWord } from "../../ponte/word-em-pdf.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { molde } from "./molde.ts";

export default ferramenta(
  FICHAS["word-em-pdf"],
  // O caminho do leitor só se carrega quando alguém converte.
  molde({
    motor: motorDeTela,
    conversor: conversorDoWord,
    emFolhas: async (bytes, como) => (await import("../../conversor/word/index.ts")).wordEmFolhas(bytes, como),
    palavrasQueFaltam: async (bytes, paginas, cadaVez) => (await import("../../conversor/word/index.ts")).palavrasSumidas(bytes, paginas, cadaVez),
  }),
);
