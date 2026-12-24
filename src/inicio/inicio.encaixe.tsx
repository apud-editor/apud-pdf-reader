import type { Encaixe } from "../encaixes/index.ts";
import { Favoritos, Inicio } from "./Inicio.tsx";
import { Pastas } from "./Pastas.tsx";

export default [
  { onde: "tela", id: "inicio", ordem: 0, nome: "Início", icone: "inicio", Componente: Inicio },
  { onde: "tela", id: "favoritos", ordem: 10, nome: "Favoritos", icone: "favorito", Componente: Favoritos },
  { onde: "lateral", id: "pastas", ordem: 10, Componente: Pastas },
] satisfies Encaixe[];
