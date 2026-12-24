// AS PASTAS DO INÍCIO: o que há no disco, sem copiar, mover nem baixar nada (src-tauri/src/pastas.rs).
// A interface não escolhe que pasta juntar: pede a janela do Windows, e o programa recusa listar qualquer outra.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ponte } from "./index.ts";

export interface FichaDoPdf {
  caminho: string;
  nome: string;
  /** Em bytes. */
  tamanho: number;
  /** Quando o arquivo mudou, em milésimos de segundo desde 1970. */
  mudou: number;
  /** Está só na nuvem (OneDrive): abrir faria o Windows baixá-lo. */
  naNuvem: boolean;
}

export interface Listagem {
  pdfs: FichaDoPdf[];
  /** A pasta tem mais do que o programa mostra. */
  cortada: boolean;
}

/** As mesmas de src-tauri/src/pastas/disco.rs. */
export const RECUSAS = ["nao-escolhida", "sumiu", "sem-permissao", "nao-e-pdf", "na-nuvem", "grande-demais", "outro"] as const;
export type Recusa = (typeof RECUSAS)[number];

/** O programa responde com uma palavra. */
export const recusaDe = (erro: unknown): Recusa => RECUSAS.find((r) => r === erro) ?? "outro";

export interface PonteDasPastas {
  escolhidas(): Promise<string[]>;
  /** A janela do Windows. Devolve a pasta que entrou na lista, ou nulo se a pessoa desistiu. */
  escolher(): Promise<string | null>;
  /** Tira da lista. Nada se apaga. */
  tirar(caminho: string): Promise<void>;
  /** Rejeita com uma Recusa, como as duas de baixo. */
  listar(caminho: string): Promise<Listagem>;
  ficha(caminho: string): Promise<FichaDoPdf>;
  /** Os bytes, para a capa e para a busca. Recusa o que está só na nuvem. */
  lerSemBaixar(caminho: string): Promise<ArrayBuffer>;
  /** A pessoa voltou para a janela: o disco pode ter mudado. Devolve como parar de ouvir. */
  aoVoltar(aviso: () => void): () => void;
}

function focoDaPagina(aviso: () => void) {
  window.addEventListener("focus", aviso);
  return () => window.removeEventListener("focus", aviso);
}

const doPrograma: PonteDasPastas = {
  escolhidas: () => invoke("pastas_escolhidas"),
  escolher: () => invoke("escolher_pasta"),
  tirar: (caminho) => invoke("tirar_pasta", { caminho }),
  listar: (caminho) => invoke("listar_pasta", { caminho }),
  ficha: (caminho) => invoke("ficha_do_pdf", { caminho }),
  lerSemBaixar: (caminho) => invoke("ler_pdf_sem_baixar", { caminho }),
  aoVoltar(aviso) {
    const parar = getCurrentWindow().onFocusChanged(({ payload: naFrente }) => naFrente && aviso());
    parar.catch((erro) => console.error("voltar para a janela:", erro));
    return () => void parar.then((para) => para());
  },
};

/** Só no `npm run dev`: `?estante=cheia` ou `?estante=2000` no endereço. Sem isso, nenhuma pasta. Não vai no programa. */
const prova = () => (import.meta.env.DEV ? import("../inicio/prova/de-mentira.ts").then((m) => m.pastasDeMentira) : Promise.reject<PonteDasPastas>("outro"));

const noNavegador: PonteDasPastas = {
  escolhidas: async () => (import.meta.env.DEV ? (await prova()).escolhidas() : []),
  escolher: async () => (await prova()).escolher(),
  tirar: async (c) => (await prova()).tirar(c),
  listar: async (c) => (await prova()).listar(c),
  ficha: async (c) => (await prova()).ficha(c),
  lerSemBaixar: async (c) => (await prova()).lerSemBaixar(c),
  aoVoltar: focoDaPagina,
};

export const pastas: PonteDasPastas = ponte.noPrograma ? doPrograma : noNavegador;
