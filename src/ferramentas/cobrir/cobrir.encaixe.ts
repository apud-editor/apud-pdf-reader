import { motorDeTela } from "../../leitura/motor/index.ts";
import { abrirCobridor } from "../../ponte/cobrir.ts";
import { marcaDaCopia, temTudo } from "../../ponte/como-na-tela.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { cobrir } from "./cobrir.tsx";
import { Leituras } from "./leituras.ts";

export default ferramenta(FICHAS.cobrir, cobrir(new Leituras(abrirCobridor, { temTudo, marcaDaCopia }), motorDeTela));
