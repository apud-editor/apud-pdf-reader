// AS ABAS. A primeira é a das telas (Início, Ferramentas, Configurações): não fecha nem sai do lugar. As outras são os
// PDFs abertos. Para abrir um PDF de qualquer parte do programa: `abrirPdf(caminho, nome)`.
import { useSyncExternalStore } from "react";
import { criarLoja, usarLoja } from "../pecas/loja.ts";

/** O que a primeira aba mostra: uma tela ou uma ferramenta. */
export type Lugar =
  | { tela: string; /** O que a tela precisa saber: a pasta escolhida, por exemplo. */ parametro?: string }
  | { ferramenta: string; /** O caminho do PDF com que ela começa. */ arquivo?: string };

export interface AbaDePdf {
  id: string;
  caminho: string;
  nome: string;
  /** Vai aonde a pessoa parou, mesmo que ela tenha escolhido começar os PDFs pela primeira página. */
  continua?: boolean;
}

export interface Abas {
  inicio: Lugar;
  pdfs: readonly AbaDePdf[];
  /** `INICIO` ou o id de um PDF. */
  ativa: string;
  /** A última fechada vem no fim. */
  fechadas: readonly { aba: AbaDePdf; posicao: number }[];
  /** Os PDFs que já estiveram na frente, o mais recente primeiro. */
  recentes: readonly string[];
}

export const INICIO = "inicio";
const VAZIAS: Abas = { inicio: { tela: INICIO }, pdfs: [], ativa: INICIO, fechadas: [], recentes: [] };

/** Quem vem para a frente passa a ser o mais recente; aba fechada sai da lista. */
function lembrar(antes: Abas, depois: Abas): Abas {
  if (depois === antes || (depois.ativa === antes.ativa && depois.pdfs === antes.pdfs)) return depois;
  const abertas = new Set(depois.pdfs.map((p) => p.id));
  const frente = abertas.has(depois.ativa) ? [depois.ativa] : [];
  const resto = antes.recentes.filter((id) => id !== depois.ativa && abertas.has(id));
  return { ...depois, recentes: [...frente, ...resto] };
}

const guardadas = criarLoja(VAZIAS);
const loja: typeof guardadas = { ...guardadas, mudar: (troca) => guardadas.mudar((a) => lembrar(a, troca(a))) };
export const abas = loja.ler;
export const usarAbas = () => usarLoja(loja);
/** Para o que não é tela e precisa saber quando uma aba fecha (a voz, a busca). */
export const ouvirAbas = loja.ouvir;
/** Há quantos PDFs este esteve na frente: 0 é o da frente (ou o último que esteve), -1 é o que nunca veio. */
export const usarRecencia = (id: string) => useSyncExternalStore(loja.ouvir, () => loja.ler().recentes.indexOf(id));
/** Só para os testes: volta ao começo. */
export const esvaziarAbas = () => loja.mudar(() => VAZIAS);

let contador = 0;

/** No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. */
export const chave = (caminho: string) => caminho.replaceAll("/", "\\").toLocaleLowerCase();
const comCaminho = (a: Abas, caminho: string) => a.pdfs.find((p) => chave(p.caminho) === chave(caminho));

/** Abre um PDF numa aba nova. Se ele já está aberto, só vai até a aba dele. `continua`: aonde a pessoa parou. */
export function abrirPdf(caminho: string, nome: string, continua = false) {
  abrirPdfs([{ caminho, nome }]);
  if (continua) continuarDaqui(caminho);
}

/** A aba deste PDF passa a ser das que voltam aonde a pessoa parou: ela já andou nele, ou pediu para continuar. */
export function continuarDaqui(caminho: string) {
  if (vaiContinuar(caminho)) return;
  loja.mudar((a) => {
    const aba = comCaminho(a, caminho);
    return aba ? { ...a, pdfs: a.pdfs.map((p) => (p === aba ? { ...aba, continua: true } : p)) } : a;
  });
}
export const vaiContinuar = (caminho: string) => !!comCaminho(abas(), caminho)?.continua;

/** As abas da última vez, na ordem, antes das que já houver e sem trazer nenhuma para a frente. Devolve o código de cada uma. */
export function trazerAbas(arquivos: readonly { caminho: string; nome: string }[]): string[] {
  const ids: string[] = [];
  if (arquivos.length)
    loja.mudar((a) => {
      const novas: AbaDePdf[] = [];
      for (const { caminho, nome } of arquivos) {
        const aberta = comCaminho(a, caminho) ?? comCaminho({ ...a, pdfs: novas }, caminho);
        if (!aberta) novas.push({ id: `pdf-${++contador}`, caminho, nome, continua: true });
        ids.push((aberta ?? novas.at(-1)!).id);
      }
      return { ...a, pdfs: [...novas, ...a.pdfs] };
    });
  return ids;
}

/**
 * Vários de uma vez, numa mudança só: fica na frente o último. Os outros só são lidos quando a pessoa for até a aba.
 */
export function abrirPdfs(arquivos: readonly { caminho: string; nome: string }[]) {
  loja.mudar((a) => {
    let depois = a;
    for (const { caminho, nome } of arquivos) {
      const aberto = comCaminho(depois, caminho);
      if (aberto) depois = { ...depois, ativa: aberto.id };
      else {
        const nova = { id: `pdf-${++contador}`, caminho, nome };
        depois = { ...depois, pdfs: [...depois.pdfs, nova], ativa: nova.id };
      }
    }
    return depois;
  });
}

/**
 * Abre um PDF numa aba sem trazê-la para a frente (o segundo do lado a lado). Devolve o código da aba dele, nova ou a
 * que já havia.
 */
export function abrirAoFundo(caminho: string, nome: string): string {
  const aberto = comCaminho(abas(), caminho);
  if (aberto) return aberto.id;
  const nova = { id: `pdf-${++contador}`, caminho, nome };
  loja.mudar((a) => ({ ...a, pdfs: [...a.pdfs, nova] }));
  return nova.id;
}

/**
 * A aba passa a ser de outro arquivo, no mesmo lugar: a cópia que a pessoa acabou de salvar, ou o PDF que mudou de pasta.
 * Se ele já está aberto em outra aba, esta fecha e a outra vem para a frente.
 */
export function trocarPdfDaAba(id: string, caminho: string, nome: string) {
  loja.mudar((a) => {
    const aba = a.pdfs.find((p) => p.id === id);
    if (!aba) return a;
    const outra = comCaminho(a, caminho);
    if (outra && outra !== aba) return { ...a, pdfs: a.pdfs.filter((p) => p !== aba), ativa: a.ativa === id ? outra.id : a.ativa };
    return { ...a, pdfs: a.pdfs.map((p) => (p === aba ? { ...aba, caminho, nome } : p)) };
  });
}

const guardas = new Map<string, readonly (() => boolean)[]>();

/**
 * Antes de a aba fechar, `pode` diz se ela já pode. Se não, quem a guarda resolve (grava, pergunta) e depois chama
 * `fecharAba(id, true)`. Pode haver mais de um guarda: pergunta-se primeiro ao último que chegou, que é o que está por
 * cima, e ele, ao resolver, chama `fecharAba(id)`, para os outros responderem também. Devolve como deixar de guardar.
 */
export function guardarAba(id: string, pode: () => boolean): () => void {
  guardas.set(id, [pode, ...(guardas.get(id) ?? [])]);
  return () => {
    const ficam = guardas.get(id)?.filter((g) => g !== pode) ?? [];
    if (ficam.length) guardas.set(id, ficam);
    else guardas.delete(id);
  };
}

/** Fecha a aba. Se era a da frente, vem a da direita; se não há, a da esquerda. */
export function fecharAba(id: string, jaPode = false) {
  if (!jaPode && guardas.get(id)?.some((pode) => !pode())) return;
  loja.mudar((a) => {
    const posicao = a.pdfs.findIndex((p) => p.id === id);
    const aba = a.pdfs[posicao];
    if (!aba) return a;
    const pdfs = a.pdfs.filter((p) => p !== aba);
    const vizinha = (pdfs[posicao] ?? pdfs[posicao - 1])?.id ?? INICIO;
    return { ...a, pdfs, ativa: a.ativa === id ? vizinha : a.ativa, fechadas: [...a.fechadas, { aba, posicao }].slice(-20) };
  });
}

/** Traz de volta a última aba fechada, no lugar em que ela estava. */
export function reabrirAba() {
  loja.mudar((a) => {
    const ultima = a.fechadas.at(-1);
    if (!ultima) return a;
    const fechadas = a.fechadas.slice(0, -1);
    const aberto = comCaminho(a, ultima.aba.caminho);
    if (aberto) return { ...a, fechadas, ativa: aberto.id };
    const aba = { ...ultima.aba, id: `pdf-${++contador}` };
    return { ...a, fechadas, pdfs: a.pdfs.toSpliced(ultima.posicao, 0, aba), ativa: aba.id };
  });
}

export function ativarAba(id: string) {
  loja.mudar((a) => (a.ativa === id || (id !== INICIO && !a.pdfs.some((p) => p.id === id)) ? a : { ...a, ativa: id }));
}

/** Põe a aba do PDF na posição dada, contando só os PDFs, a partir de 0. */
export function moverAba(id: string, para: number) {
  loja.mudar((a) => {
    const de = a.pdfs.findIndex((p) => p.id === id);
    const lugar = Math.max(0, Math.min(a.pdfs.length - 1, para));
    if (de < 0 || de === lugar) return a;
    return { ...a, pdfs: a.pdfs.toSpliced(de, 1).toSpliced(lugar, 0, a.pdfs[de]!) };
  });
}

const emOrdem = (a: Abas) => [INICIO, ...a.pdfs.map((p) => p.id)];

/** A aba seguinte (1) ou a anterior (-1), dando a volta no fim. */
export function andarNasAbas(passo: 1 | -1) {
  const ordem = emOrdem(abas());
  ativarAba(ordem.at((ordem.indexOf(abas().ativa) + passo) % ordem.length)!);
}

/** Ctrl+1 a Ctrl+8: a aba daquele número (a 1 é o Início). Ctrl+9: a última, como nos navegadores. */
export function ativarNumero(numero: number) {
  const ordem = emOrdem(abas());
  const id = numero === 9 ? ordem.at(-1) : ordem[numero - 1];
  if (id) ativarAba(id);
}

/** Mostra uma tela na primeira aba. */
export const irPara = (tela: string, parametro?: string) =>
  loja.mudar((a) => ({ ...a, inicio: { tela, parametro }, ativa: INICIO }));

/** Mostra uma ferramenta na primeira aba, já com o PDF, se for o caso. */
export const abrirFerramenta = (ferramenta: string, arquivo?: string) =>
  loja.mudar((a) => ({ ...a, inicio: { ferramenta, arquivo }, ativa: INICIO }));

/** O nome na aba, sem o ".pdf". */
export const semPdf = (nome: string) => nome.replace(/\.pdf$/i, "") || nome;
