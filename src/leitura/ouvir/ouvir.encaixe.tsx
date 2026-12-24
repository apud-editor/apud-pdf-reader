// "Ouvir esta página", no "Mais". Enquanto lê, o mesmo lugar diz "Parar de ouvir".
import type { Encaixe } from "../../encaixes/index.ts";
import { lendo, ouvirDaqui, pararDeOuvir } from "./ouvindo.ts";

export default [
  { onde: "mais", id: "ouvir", ordem: 220, rotulo: "Ouvir esta página", aparece: (l) => lendo.ler() !== l.pdf, aoClicar: (l) => void ouvirDaqui(l), quandoMudar: lendo.ouvir },
  { onde: "mais", id: "parar-de-ouvir", ordem: 220, rotulo: "Parar de ouvir", aparece: (l) => lendo.ler() === l.pdf, aoClicar: pararDeOuvir },
] satisfies Encaixe[];
