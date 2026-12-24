import { motorDeTela } from "../../leitura/motor/index.ts";
import { textoNoPdf } from "../../ponte/reconhecido.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { reconhecer } from "./reconhecer.tsx";

export default ferramenta(FICHAS.reconhecer, reconhecer({ textoNoPdf, motor: motorDeTela, criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor() }));
