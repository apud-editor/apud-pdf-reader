import { motorDeTela } from "../../leitura/motor/index.ts";
import { converterEmPdfA } from "../../ponte/pdf-a.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { pdfA } from "./pdf-a.ts";

export default ferramenta(FICHAS["pdf-a"], pdfA(converterEmPdfA, motorDeTela));
