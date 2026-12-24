import { motorDeTela } from "../../leitura/motor/index.ts";
import { abrirDiminuidor } from "../../ponte/diminuir.ts";
import { ponte } from "../../ponte/index.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { diminuir } from "./diminuir.tsx";
import { Medidas } from "./medida.ts";

export default ferramenta(FICHAS.diminuir, diminuir(new Medidas(abrirDiminuidor, motorDeTela, (caminho) => ponte.lerArquivo(caminho))));
