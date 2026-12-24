// O PDF que mudou de pasta (src-tauri/src/mudou_de_pasta.rs). A procura olha as pastas do Início e a vizinhança de onde
// ele estava, e não baixa o que está só na nuvem.
import { invoke } from "@tauri-apps/api/core";
import { ponte } from "./index.ts";
import type { FichaDoPdf } from "./pastas.ts";

export interface Achados {
  /** O primeiro é, sem dúvida, o mesmo. Sem certeza, são só parecidos, ou mais de um igual. */
  certeza: boolean;
  /** O que mudou por último vem antes. */
  pdfs: FichaDoPdf[];
}

/** `marca`: a de quando o PDF se abriu, ou se gravou, pela última vez. */
export const procurarPdf = (caminho: string, marca?: string): Promise<Achados> =>
  ponte.noPrograma ? invoke("procurar_pdf", { caminho, marca }) : Promise.resolve({ certeza: false, pdfs: [] });
