// PÔR O TEXTO RECONHECIDO NUM PDF ESCANEADO (src-tauri/src/reconhecido.rs). Devolve o PDF novo; quem salva é o molde das
// ferramentas.
import type { LinhaLida } from "../contratos/reconhecer.ts";
import { fecharEnvelope } from "./copia.ts";
import { ponte } from "./index.ts";
import { gravarOQueFalta } from "./loja-no-pdf.ts";
import { chamar, ErroDaOficina, oficina } from "./oficina.ts";

/** O que se leu de uma página. O mesmo de src-tauri/caixas/oficina/src/reconhecido.rs. */
export interface PaginaComTexto {
  /** A partir de 1. */
  pagina: number;
  linhas: readonly LinhaLida[];
}

/** Tudo aqui rejeita com ErroDaOficina. */
export interface TextoNoPdf {
  /**
   * Antes de ler as páginas, que demora: rejeita se o PDF tem assinatura digital, que se perderia. Devolve se o que a
   * pessoa anotou nele está todo gravado.
   */
  preparar(caminho: string, senha: string): Promise<boolean>;
  /** `pdf`: os bytes em que se leu. */
  por(pdf: Uint8Array, senha: string, paginas: readonly PaginaComTexto[], parar: AbortSignal): Promise<Uint8Array>;
}

const doPrograma: TextoNoPdf = {
  async preparar(caminho, senha) {
    // O PDF pode estar aberto numa aba, com um grifo feito agora mesmo.
    const gravou = await gravarOQueFalta(caminho).catch(() => false);
    // O estragado se remonta, e aí não há assinatura que valha.
    const lido = await oficina.ler(caminho, senha).catch(() => null);
    if (lido?.assinado) throw new ErroDaOficina("assinado");
    return gravou;
  },
  async por(pdf, senha, paginas, parar) {
    parar.throwIfAborted();
    const id = crypto.randomUUID();
    const cancelar = () => void chamar("cancelar_texto", { id }).catch(console.error);
    parar.addEventListener("abort", cancelar, { once: true });
    try {
      return new Uint8Array(await chamar<ArrayBuffer>("por_texto", fecharEnvelope({ id, senha, paginas }, pdf)));
    } finally {
      parar.removeEventListener("abort", cancelar);
    }
  },
};

/** No navegador não há oficina: sai o mesmo PDF. */
const deMentira: TextoNoPdf = {
  preparar: async () => true,
  por: async (pdf) => pdf.slice(),
};

export const textoNoPdf: TextoNoPdf = ponte.noPrograma ? doPrograma : deMentira;
