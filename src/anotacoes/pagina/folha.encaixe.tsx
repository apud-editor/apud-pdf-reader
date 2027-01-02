import type { Encaixe } from "../../encaixes/index.ts";
import { Alcas } from "./Alcas.tsx";
import { Marcas } from "./Marcas.tsx";
import { Pintura } from "./Pintura.tsx";

/** A tinta fica embaixo do texto (50); o que se clica, em cima dele e dos links (60). */
export default [
  { onde: "folha", id: "grifos", ordem: 20, Componente: Pintura },
  { onde: "folha", id: "marcas", ordem: 70, Componente: Marcas },
  { onde: "folha", id: "alcas", ordem: 90, Componente: Alcas },
] satisfies Encaixe[];
