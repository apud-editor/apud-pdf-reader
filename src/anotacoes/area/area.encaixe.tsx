import type { Encaixe, Leitura } from "../../encaixes/index.ts";
import { BotaoDaFerramenta } from "../pagina/BotaoDaFerramenta.tsx";
import { AreaNaFolha } from "./AreaNaFolha.tsx";

const SelecionarArea = ({ leitura }: { leitura: Leitura }) => <BotaoDaFerramenta leitura={leitura} ferramenta="area" nome="Selecionar área" icone="selecionar-area" />;

export default [
  { onde: "barra", id: "selecionar-area", ordem: 40, zona: "fazer", Componente: SelecionarArea },
  { onde: "folha", id: "area-nova", ordem: 90, Componente: AreaNaFolha },
] satisfies Encaixe[];
