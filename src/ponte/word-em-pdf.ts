// WORD EM PDF: o que a ferramenta pede ao programa (src-tauri/src/word_em_pdf.rs). No navegador, entra a de mentira.
import type { Folhas } from "../conversor/word/index.ts";
import { abrirEnvelope, fecharEnvelope } from "./copia.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";
import { deMentira } from "./word-em-pdf-de-mentira.ts";

/** Uma ida à ferramenta. Tudo aqui rejeita com ErroDaOficina. */
export interface TrabalhoDoWord {
  /**
   * O Word da pessoa faz o PDF, escondido, de uma cópia do arquivo. `cortou`: o arquivo pedia algo da internet ou da rede,
   * que não se buscou.
   */
  peloWord(caminho: string): Promise<{ pdf: Uint8Array<ArrayBuffer>; cortou: boolean }>;
  /** Imprime em PDF as páginas que o leitor montou. */
  imprimir(folhas: Folhas): Promise<Uint8Array>;
  /** Fecha o Word e o navegador que se abriram. */
  fechar(): void;
}

export interface ConversorDoWord {
  temWord(): Promise<boolean>;
  /** `parar` interrompe o que estiver andando. Chame `fechar` no fim. */
  abrir(parar: AbortSignal): Promise<TrabalhoDoWord>;
}

const doPrograma: ConversorDoWord = {
  temWord: () => chamar<boolean>("tem_word", {}),
  async abrir(parar) {
    parar.throwIfAborted();
    const id = crypto.randomUUID();
    const largar = () => void chamar("largar_word_em_pdf", { id }).catch(console.error);
    await chamar("abrir_word_em_pdf", { id });
    parar.addEventListener("abort", largar, { once: true });
    if (parar.aborted) largar();
    return {
      async peloWord(caminho) {
        const { carta, pdf } = abrirEnvelope<{ cortou: boolean }>(await chamar<ArrayBuffer>("pdf_pelo_word", { id, caminho }));
        return { pdf, cortou: carta.cortou };
      },
      async imprimir({ html, recursos, tamanhos }) {
        const pagina = new TextEncoder().encode(html);
        const partes = [{ nome: "", tipo: "text/html; charset=utf-8", bytes: pagina }, ...recursos];
        const carta = { id, paginas: tamanhos.length, partes: partes.map(({ nome, tipo, bytes }) => ({ nome, tipo, tamanho: bytes.length })) };
        const juntos = new Uint8Array(await new Blob(partes.map((p) => p.bytes)).arrayBuffer());
        return new Uint8Array(await chamar<ArrayBuffer>("imprimir_folhas", fecharEnvelope(carta, juntos)));
      },
      fechar() {
        parar.removeEventListener("abort", largar);
        largar();
      },
    };
  },
};

export const conversorDoWord: ConversorDoWord = ponte.noPrograma ? doPrograma : deMentira;
