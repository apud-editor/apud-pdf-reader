import { encaixesDe, type EncaixeDe } from "../encaixes/index.ts";
import { Ferramentas } from "./Ferramentas.tsx";

const tela: EncaixeDe<"tela"> = {
  onde: "tela",
  id: "ferramentas",
  ordem: 20,
  icone: "ferramentas",
  // Sem nome não há linha na barra lateral: ela só entra quando existe a primeira ferramenta.
  get nome() {
    return encaixesDe("ferramenta").length ? "Ferramentas" : undefined;
  },
  Componente: Ferramentas,
};
export default tela;
