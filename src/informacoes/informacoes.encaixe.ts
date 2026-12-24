import type { Encaixe } from "../encaixes/index.ts";
import { abrirInformacoes } from "./abertas.ts";
import { mostrarNaPasta } from "./na-pasta.ts";

export default [
  { onde: "mais", id: "mostrar-na-pasta", ordem: 120, rotulo: "Mostrar na pasta", aoClicar: (l) => void mostrarNaPasta(l) },
  { onde: "mais", id: "informacoes", ordem: 410, rotulo: "Informações do PDF…", atalho: "Ctrl+D", aoClicar: abrirInformacoes },
] satisfies Encaixe[];
