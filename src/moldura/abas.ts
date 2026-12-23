// AS ABAS. A primeira é a das telas (Início, Ferramentas, Configurações): não fecha nem sai do lugar. As outras são os
// PDFs abertos. Para abrir um PDF de qualquer parte do programa: `abrirPdf(caminho, nome)`.
import { criarLoja, usarLoja } from "../pecas/loja.ts";

/** O que a primeira aba mostra: uma tela ou uma ferramenta. */
export type Lugar =
  | { tela: string; /** O que a tela precisa saber: a pasta escolhida, por exemplo. */ parametro?: string }
  | { ferramenta: string; /** O caminho do PDF com que ela começa. */ arquivo?: string };

export interface AbaDePdf {
  id: string;
  caminho: string;
  nome: string;
}

export interface Abas {
  inicio: Lugar;
  pdfs: readonly AbaDePdf[];
  /** `INICIO` ou o id de um PDF. */
  ativa: string;
  /** A última fechada vem no fim. */
  fechadas: readonly { aba: AbaDePdf; posicao: number }[];
}

export const INICIO = "inicio";
const VAZIAS: Abas = { inicio: { tela: INICIO }, pdfs: [], ativa: INICIO, fechadas: [] };

const loja = criarLoja(VAZIAS);
export const abas = loja.ler;
export const usarAbas = () => usarLoja(loja);
/** Só para os testes: volta ao começo. */
export const esvaziarAbas = () => loja.mudar(() => VAZIAS);

let contador = 0;

/** No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. */
const chave = (caminho: string) => caminho.replaceAll("/", "\\").toLocaleLowerCase();
const comCaminho = (a: Abas, caminho: string) => a.pdfs.find((p) => chave(p.caminho) === chave(caminho));

/** Abre um PDF numa aba nova. Se ele já está aberto, só vai até a aba dele. */
export function abrirPdf(caminho: string, nome: string) {
  loja.mudar((a) => {
    const aberto = comCaminho(a, caminho);
    if (aberto) return { ...a, ativa: aberto.id };
    const nova = { id: `pdf-${++contador}`, caminho, nome };
    return { ...a, pdfs: [...a.pdfs, nova], ativa: nova.id };
  });
}

/** Fecha a aba. Se era a da frente, vem a da direita; se não há, a da esquerda. */
export function fecharAba(id: string) {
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
