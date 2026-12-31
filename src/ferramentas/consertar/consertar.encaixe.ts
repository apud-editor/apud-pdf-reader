import { motorDeTela } from "../../leitura/motor/index.ts";
import { consertador } from "../../ponte/consertar.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { consertar } from "./consertar.ts";

export default ferramenta(FICHAS.consertar, consertar(consertador, motorDeTela));
