import { motorDeTela } from "../../leitura/motor/index.ts";
import { lerComoNaTela, temTudo } from "../../ponte/como-na-tela.ts";
import { abrirDiminuidor } from "../../ponte/diminuir.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { diminuir } from "./diminuir.tsx";
import { Medidas } from "./medida.ts";

export default ferramenta(FICHAS.diminuir, diminuir(new Medidas(abrirDiminuidor, motorDeTela, (caminho) => lerComoNaTela(caminho), temTudo)));
