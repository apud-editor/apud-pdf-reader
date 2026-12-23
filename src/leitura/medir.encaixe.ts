import type { Encaixe } from "../encaixes/index.ts";
import { pedirMedida } from "./medicao.ts";

export default { onde: "mais", id: "medir", ordem: 510, rotulo: "Medir este PDF", aoClicar: pedirMedida } satisfies Encaixe;
