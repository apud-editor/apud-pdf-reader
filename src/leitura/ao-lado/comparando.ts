// QUE ABAS ESTÃO COMPARANDO, e onde cada PDF aparece. A tela da comparação ocupa a aba do primeiro PDF. O segundo é o de
// outra aba: abre do mesmo jeito que abriria nela (senha, estragado, sumido), com a mesma lista de anotações, e é essa
// aba que o desenha, num lugar que a comparação lhe empresta. Assim, um arquivo nunca tem duas listas.
import { useSyncExternalStore } from "react";
import type { Resultado } from "../../comparar/tipos.ts";
import { abas, abrirAoFundo, abrirPdf, chave, ouvirAbas, type AbaDePdf } from "../../moldura/abas.ts";
import { telaCheia } from "../../moldura/tela-cheia.ts";
import { mudouDeLugar } from "../../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../../pecas/loja.ts";
import { ponte } from "../../ponte/index.ts";
import { lembrarSenha } from "../senhas.ts";
import { Juntos, type Qual } from "./juntos.ts";
import { Mudancas } from "./mudancas.ts";

export interface Comparacao {
  /** A aba em que a tela está. */
  aba: string;
  /** A aba do PDF ao lado. */
  outra: string;
  juntos: Juntos;
  /** A parte da largura que é do primeiro, de 0 a 1. */
  divisor: ReturnType<typeof criarLoja<number>>;
  /** O lado em que a pessoa mexeu por último: é nele que o Ctrl+F procura e que as setas viram a página. */
  emUso: ReturnType<typeof criarLoja<Qual>>;
  /** O que mudou do primeiro para o segundo, quando foi isso que a pessoa pediu. */
  mudancas?: Mudancas;
}

export const comparacoes = criarLoja<readonly Comparacao[]>([]);
/** A aba que está com a janela de escolher aberta. */
export const escolhendo = criarLoja<AbaDePdf | null>(null);

export const comparar = (aba: string, outra: string, comparados?: { resultado: Resultado; paginas: readonly [antigo: number, novo: number] }) => {
  const abertas = new Set(abas().pdfs.map((p) => p.id));
  if (aba === outra || !abertas.has(aba) || !abertas.has(outra)) return;
  telaCheia(false);
  mudouDeLugar();
  escolhendo.mudar(() => null);
  const juntos = new Juntos(comparados?.resultado.pares);
  const mudancas = comparados && new Mudancas(comparados.resultado, juntos, comparados.paginas);
  comparacoes.mudar((cs) => [...cs.filter((c) => c.aba !== aba), { aba, outra, juntos, divisor: criarLoja(0.5), emUso: criarLoja<Qual>(0), mudancas }]);
};

interface ParaMostrar {
  caminho: string;
  nome: string;
  /** Quantas páginas ele tem. */
  total: number;
  /** Quem já a escreveu para comparar não a escreve de novo aqui. */
  senha?: string;
}
/** Abre os dois lado a lado, cada um na sua aba, com o que mudou marcado. */
export function mostrarMudancas({ antigo, novo }: { antigo: ParaMostrar; novo: ParaMostrar }, resultado: Resultado) {
  for (const { caminho, senha } of [antigo, novo]) if (senha !== undefined) lembrarSenha(caminho, senha);
  abrirPdf(antigo.caminho, antigo.nome);
  comparar(abas().ativa, abrirAoFundo(novo.caminho, novo.nome), { resultado, paginas: [antigo.total, novo.total] });
}

/** Um dos dois foi aberto de novo, e pode ser outro: o que se comparou já não vale, e eles ficam só lado a lado. */
export const esquecerMudancas = (c: Comparacao) => comparacoes.mudar((cs) => cs.map((x) => (x === c ? { ...c, mudancas: undefined } : x)));
export const verUmSo = (aba: string) => comparacoes.mudar((cs) => cs.filter((c) => c.aba !== aba));

// Fechada uma das duas abas, a comparação acaba, e a que ficou mostra o PDF dela como sempre.
ouvirAbas(() => {
  const abertas = new Set(abas().pdfs.map((p) => p.id));
  const ficam = comparacoes.ler().filter((c) => abertas.has(c.aba) && abertas.has(c.outra));
  if (ficam.length !== comparacoes.ler().length) comparacoes.mudar(() => ficam);
  if (escolhendo.ler() && !abertas.has(escolhendo.ler()!.id)) escolhendo.mudar(() => null);
});

/** Os lugares que as telas de comparação abrem para os dois PDFs. */
const lugares = criarLoja<ReadonlyMap<string, HTMLElement>>(new Map());
const chaveDoLugar = (aba: string, qual: Qual) => `${aba} ${qual}`;

export function porLugar(aba: string, qual: Qual, el: HTMLElement | null) {
  lugares.mudar((m) => {
    const k = chaveDoLugar(aba, qual);
    if ((m.get(k) ?? null) === el) return m;
    const novo = new Map(m);
    if (el) novo.set(k, el);
    else novo.delete(k);
    return novo;
  });
}

/**
 * Em que comparação, e de que lado, o PDF de uma aba aparece agora. Nunca em dois lugares ao mesmo tempo: primeiro a da
 * aba da frente; se ela não o quer e é ele que está na frente, aparece como sempre; senão, a dele, ou a que o pediu.
 */
export function ondeAparece(aba: string, ativa: string, cs: readonly Comparacao[]): { c: Comparacao; qual: Qual } | null {
  const daFrente = cs.find((c) => c.aba === ativa);
  if (daFrente && (daFrente.aba === aba || daFrente.outra === aba)) return { c: daFrente, qual: daFrente.aba === aba ? 0 : 1 };
  if (aba === ativa) return null;
  const dele = cs.find((c) => c.aba === aba);
  if (dele) return { c: dele, qual: 0 };
  const pediu = cs.find((c) => c.outra === aba);
  return pediu ? { c: pediu, qual: 1 } : null;
}

export interface Emprestimo {
  c: Comparacao;
  qual: Qual;
  /** Onde desenhar. Nulo no instante em que a tela ainda não o abriu. */
  el: HTMLElement | null;
}

/** Para a aba de um PDF: se ele está num lado a lado, onde. */
export function usarLado(aba: string, ativa: string): Emprestimo | null {
  const cs = usarLoja(comparacoes);
  const onde = ondeAparece(aba, ativa, cs);
  const el = useSyncExternalStore(lugares.ouvir, () => (onde ? (lugares.ler().get(chaveDoLugar(onde.c.aba, onde.qual)) ?? null) : null));
  return onde && { ...onde, el };
}

// ─── escolher o outro ────────────────────────────────────────────────────────────────────────────────────────────

export function pedirOutro(leitura: { caminho: string }) {
  const { pdfs, ativa } = abas();
  const aba = pdfs.find((p) => p.id === ativa);
  if (!aba || chave(aba.caminho) !== chave(leitura.caminho)) return;
  // Sem nenhum outro aberto, não há o que listar: vai direto à janela do Windows.
  if (pdfs.length === 1) return void escolherArquivo(aba);
  escolhendo.mudar(() => aba);
}

let naJanela = false;

/** A janela do Windows. O escolhido ganha uma aba, atrás, e fica ao lado; se já estava aberto, é o daquela aba. */
export async function escolherArquivo(aba: AbaDePdf) {
  if (naJanela) return;
  naJanela = true;
  try {
    const escolhido = await ponte.escolherPdf();
    // O PDF que já está na tela não se põe ao lado dele mesmo.
    if (!escolhido || chave(escolhido.caminho) === chave(aba.caminho)) return;
    if (abas().pdfs.some((p) => p.id === aba.id)) comparar(aba.id, abrirAoFundo(escolhido.caminho, escolhido.nome));
  } catch (erro) {
    console.error(erro);
  } finally {
    naJanela = false;
  }
}
