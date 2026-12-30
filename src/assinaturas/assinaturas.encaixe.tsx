// AS ASSINATURAS DIGITAIS do PDF, na barra: "Assinado", "2 assinaturas" ou, em lavanda, "Assinado: vale conferir".
import type { Encaixe } from "../encaixes/index.ts";
import { NaBarra } from "./NaBarra.tsx";

export default { onde: "barra", id: "assinaturas", ordem: 15, zona: "ver", Componente: NaBarra } satisfies Encaixe;
