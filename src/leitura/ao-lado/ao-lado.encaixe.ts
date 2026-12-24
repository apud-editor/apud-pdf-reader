import type { Encaixe } from "../../encaixes/index.ts";
import { pedirOutro } from "./comparando.ts";

export default { onde: "mais", id: "ao-lado", ordem: 210, rotulo: "Abrir outro PDF ao lado…", aoClicar: pedirOutro } satisfies Encaixe;
