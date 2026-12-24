import type { EncaixeDe } from "../../encaixes/index.ts";
import { FICHAS } from "../fichas.ts";
import { organizar } from "./abertas.ts";
import { Comeco } from "./Comeco.tsx";

export default { onde: "ferramenta", ...FICHAS.organizar, naLeitura: (l) => organizar(l.caminho), Componente: Comeco } satisfies EncaixeDe<"ferramenta">;
