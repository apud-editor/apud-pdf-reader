// CONSERTAR UM PDF ESTRAGADO (src-tauri/src/consertar.rs). O original só é lido. Devolve o que deu para fazer e, se saiu
// um, o PDF novo; quem salva é o molde das ferramentas.
import { noDiscoComoNaTela } from "./como-na-tela.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

/** O mesmo de src-tauri/caixas/oficina/src/consertar.rs. */
export interface Falta {
  /** A partir de 1. Com tudo falso, falta alguma coisa que não se sabe dizer. */
  pagina: number;
  emBranco: boolean;
  pedaco: boolean;
  figura: boolean;
  letra: boolean;
}

export interface Consertado {
  paginas: number;
  /** As que não saíram inteiras, na ordem. */
  faltas: readonly Falta[];
  /** Páginas que faltam e não se sabe onde ficavam. Não estão no arquivo novo. */
  semLugar: number;
  /** Não dá para saber se havia mais páginas. */
  incerta: boolean;
  /** Cortado no meio da última mudança feita nele: dela pode faltar alguma coisa. */
  ultimaMudanca: boolean;
  /** A lista que dizia a ordem das páginas se perdeu. */
  semOrdem: boolean;
  /** Quantos PDFs havia colados neste. */
  colados: number;
  /** Os que havia colados neste, e de que não se salvou nenhuma página. */
  perdidos: number;
  /** Os que havia colados neste, com uma senha que não é a que se deu. */
  trancados: number;
  /** A lista das páginas é a de antes da última mudança: uma página apagada pode ter voltado. */
  listaAntiga: boolean;
  /** O sumário perdeu alguma coisa. */
  sumario: boolean;
  /** Um campo do formulário perdeu alguma coisa, talvez o que estava escrito nele. */
  formulario: boolean;
  /** Um anexo se perdeu, ou não veio inteiro. */
  anexos: boolean;
  /** Um link perdeu o destino. */
  links: boolean;
  /** Perdeu-se alguma coisa que não aparece nas páginas, e que não é nenhuma dessas. */
  escondido: boolean;
  /** Tinha assinatura digital, que não vale para um arquivo diferente. */
  assinado: boolean;
  /** Dizia ser PDF/A, e o novo não é. */
  semPdfA: boolean;
}

export type OQueE = "vazio" | "pagina-da-internet" | "word" | "excel" | "power-point" | "zip" | "foto" | "outro";

export type Conserto =
  | ({ deu: "consertado" } & Consertado)
  /** Não está estragado: não se faz arquivo nenhum. */
  | { deu: "em-ordem"; paginas: number }
  | { deu: "nao-e-pdf"; o_que: OQueE }
  /** Nenhuma página se salvou. */
  | { deu: "nada" };

export interface Consertador {
  /** `vistas`: quantas páginas dele a tela mostra hoje. Rejeita com ErroDaOficina. */
  consertar(caminho: string, senha: string, vistas: number, parar: AbortSignal): Promise<{ conserto: Conserto; pdf: Uint8Array; comAnotacoes: boolean }>;
}

/** O tamanho do que se diz dele (4 bytes), isso em JSON e, daí em diante, o PDF. */
export function abrirConserto(bytes: ArrayBuffer): { conserto: Conserto; pdf: Uint8Array } {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const conserto = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as Conserto;
  return { conserto, pdf: new Uint8Array(bytes, 4 + tamanho) };
}

const doPrograma: Consertador = {
  async consertar(caminho, senha, vistas, parar) {
    const naTela = await noDiscoComoNaTela(caminho, parar);
    const id = crypto.randomUUID();
    const cancelar = () => void chamar("cancelar_conserto", { id }).catch(console.error);
    parar.addEventListener("abort", cancelar, { once: true });
    try {
      const bytes = await chamar<ArrayBuffer>("consertar_pdf", { id, caminho: naTela.caminho, senha, vistas });
      return { ...abrirConserto(bytes), comAnotacoes: naTela.completo };
    } finally {
      parar.removeEventListener("abort", cancelar);
      await naTela.largar();
    }
  },
};

/** Um conserto em que nada se perdeu. */
export const INTEIRO: Consertado = {
  paginas: 6,
  faltas: [],
  semLugar: 0,
  incerta: false,
  ultimaMudanca: false,
  semOrdem: false,
  colados: 1,
  perdidos: 0,
  trancados: 0,
  listaAntiga: false,
  sumario: false,
  formulario: false,
  anexos: false,
  links: false,
  escondido: false,
  assinado: false,
  semPdfA: false,
};
const falta = (pagina: number, oque: Partial<Falta> = {}): Falta => ({ pagina, emBranco: false, pedaco: false, figura: false, letra: false, ...oque });

/** No navegador não há oficina: aqui está o que a de verdade responde para estes PDFs de prova. Os outros estão em ordem. */
const RESPOSTAS: Record<string, Conserto> = {
  "sem-indice.pdf": { deu: "consertado", ...INTEIRO },
  "conteudo-estragado.pdf": { deu: "consertado", ...INTEIRO, faltas: [falta(4, { emBranco: true, pedaco: true })] },
  "cortado.pdf": { deu: "consertado", ...INTEIRO, faltas: [1, 2, 3, 4, 5, 6].map((n) => falta(n, { letra: true })) },
  "estragado.pdf": { deu: "nada" },
};

/** Um arquivo que a pessoa escolheu só tem o conteúdo: o caminho dele não diz o nome. */
async function responder(caminho: string): Promise<Conserto> {
  const pdf = new Uint8Array(await ponte.lerArquivo(caminho));
  if (!pdf.length) return { deu: "nao-e-pdf", o_que: "vazio" };
  if (pdf[0] === "<".charCodeAt(0)) return { deu: "nao-e-pdf", o_que: "pagina-da-internet" };
  for (const [nome, conserto] of Object.entries(RESPOSTAS)) {
    const prova = await ponte.lerArquivo(`/testes/pdfs/${nome}`);
    if (prova.byteLength === pdf.length) return conserto;
  }
  return { deu: "em-ordem", paginas: 6 };
}

const deMentira: Consertador = {
  async consertar(caminho, _senha, _vistas, parar) {
    await new Promise((r) => setTimeout(r, 900));
    parar.throwIfAborted();
    const conserto = await responder(caminho);
    const pdf = conserto.deu === "consertado" ? new Uint8Array(await ponte.lerArquivo("/testes/pdfs/horta.pdf")) : new Uint8Array();
    return { conserto, pdf, comAnotacoes: true };
  },
};

export const consertador: Consertador = ponte.noPrograma ? doPrograma : deMentira;
