import type { Encaixe } from "../../encaixes/index.ts";
import { CamadaDeTexto } from "./CamadaDeTexto.tsx";

/** O texto fica no meio da pilha: o que pinta (grifos) vem antes do 50; o que se clica (links, campos), depois. */
export default { onde: "folha", id: "texto", ordem: 50, Componente: CamadaDeTexto } satisfies Encaixe;
