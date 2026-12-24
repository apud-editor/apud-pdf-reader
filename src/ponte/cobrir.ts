// COBRIR DADOS (src-tauri/src/cobrir.rs). A oficina abre o PDF, diz onde está cada letra e faz a cópia sem o que se cobriu,
// já conferida. Cada PDF tem um processo só para ele, que se fecha em `largar`.
import { Channel } from "@tauri-apps/api/core";
import type { Quadro } from "../contratos/pdf.ts";
import { fecharEnvelope } from "./copia.ts";
import { ponte } from "./index.ts";
import { chamar, ErroDaOficina } from "./oficina.ts";

/** As letras de uma página, na ordem de leitura, também as que não se veem: os espaços e os fins de linha. */
export interface Letras {
  /** O código Unicode de cada uma. */
  sinais: Uint32Array;
  /** O lugar de cada uma, em pontos do PDF: quatro números, `x1, y1, x2, y2`. */
  quadros: Float32Array;
}

/** O mesmo de src-tauri/caixas/oficina/src/cobrir/trabalho.rs. */
export interface Trecho {
  /** A partir de zero. */
  pagina: number;
  /** Da primeira letra à última, que não entra; ou um pedaço da página. */
  onde: { letras: [de: number, ate: number] } | { area: Quadro };
}

export interface Coberto {
  /** As páginas que viraram imagem, a partir de 1. */
  imagens: number[];
  /** O que se cobriu num lugar e continua à vista em outro. */
  continuam: { texto: string; paginas: number[] }[];
  /** O que o original tem e a cópia não leva. */
  ficou: { comentarios: number; anexos: number; campos: number; assinatura: boolean };
}

/** Tudo nele rejeita com ErroDaOficina. */
export interface Cobridor {
  /** Lê as letras de todas as páginas. `aoLer` recebe as de algumas de cada vez, em ordem. */
  ler(aoLer: (letras: Letras[]) => void): Promise<void>;
  /** `aoAndar`: de 0 a 1. */
  cobrir(trechos: readonly Trecho[], aoAndar: (foi: number) => void): Promise<{ resumo: Coberto; pdf: Uint8Array }>;
  /** Para o que estiver fazendo e devolve a memória. */
  largar(): void;
}

export type AbrirCobridor = (pdf: ArrayBuffer, senha: string) => Cobridor;

const POR_LETRA = 20;

/** De cada página, quantas letras tem (4 bytes) e, de cada uma, o código (4 bytes) e o quadro (quatro números de 4). */
export function abrirLetras(bytes: DataView): Letras[] {
  const paginas: Letras[] = [];
  for (let i = 0; i < bytes.byteLength; ) {
    const quantas = bytes.getUint32(i, true);
    i += 4;
    const letras = { sinais: new Uint32Array(quantas), quadros: new Float32Array(4 * quantas) };
    for (let n = 0; n < quantas; n++, i += POR_LETRA) {
      // O primeiro bit diz que ela não está escrita no PDF: é um espaço ou um fim de linha que se percebe.
      letras.sinais[n] = bytes.getUint32(i, true) & 0x7fffffff;
      for (let k = 0; k < 4; k++) letras.quadros[4 * n + k] = bytes.getFloat32(i + 4 + 4 * k, true);
    }
    paginas.push(letras);
  }
  return paginas;
}

/** O tamanho do resumo (4 bytes), o resumo em JSON e, daí em diante, o PDF. */
export function abrirCoberto(bytes: ArrayBuffer): { resumo: Coberto; pdf: Uint8Array } {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const resumo = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as Coberto;
  return { resumo, pdf: new Uint8Array(bytes, 4 + tamanho) };
}

const doPrograma: AbrirCobridor = (pdf, senha) => {
  const id = crypto.randomUUID();
  const aberto = chamar<number>("abrir_para_cobrir", fecharEnvelope({ id, senha }, new Uint8Array(pdf)));
  aberto.catch(() => {});
  return {
    async ler(aoLer) {
      const paginas = await aberto;
      for (let de = 0; de < paginas; ) {
        const bytes = await chamar<ArrayBuffer>("letras_para_cobrir", { id, de });
        const proxima = new DataView(bytes).getUint32(0, true);
        if (proxima <= de) throw new ErroDaOficina("outro");
        aoLer(abrirLetras(new DataView(bytes, 4)));
        de = proxima;
      }
    },
    async cobrir(trechos, aoAndar) {
      await aberto;
      const canal = new Channel<number>();
      canal.onmessage = aoAndar;
      return abrirCoberto(await chamar<ArrayBuffer>("cobrir_pdf", { id, trechos, aoAndar: canal }));
    },
    largar: () => void chamar("largar_cobrir", { id }).catch(console.error),
  };
};

/** No navegador não há oficina: as letras são as do PDF.js, mais ou menos no lugar, e a "cópia" é o próprio PDF. */
const deMentira: AbrirCobridor = (pdf, senha) => {
  let largou = false;
  return {
    async ler(aoLer) {
      const { motorDeTela } = await import("../leitura/motor/index.ts");
      const { regua } = await import("../leitura/texto/regua.ts");
      const aberto = await motorDeTela.abrir(pdf.slice(0), senha || undefined);
      try {
        for (let n = 1; n <= aberto.paginas && !largou; n++) {
          const sinais: number[] = [];
          const quadros: number[] = [];
          for (const { texto, quadro: q, fimDaLinha, letra = "sans-serif" } of await aberto.texto(n).catch(() => [])) {
            const cada = (q.x2 - q.x1) / (regua(texto, letra) || 1);
            let antes = "";
            for (const l of texto) {
              sinais.push(l.codePointAt(0)!);
              quadros.push(q.x1 + cada * regua(antes, letra), q.y1, q.x1 + cada * regua((antes += l), letra), q.y2);
            }
            if (fimDaLinha) (sinais.push(10), quadros.push(q.x2, q.y1, q.x2, q.y2));
          }
          aoLer([{ sinais: Uint32Array.from(sinais), quadros: Float32Array.from(quadros) }]);
        }
      } finally {
        await aberto.fechar();
      }
    },
    async cobrir(_trechos, aoAndar) {
      for (let i = 1; i <= 8; i++) {
        await new Promise((r) => setTimeout(r, 120));
        if (largou) throw new ErroDaOficina("cancelou");
        aoAndar(i / 8);
      }
      return { resumo: { imagens: [], continuam: [], ficou: { comentarios: 0, anexos: 0, campos: 0, assinatura: false } }, pdf: new Uint8Array(pdf.slice(0)) };
    },
    largar: () => void (largou = true),
  };
};

export const abrirCobridor: AbrirCobridor = ponte.noPrograma ? doPrograma : deMentira;
