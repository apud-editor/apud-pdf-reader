import type { Encaixe, Leitura } from "../../encaixes/index.ts";
import { BotaoDaFerramenta } from "./BotaoDaFerramenta.tsx";
import { EscritaNaFolha } from "./EscritaNaFolha.tsx";

const Escrever = ({ leitura }: { leitura: Leitura }) => <BotaoDaFerramenta leitura={leitura} ferramenta="escrever" nome="Escrever" icone="escrever" />;

export default [
  { onde: "barra", id: "escrever", ordem: 30, zona: "fazer", Componente: Escrever },
  // Por cima dos campos do formulário: dá para escrever em cima deles.
  { onde: "folha", id: "escrita", ordem: 90, Componente: EscritaNaFolha },
] satisfies Encaixe[];
