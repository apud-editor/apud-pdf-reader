// IMAGENS EM PDF: o que a ferramenta pede ao programa (src-tauri/src/imagens_em_pdf.rs). No navegador, entra a de mentira.
import { Channel } from "@tauri-apps/api/core";
import type { FolhaPronta } from "../ferramentas/imagens-em-pdf/conta.ts";
import { montadorDeMentira } from "./imagens-em-pdf-de-mentira.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

/** Uma imagem do disco e a folha em que ela vai. */
export type FolhaDeImagem = FolhaPronta & { caminho: string };

export interface Montador {
  /**
   * O PDF, com uma folha por imagem, já conferido pelo PDFium. `aoAndar` recebe quantas folhas já foram. Rejeita com
   * ErroDaOficina; a imagem que falhou é a seguinte à última contada.
   */
  montar(folhas: readonly FolhaDeImagem[], aoAndar: (prontas: number) => void, parar: AbortSignal): Promise<Uint8Array>;
}

const doPrograma: Montador = {
  async montar(folhas, aoAndar, parar) {
    parar.throwIfAborted();
    const id = crypto.randomUUID();
    const aoPedirParaParar = () => void chamar("cancelar_imagens_em_pdf", { id }).catch(console.error);
    parar.addEventListener("abort", aoPedirParaParar);
    try {
      return new Uint8Array(await chamar<ArrayBuffer>("imagens_em_pdf", { id, folhas, aoAndar: new Channel<number>(aoAndar) }));
    } finally {
      parar.removeEventListener("abort", aoPedirParaParar);
    }
  },
};

export const montador: Montador = ponte.noPrograma ? doPrograma : montadorDeMentira;
