import type { Encaixe } from "../../encaixes/index.ts";
import { AO_LADO } from "./ao-lado.ts";
import { AoLado } from "./AoLado.tsx";
import { CamadaDeLinks } from "./CamadaDeLinks.tsx";
import { BotaoDoPainel, PAINEL, PaginasESumario } from "./PaginasESumario.tsx";

export default [
  { onde: "barra", id: "paginas-e-sumario", ordem: 10, zona: "fazer", Componente: BotaoDoPainel },
  { onde: "painel", id: PAINEL, ordem: 10, lado: "esquerda", Componente: PaginasESumario },
  { onde: "painel", id: AO_LADO, ordem: 10, lado: "direita", Componente: AoLado },
  { onde: "folha", id: "links", ordem: 60, Componente: CamadaDeLinks },
] satisfies Encaixe[];
