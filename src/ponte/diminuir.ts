// DIMINUIR O TAMANHO (src-tauri/src/diminuir.rs). Primeiro se medem as fotos, que é o que demora; depois cada tamanho sai
// depressa. Cada PDF tem um processo só para ele, que se fecha em `largar`.
import { Channel } from "@tauri-apps/api/core";
import type { Quadro } from "../contratos/pdf.ts";
import { noDiscoComoNaTela, type NaTela } from "./como-na-tela.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

/** O mesmo de src-tauri/caixas/oficina/src/diminuir.rs. */
export interface Diminuido {
  /** Em bytes. */
  antes: number;
  /** Quando não cabe, este é o menor a que se chega. */
  depois: number;
  cabe: boolean;
  /** Quantas fotos perderam alguma coisa. */
  fotos: number;
  /** Os pontos por polegada que as fotos ainda têm: quanto menos, mais se perdeu. `null` se nenhuma perdeu. */
  porPolegada: number | null;
  /** A página e o lugar da foto que mostra melhor a diferença. */
  onde: [pagina: number, quadro: Quadro] | null;
}

export interface Diminuidor {
  /** `aoAndar`: de 0 a 1. */
  medir(aoAndar: (foi: number) => void): Promise<void>;
  /** Só depois de `medir`. O PDF vem vazio quando não sairia menor que o original. */
  diminuir(limite: number): Promise<{ resumo: Diminuido; pdf: Uint8Array }>;
  /** Para o que estiver fazendo e devolve a memória. */
  largar(): void;
}

/** Tudo nele rejeita com ErroDaOficina. */
export type AbrirDiminuidor = (caminho: string, senha: string) => Diminuidor;

/** O tamanho do resumo (4 bytes), o resumo em JSON e, daí em diante, o PDF. */
export function abrirDiminuido(bytes: ArrayBuffer): { resumo: Diminuido; pdf: Uint8Array } {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const resumo = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as Diminuido;
  return { resumo, pdf: new Uint8Array(bytes, 4 + tamanho) };
}

function comAndamento(aoAndar: (foi: number) => void): Channel<number> {
  const canal = new Channel<number>();
  canal.onmessage = aoAndar;
  return canal;
}

const doPrograma: AbrirDiminuidor = (caminho, senha) => {
  const id = crypto.randomUUID();
  const parar = new AbortController();
  let naTela: NaTela | undefined;
  return {
    async medir(aoAndar) {
      naTela = await noDiscoComoNaTela(caminho, parar.signal);
      await chamar("medir_fotos", { id, caminho: naTela.caminho, senha, aoAndar: comAndamento(aoAndar) });
    },
    diminuir: async (limite) => abrirDiminuido(await chamar<ArrayBuffer>("diminuir_pdf", { id, limite, aoAndar: comAndamento(() => {}) })),
    largar() {
      parar.abort();
      void chamar("largar_diminuir", { id })
        .catch(console.error)
        .then(() => naTela?.largar());
    },
  };
};

/** No navegador não há oficina: o PDF "novo" é o mesmo, e só os números são de mentira. */
const deMentira: AbrirDiminuidor = (caminho) => {
  const demora = () => new Promise((r) => setTimeout(r, 120));
  return {
    async medir(aoAndar) {
      for (let i = 1; i <= 8; i++) await demora().then(() => aoAndar(i / 8));
    },
    async diminuir(limite) {
      await demora();
      const pdf = new Uint8Array(await ponte.lerArquivo(caminho));
      const antes = 18_400_000;
      const depois = Math.round(limite * 0.94);
      return { resumo: { antes, depois, cabe: true, fotos: 3, porPolegada: { 2_000_000: 90, 5_000_000: 150 }[limite] ?? 220, onde: null }, pdf };
    },
    largar() {},
  };
};

export const abrirDiminuidor: AbrirDiminuidor = ponte.noPrograma ? doPrograma : deMentira;
