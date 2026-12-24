import type { EncaixeDe } from "../encaixes/index.ts";
import { Configuracoes } from "./Configuracoes.tsx";

const tela: EncaixeDe<"tela"> = { onde: "tela", id: "configuracoes", ordem: 90, nome: "Configurações", icone: "configuracoes", noPe: true, Componente: Configuracoes };
export default tela;
