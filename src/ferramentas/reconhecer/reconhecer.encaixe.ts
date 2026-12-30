import { motorDeTela } from "../../leitura/motor/index.ts";
import { temTudo } from "../../ponte/como-na-tela.ts";
import { textoNoPdf } from "../../ponte/reconhecido.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { reconhecer } from "./reconhecer.tsx";

export default ferramenta(FICHAS.reconhecer, reconhecer({ textoNoPdf, temTudo, motor: motorDeTela, criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor() }));
