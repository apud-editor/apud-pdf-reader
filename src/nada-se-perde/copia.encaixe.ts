import type { Encaixe } from "../encaixes/index.ts";
import { pedirCopia } from "./pedido.ts";

export default { onde: "mais", id: "salvar-copia", ordem: 110, rotulo: "Salvar uma cópia…", atalho: "Ctrl+Shift+S", aoClicar: (l) => pedirCopia(l) } satisfies Encaixe;
