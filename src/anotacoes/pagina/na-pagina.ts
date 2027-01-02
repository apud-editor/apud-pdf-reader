// O QUE CADA PÁGINA MOSTRA: as anotações dela, as que estão acesas e onde ficam as que não dizem o lugar.
import { useContext, useSyncExternalStore } from "react";
import { irmas, type Anotacao, type LojaDeAnotacoes, type Nota } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { SoLer } from "../../leitura/ao-lado/so-ler.ts";
import { quadroNaPagina, tamanhoNaTela } from "../../leitura/medidas.ts";
import { conversasDe } from "../conversas.ts";
import { focoDe } from "../foco.ts";
import { partesDe, seAjusta } from "./gestos.ts";
import { sessaoDe } from "./sessao.ts";

const NENHUMA: readonly Anotacao[] = [];
/** As respostas a cada anotação de uma página, pelo id dela. A que não tem nenhuma não está aqui. */
export type Respostas = ReadonlyMap<string, readonly Nota[]>;
const SEM_RESPOSTAS: Respostas = new Map();
interface Arrumada {
  lista: readonly Anotacao[];
  porPagina: ReadonlyMap<number, readonly Anotacao[]>;
  respostas: ReadonlyMap<number, Respostas>;
}
const arrumadas = new WeakMap<LojaDeAnotacoes, Arrumada>();

/** O que cada página mostra. Enquanto nada nela muda, são sempre as mesmas listas, e a página não se redesenha. */
function arrumada(loja: LojaDeAnotacoes): Arrumada {
  const lista = loja.lista();
  const antes = arrumadas.get(loja);
  if (antes?.lista === lista) return antes;
  const conversas = conversasDe(lista);
  const porPagina = new Map<number, Anotacao[]>();
  const respostas = new Map<number, Map<string, readonly Nota[]>>();
  for (const a of conversas.comecam) {
    if (a.pagina === null) continue;
    const dela = porPagina.get(a.pagina);
    if (dela) dela.push(a);
    else porPagina.set(a.pagina, [a]);
    const ditas = conversas.doTrecho(a);
    if (!ditas.length) continue;
    const daPagina = respostas.get(a.pagina);
    if (daPagina) daPagina.set(a.id, ditas);
    else respostas.set(a.pagina, new Map([[a.id, ditas]]));
  }
  const nova: Arrumada = {
    lista,
    porPagina: new Map(
      [...porPagina].map(([n, nova]) => {
        const velha = antes?.porPagina.get(n);
        return [n, velha?.length === nova.length && velha.every((a, i) => a === nova[i]) ? velha : nova];
      }),
    ),
    respostas: new Map(
      [...respostas].map(([n, nova]) => {
        const velha = antes?.respostas.get(n);
        return [n, velha?.size === nova.size && [...nova].every(([id, r]) => velha.get(id) === r) ? velha : nova];
      }),
    ),
  };
  arrumadas.set(loja, nova);
  return nova;
}

/** As de uma página, sem as respostas: elas não têm lugar nela. */
export const daPagina = (loja: LojaDeAnotacoes, numero: number) => arrumada(loja).porPagina.get(numero) ?? NENHUMA;

export const usarRespostas = ({ anotacoes }: Leitura, numero: number): Respostas => useSyncExternalStore(anotacoes.ouvir, () => arrumada(anotacoes).respostas.get(numero) ?? SEM_RESPOSTAS);

export function usarDaPagina({ anotacoes, pdf }: Leitura, numero: number): readonly Anotacao[] {
  const dela = useSyncExternalStore(anotacoes.ouvir, () => daPagina(anotacoes, numero));
  const sessao = sessaoDe({ pdf });
  // O trecho que o cartão segura e que ainda não está na loja também aparece.
  const aberta = useSyncExternalStore(sessao.ouvir, () => sessao.ler().aberta);
  const puxada = usarPuxada({ pdf });
  const solta = aberta.filter((a) => a.pagina === numero && !dela.some((x) => x.id === a.id));
  const todas = solta.length ? [...dela, ...solta] : dela;
  if (!puxada) return todas;
  const eram = new Set(puxada.eram.map((a) => a.id));
  return [...todas.filter((a) => !eram.has(a.id)), ...puxada.partes.filter((a) => a.pagina === numero)];
}

/** O trecho que a pessoa está puxando por uma ponta. A loja só fica sabendo no fim. */
export function usarPuxada({ pdf }: Pick<Leitura, "pdf">) {
  const sessao = sessaoDe({ pdf });
  return useSyncExternalStore(sessao.ouvir, () => sessao.ler().puxada);
}

/** A que tem o cartão aberto na página: se é um trecho, as pontas dele se puxam. */
export function usarComAlcas(leitura: Leitura): string | null {
  const foco = focoDe(leitura);
  const soLer = useContext(SoLer);
  const aberta = useSyncExternalStore(foco.ouvir, () => {
    const { escrevendo } = foco.ler();
    return escrevendo?.onde === "pagina" ? escrevendo.id : null;
  });
  return soLer ? null : aberta;
}

/** Se `a` é parte do trecho que as alças ajustam. */
export function temAlcas(leitura: Leitura, comAlcas: string | null, a: Anotacao): boolean {
  if (comAlcas === null || !seAjusta(a)) return false;
  return !!sessaoDe(leitura).ler().puxada?.partes.some((p) => p === a) || partesDe(leitura, comAlcas).some((p) => p.id === a.id);
}

/** As partes do trecho de que `a` faz parte, como se veem agora. */
export function partesNaTela({ pdf, anotacoes }: Pick<Leitura, "pdf" | "anotacoes">, a: Anotacao): readonly Anotacao[] {
  const { puxada } = sessaoDe({ pdf }).ler();
  return puxada?.partes.includes(a) ? puxada.partes : irmas(anotacoes.lista(), a);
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
  const puxada = usarPuxada(leitura);
  return new Set([...(acesas ? acesas.split("\n") : []), ...(puxada?.partes.map((a) => a.id) ?? [])]);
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
