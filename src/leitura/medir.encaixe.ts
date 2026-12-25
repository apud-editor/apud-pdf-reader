import { recebeTestes } from "../atualizacao/index.ts";
import type { Encaixe } from "../encaixes/index.ts";
import { pedirMedida } from "./medicao.ts";

/** É para quem testa o programa: as pessoas não o veem. */
export default { onde: "mais", id: "medir", ordem: 510, rotulo: "Medir este PDF", aparece: recebeTestes.ler, quandoMudar: recebeTestes.ouvir, aoClicar: pedirMedida } satisfies Encaixe;
