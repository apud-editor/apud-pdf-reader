// IMPRIMIR: o que a tela pede ao programa (src-tauri/src/imprimir.rs). No navegador, entram as impressoras de mentira.
import { Channel } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { semInterromper } from "../atualizacao/impede.ts";
import type { NoPapel, Papel, Tamanho } from "../imprimir/conta.ts";
import { impressorasDeMentira } from "./imprimir-de-mentira.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

export interface Impressora {
  nome: string;
  padrao: boolean;
}

export interface OQueFaz {
  cor: boolean;
  frenteEVerso: boolean;
  /** O papel que está escolhido para ela no Windows. */
  papel: Papel;
  /** Não imprime: grava um arquivo com este final ("pdf"), e é preciso dizer onde. */
  arquivo: string | null;
}

/** O que a impressora diz de si depois de receber o trabalho, quando algo nela pede a pessoa. */
export type Situacao = "desligada" | "sem-papel" | "papel-preso" | "aberta" | "sem-tinta" | "pausada" | "atencao";

export interface QualPdf {
  caminho: string;
  senha: string;
}

export interface ParaImprimir {
  /** Quem fez o PDF deixa imprimir. */
  deixa: boolean;
  /** O tamanho de cada página, já girada como a pessoa a vê. Zero na que não abre. */
  paginas: Tamanho[];
}

export interface Jeito {
  grifos: boolean;
  cor: boolean;
}

/** Quatro bytes por ponto: vermelho, verde, azul e opacidade. */
export interface Imagem extends Tamanho {
  pontos: Uint8ClampedArray<ArrayBuffer>;
}

export interface Trabalho extends Jeito {
  impressora: string;
  /** Como aparece na fila da impressora. */
  nome: string;
  papel: Papel;
  frenteEVerso: boolean;
  /** Só na impressora que grava um arquivo. */
  arquivo: string | null;
  /** O que vai em cada lado de folha, com as cópias. */
  lados: NoPapel[][];
}

/** Tudo aqui rejeita com ErroDaOficina. */
export interface Impressao {
  impressoras(): Promise<Impressora[]>;
  oQueFaz(impressora: string): Promise<OQueFaz>;
  pdf(qual: QualPdf): Promise<ParaImprimir>;
  /** A página como vai sair no papel, pelo mesmo desenho da impressora. Nulo quando ela não abre. */
  pagina(qual: QualPdf, numero: number, tamanho: Tamanho, jeito: Jeito): Promise<Imagem | null>;
  /** A janela de salvar do Windows. Nulo quando a pessoa desiste. */
  ondeGravar(sugestao: string, final: string): Promise<string | null>;
  /** Só resolve quando o Windows aceitou o trabalho inteiro. `parar` desiste no meio, e aí rejeita com "cancelou". */
  imprimir(qual: QualPdf, trabalho: Trabalho, aoAndar: (lados: number) => void, parar: AbortSignal): Promise<Situacao | null>;
  /** A tela fechou: solta a memória das prévias. */
  fechar(): Promise<void>;
}

const NOMES: Record<string, string> = { pdf: "PDF", oxps: "XPS", prn: "Arquivo de impressão" };

const doPrograma: Impressao = {
  impressoras: () => chamar("impressoras", {}),
  oQueFaz: (nome) => chamar("detalhes_da_impressora", { nome }),
  async pdf({ caminho, senha }) {
    const { deixa, paginas } = await chamar<{ deixa: boolean; paginas: [number, number][] }>("pdf_para_imprimir", { caminho, senha });
    return { deixa, paginas: paginas.map(([largura, altura]) => ({ largura, altura })) };
  },
  async pagina({ caminho, senha }, numero, tamanho, jeito) {
    const pontos = new Uint8ClampedArray(await chamar<ArrayBuffer>("previa_da_pagina", { caminho, senha, numero, ...tamanho, jeito }));
    return pontos.length ? { ...tamanho, pontos } : null;
  },
  ondeGravar: (sugestao, final) => save({ defaultPath: sugestao, filters: [{ name: NOMES[final] ?? final.toUpperCase(), extensions: [final] }] }),
  async imprimir({ caminho, senha }, trabalho, aoAndar, parar) {
    const id = crypto.randomUUID();
    const aoPedirParaParar = () => void chamar("cancelar_impressao", { id }).catch(console.error);
    parar.addEventListener("abort", aoPedirParaParar);
    try {
      return await chamar("imprimir", { id, caminho, senha, trabalho, aoAndar: new Channel<number>(aoAndar) });
    } finally {
      parar.removeEventListener("abort", aoPedirParaParar);
    }
  },
  fechar: () => chamar("fechar_impressao", {}),
};

const daVez = ponte.noPrograma ? doPrograma : impressorasDeMentira();
export const impressao: Impressao = { ...daVez, imprimir: (...pedido) => semInterromper("A impressão ainda não terminou.", daVez.imprimir(...pedido)) };
