// O sumário em lista: o que está à vista e em que capítulo a pessoa está.
import type { ItemDoSumario, Lugar, Pagina } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../medidas.ts";
import { alturaNaFolha } from "./folhas.ts";

export interface No {
  /** O caminho dele no sumário: "0", "0.2", "0.2.1". */
  id: string;
  titulo: string;
  lugar: Lugar | null;
  /** 1 é o de fora. */
  nivel: number;
  temFilhos: boolean;
  pai: No | null;
  /** O lugar dele entre os irmãos, a partir de 1, e quantos são. */
  posicao: number;
  irmaos: number;
}

export function achatar(itens: readonly ItemDoSumario[], pai: No | null = null): No[] {
  return itens.flatMap((item, i) => {
    const no: No = {
      id: pai ? `${pai.id}.${i}` : String(i),
      titulo: item.titulo || "Sem título",
      lugar: item.lugar,
      nivel: (pai?.nivel ?? 0) + 1,
      temFilhos: item.filhos.length > 0,
      pai,
      posicao: i + 1,
      irmaos: itens.length,
    };
    return [no, ...achatar(item.filhos, no)];
  });
}

/** Até este tamanho o sumário começa todo aberto; um maior mostra só o primeiro nível. */
const CABE = 60;
export const abertosNoComeco = (nos: readonly No[]): ReadonlySet<string> => new Set(nos.length <= CABE ? nos.filter((n) => n.temFilhos).map((n) => n.id) : []);

/** Só os que têm todos os de cima abertos. */
export function aVista(nos: readonly No[], abertos: ReadonlySet<string>): No[] {
  const vistos = new Set<No>();
  return nos.filter((n) => {
    const sim = !n.pai || (vistos.has(n.pai) && abertos.has(n.pai.id));
    if (sim) vistos.add(n);
    return sim;
  });
}

/** A linha da leitura: uma folha, e a que altura dela, em pixels. */
export interface Linha {
  pagina: Pagina;
  y: number;
  escala: number;
}

/**
 * O último item que começa antes da linha em que a pessoa lê. O capítulo que abre uma página vale desde o alto dela,
 * mesmo que o título fique um pouco abaixo. Antes de todos, o que começa mais abaixo na mesma página.
 */
export function noAtual(nos: readonly No[], linha: Linha): No | null {
  const aqui = linha.pagina.numero;
  let achado = null as { no: No; pagina: number; y: number } | null;
  let abaixo = null as { no: No; y: number } | null;
  for (const no of nos) {
    if (!no.lugar || no.lugar.pagina > aqui) continue;
    const { pagina } = no.lugar;
    if (achado && pagina < achado.pagina) continue;
    // Na página da leitura a altura decide; nas de antes, vale a ordem do sumário.
    const y = pagina === aqui ? alturaNaFolha(linha.pagina, linha.escala, no.lugar) : -Infinity;
    if (y > linha.y && (!abaixo || y < abaixo.y)) abaixo = { no, y };
    if (y > linha.y || (achado?.pagina === pagina && y < achado.y)) continue;
    achado = { no, pagina, y };
  }
  const abreAPagina = abaixo && abaixo.y < tamanhoNaTela(linha.pagina, linha.escala).altura / 4;
  if (abaixo && achado?.pagina !== aqui && (!achado || abreAPagina)) return abaixo.no;
  return achado?.no ?? null;
}
