import type { Encaixe } from "../encaixes/index.ts";
import { CamposNaFolha } from "./CamposNaFolha.tsx";

/** Em cima das marcas das anotações (70); embaixo do que se arrasta e do que se escreve na folha (90). */
export default { onde: "folha", id: "formulario", ordem: 80, Componente: CamposNaFolha } satisfies Encaixe;
