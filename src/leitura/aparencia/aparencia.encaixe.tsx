// O JEITO DE VER, na barra: "Aa", a tela cheia e, no "Só o texto", a volta à página.
import type { Encaixe } from "../../encaixes/index.ts";
import { NoAa, TelaCheia, VoltarAPagina } from "./Aparencia.tsx";

export default [
  { onde: "barra", id: "voltar-a-pagina", ordem: 10, zona: "ver", Componente: VoltarAPagina },
  { onde: "barra", id: "aparencia", ordem: 30, zona: "ver", Componente: NoAa },
  { onde: "barra", id: "tela-cheia", ordem: 40, zona: "ver", Componente: TelaCheia },
] satisfies Encaixe[];
