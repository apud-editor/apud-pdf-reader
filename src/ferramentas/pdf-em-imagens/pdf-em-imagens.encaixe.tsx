import { motorDeTela } from "../../leitura/motor/index.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { molde } from "./molde.tsx";

export default ferramenta(FICHAS["pdf-em-imagens"], molde(motorDeTela));
