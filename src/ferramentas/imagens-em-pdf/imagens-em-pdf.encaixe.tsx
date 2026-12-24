import { motorDeTela } from "../../leitura/motor/index.ts";
import { montador } from "../../ponte/imagens-em-pdf.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { molde } from "./molde.tsx";

export default ferramenta(FICHAS["imagens-em-pdf"], molde(motorDeTela, montador));
