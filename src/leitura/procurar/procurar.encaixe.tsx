import type { Encaixe } from "../../encaixes/index.ts";
import { Achados } from "./Achados.tsx";
import { ProcurarNaBarra } from "./ProcurarNaBarra.tsx";

export default [
  { onde: "barra", id: "procurar", ordem: 20, zona: "ver", Componente: ProcurarNaBarra },
  // Por baixo do texto (50): não atrapalha a seleção.
  { onde: "folha", id: "achados", ordem: 30, Componente: Achados },
] satisfies Encaixe[];
