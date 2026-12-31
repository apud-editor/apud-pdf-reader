// CONVERTER EM PDF/A (src-tauri/src/pdf_a.rs). O original só é lido. A cópia já vem conferida; quem salva é o molde das
// ferramentas.
import { Channel } from "@tauri-apps/api/core";
import { noDiscoComoNaTela } from "./como-na-tela.ts";
import { ponte } from "./index.ts";
import { chamar, ErroDaOficina } from "./oficina.ts";

/** O mesmo de src-tauri/caixas/oficina/src/pdf_a.rs. O exemplo que os dois lados leem: testes/contratos/pdf-a.json. */
export interface Convertido {
  /** O PDF já era um PDF/A, conferido, e não se fez outro. */
  jaEra: boolean;
  /** As páginas que viraram imagem, a partir de 1. */
  imagens: readonly number[];
  /** As que ganharam uma letra parecida com a que faltava. */
  parecidas: readonly number[];
  /** As que já não se liam no original. */
  emBranco: readonly number[];
  /** Das que viraram imagem, as em que um texto não se desenhou: nem o PDF nem o computador têm a letra dele. */
  semLetra: readonly number[];
  /** Tinha assinatura digital, que não vale para um arquivo diferente. */
  assinatura: boolean;
  /** Pedia senha, ou proibia alguma coisa. */
  senha: boolean;
  /** O formulário fazia contas, ou tinha botões que faziam alguma coisa. */
  contas: boolean;
  /** As páginas em que havia som ou vídeo. */
  midia: readonly number[];
  /** De cada link que não faz mais nada (abria um programa, rodava JavaScript), a página dele. Os do sumário: 0. */
  links: readonly number[];
  /** Alguma coisa só aparecia no papel, ou só na tela. */
  papel: boolean;
  /** As páginas em que havia uma anotação escondida, com algo escrito ou desenhado. */
  escondidas: readonly number[];
  /** As páginas em que havia um campo escondido e preenchido. */
  camposEscondidos: readonly number[];
  /** O PDF mandava fazer alguma coisa sozinho, ao abrir ou ao virar a página. */
  comandos: boolean;
  /** Os anexos que não são PDF/A, e por isso não foram. */
  anexos: readonly string[];
}

export interface EmPdfA {
  convertido: Convertido;
  /** Vazio quando `jaEra`. */
  pdf: Uint8Array;
  /** `false`: algo do que a pessoa anotou ficou de fora. */
  comAnotacoes: boolean;
}

/** `aoAndar`: de 0 a 1. Rejeita com ErroDaOficina; "nao-vira-pdf-a" ou "folha-enorme" quando não teve jeito. */
export type ConverterEmPdfA = (caminho: string, senha: string, aoAndar: (foi: number) => void, parar: AbortSignal) => Promise<EmPdfA>;

/** O tamanho do que se diz dele (4 bytes), isso em JSON e, daí em diante, o PDF. */
export function abrirConvertido(bytes: ArrayBuffer): Omit<EmPdfA, "comAnotacoes"> {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const convertido = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as Convertido;
  return { convertido, pdf: new Uint8Array(bytes, 4 + tamanho) };
}

const doPrograma: ConverterEmPdfA = async (caminho, senha, aoAndar, parar) => {
  const naTela = await noDiscoComoNaTela(caminho, parar);
  const id = crypto.randomUUID();
  const cancelar = () => void chamar("cancelar_pdf_a", { id }).catch(console.error);
  parar.addEventListener("abort", cancelar, { once: true });
  try {
    const canal = new Channel<number>();
    canal.onmessage = aoAndar;
    const bytes = await chamar<ArrayBuffer>("converter_em_pdf_a", { id, caminho: naTela.caminho, senha, aoAndar: canal });
    return { ...abrirConvertido(bytes), comAnotacoes: naTela.completo };
  } finally {
    parar.removeEventListener("abort", cancelar);
    await naTela.largar();
  }
};

export const SEM_NADA_A_DIZER: Convertido = { jaEra: false, imagens: [], parecidas: [], emBranco: [], semLetra: [], assinatura: false, senha: false, contas: false, midia: [], links: [], papel: false, escondidas: [], camposEscondidos: [], comandos: false, anexos: [] };

/** No navegador não há oficina: aqui está o que a de verdade responde para estes PDFs de prova. O PDF "novo" é o mesmo. */
const RESPOSTAS: Record<string, Partial<Convertido> | "folha-enorme"> = {
  "folha-enorme.pdf": "folha-enorme",
  "do-libreoffice-a2.pdf": { jaEra: true },
  "letra-do-japao.pdf": { imagens: [1] },
  "som-video-e-anexos.pdf": { midia: [1], links: [1], comandos: true, anexos: ["regas.csv", "regas.txt"] },
};

const deMentira: ConverterEmPdfA = async (caminho, _senha, aoAndar, parar) => {
  for (let i = 1; i <= 8; i++) {
    await new Promise((r) => setTimeout(r, 120));
    parar.throwIfAborted();
    aoAndar(i / 8);
  }
  const pdf = new Uint8Array(await ponte.lerArquivo(caminho));
  // Um arquivo que a pessoa escolheu só tem o conteúdo: o caminho dele não diz o nome.
  let convertido = SEM_NADA_A_DIZER;
  for (const [nome, dito] of Object.entries(RESPOSTAS)) {
    if ((await ponte.lerArquivo(`/testes/pdfs/pdf-a/${nome}`)).byteLength !== pdf.length) continue;
    if (dito === "folha-enorme") throw new ErroDaOficina(dito);
    convertido = { ...SEM_NADA_A_DIZER, ...dito };
  }
  return { convertido, pdf: convertido.jaEra ? new Uint8Array() : pdf, comAnotacoes: true };
};

export const converterEmPdfA: ConverterEmPdfA = ponte.noPrograma ? doPrograma : deMentira;
