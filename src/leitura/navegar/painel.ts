// O que o painel "Páginas e sumário" lembra de cada PDF aberto, e o jeito de ele acompanhar a leitura.
import { useEffect, useRef, type RefObject } from "react";
import type { ItemDoSumario, PdfAberto } from "../../contratos/pdf.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import { quieto } from "./folhas.ts";

export type AbaDoPainel = "paginas" | "sumario";

export interface DoPainel {
  /** A última que a pessoa usou neste PDF. Nula: ainda não escolheu. */
  aba: AbaDoPainel | null;
  /** Nulo enquanto não chegou. */
  sumario: readonly ItemDoSumario[] | null;
  /** Os itens abertos do sumário, pelo caminho deles. Nulo: como ele começa. */
  abertos: ReadonlySet<string> | null;
}

const lojas = new WeakMap<PdfAberto, Loja<DoPainel>>();

/** O sumário só é lido quando o painel abre pela primeira vez. */
export function painelDe(pdf: PdfAberto): Loja<DoPainel> {
  let loja = lojas.get(pdf);
  if (!loja) {
    const nova = criarLoja<DoPainel>({ aba: null, sumario: null, abertos: null });
    lojas.set(pdf, (loja = nova));
    pdf.sumario().then(
      (sumario) => nova.mudar((p) => ({ ...p, sumario })),
      (erro: unknown) => {
        console.warn(erro);
        nova.mudar((p) => ({ ...p, sumario: [] }));
      },
    );
  }
  return loja;
}

/** Sem escolha, o sumário, quando o PDF tem um. */
export const abaDe = ({ aba, sumario }: DoPainel): AbaDoPainel | null => aba ?? (sumario === null ? null : sumario.length ? "sumario" : "paginas");

/** Põe à vista um pedaço da lista. O que já está inteiro à vista não se mexe. */
export function trazer(lista: HTMLElement, topo: number, altura: number, jeito: "perto" | "meio" | "ja-no-meio") {
  const [de, janela] = [lista.scrollTop, lista.clientHeight];
  if (topo >= de && topo + altura <= de + janela) return;
  const para = jeito === "perto" ? (topo < de ? topo : topo + altura - janela) : topo - (janela - altura) / 2;
  const manso = jeito === "meio" && !quieto() && Math.abs(para - de) < 2 * janela;
  if (manso) lista.scrollTo({ top: para, behavior: "smooth" });
  else lista.scrollTop = para;
}

const PAUSA = 160;

/**
 * O painel acompanha a leitura: quando `oque` muda, o atual vem para a vista. Com o mouse em cima ou o foco dentro, a
 * pessoa está procurando algo ali, e a lista não foge dela. Na primeira vez, vai direto.
 */
export function usarAcompanhar(lista: RefObject<HTMLElement | null>, oque: unknown, onde: () => { topo: number; altura: number } | null) {
  const agora = useRef(onde);
  useEffect(() => void (agora.current = onde));
  const primeira = useRef(true);
  useEffect(() => {
    const vai = (jeito: "meio" | "ja-no-meio") => {
      const alvo = agora.current();
      if (lista.current && alvo) trazer(lista.current, alvo.topo, alvo.altura, jeito);
    };
    if (primeira.current) {
      primeira.current = false;
      vai("ja-no-meio");
      return;
    }
    const relogio = setTimeout(() => {
      const el = lista.current;
      if (el && !el.matches(":hover") && !el.contains(document.activeElement)) vai("meio");
    }, PAUSA);
    return () => clearTimeout(relogio);
  }, [lista, oque]);
}
