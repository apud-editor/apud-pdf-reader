// O QUE CADA PÁGINA MOSTRA: as anotações dela, as que estão acesas e onde ficam as que não dizem o lugar.
import { useSyncExternalStore } from "react";
import type { Anotacao, LojaDeAnotacoes } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { quadroNaPagina, tamanhoNaTela } from "../../leitura/medidas.ts";
import { focoDe } from "../foco.ts";
import { partesDe } from "./gestos.ts";
import { sessaoDe } from "./sessao.ts";

const NENHUMA: readonly Anotacao[] = [];
interface Arrumada {
  lista: readonly Anotacao[];
  porPagina: ReadonlyMap<number, readonly Anotacao[]>;
}
const arrumadas = new WeakMap<LojaDeAnotacoes, Arrumada>();

/** As de uma página. Enquanto nada nela muda, é sempre a mesma lista, e a página não se redesenha. */
export function daPagina(loja: LojaDeAnotacoes, numero: number): readonly Anotacao[] {
  const lista = loja.lista();
  const antes = arrumadas.get(loja);
  if (antes?.lista === lista) return antes.porPagina.get(numero) ?? NENHUMA;
  const porPagina = new Map<number, Anotacao[]>();
  for (const a of lista) {
    if (a.pagina === null) continue;
    const dela = porPagina.get(a.pagina);
    if (dela) dela.push(a);
    else porPagina.set(a.pagina, [a]);
  }
  const mesmas = [...porPagina].map(([n, nova]): [number, readonly Anotacao[]] => {
    const velha = antes?.porPagina.get(n);
    return [n, velha?.length === nova.length && velha.every((a, i) => a === nova[i]) ? velha : nova];
  });
  const arrumada = { lista, porPagina: new Map(mesmas) };
  arrumadas.set(loja, arrumada);
  return arrumada.porPagina.get(numero) ?? NENHUMA;
}

export function usarDaPagina({ anotacoes, pdf }: Leitura, numero: number): readonly Anotacao[] {
  const dela = useSyncExternalStore(anotacoes.ouvir, () => daPagina(anotacoes, numero));
  const sessao = sessaoDe({ pdf });
  // O trecho que o cartão segura e que ainda não está na loja também aparece.
  const aberta = useSyncExternalStore(sessao.ouvir, () => sessao.ler().aberta);
  const solta = aberta.filter((a) => a.pagina === numero && !dela.some((x) => x.id === a.id));
  return solta.length ? [...dela, ...solta] : dela;
}

/** As que a pessoa escolheu, tem sob o mouse ou está comentando. Com uma parte do trecho, acendem todas. */
export function usarAcesas(leitura: Leitura, numero: number): ReadonlySet<string> {
  const foco = focoDe(leitura);
  const qual = () => {
    const { escolhida, olhada, escrevendo } = foco.ler();
    const ids = new Set([escolhida, olhada, escrevendo?.id].filter((x) => x != null));
    return [...ids].flatMap((id) => partesDe(leitura, id).filter((a) => a.pagina === numero).map((a) => a.id)).join("\n");
  };
  const acesas = useSyncExternalStore(foco.ouvir, qual);
  return new Set(acesas ? acesas.split("\n") : []);
}

export const quadrosDe = (a: Anotacao): readonly Quadro[] => ("quadros" in a ? a.quadros : "quadro" in a ? [a.quadro] : []);

/** O lado de um balão de nota, em pontos, e o vão até a beirada: os mesmos da oficina (src-tauri/caixas/oficina). */
const BALAO = 20;
const MARGEM = 8;

/** Onde fica a nota que ainda não está no arquivo: no alto da página, à esquerda, uma ao lado da outra. */
export function lugarDaNota(pagina: Pagina, qual: number): Quadro {
  const ultimo = tamanhoNaTela({ ...pagina, unidade: 1 }, 1).largura - BALAO;
  const x = Math.min(MARGEM + qual * (BALAO + 4), Math.max(0, ultimo));
  return quadroNaPagina({ ...pagina, unidade: 1 }, 1, { x, y: MARGEM }, { x: x + BALAO, y: MARGEM + BALAO });
}
