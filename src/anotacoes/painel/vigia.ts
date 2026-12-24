// O que está perto da vista na lista. Só isso é montado: com 2.000 anotações, o painel abre como se tivesse vinte.
import { createContext, useContext, useEffect, useState, type RefObject } from "react";

/** Quantos pixels antes de aparecer. */
const ANTES = "800px 0px";

export class Vigia {
  readonly #avisos = new WeakMap<Element, (perto: boolean) => void>();
  #observador: IntersectionObserver | null = null;

  ligar(lista: Element): () => void {
    this.#observador = new IntersectionObserver((vistos) => vistos.forEach((v) => this.#avisos.get(v.target)?.(v.isIntersecting)), { root: lista, rootMargin: ANTES });
    for (const el of this.#antesDeLigar.splice(0)) this.#observador.observe(el);
    return () => {
      this.#observador?.disconnect();
      this.#observador = null;
    };
  }

  /** Os filhos se montam antes da lista. */
  readonly #antesDeLigar: Element[] = [];

  olhar(el: Element, aviso: (perto: boolean) => void): () => void {
    this.#avisos.set(el, aviso);
    if (this.#observador) this.#observador.observe(el);
    else this.#antesDeLigar.push(el);
    return () => {
      this.#avisos.delete(el);
      this.#observador?.unobserve(el);
    };
  }
}

export const DaLista = createContext<Vigia | null>(null);

/** Se a peça está perto da vista. Sem quem vigie (nos testes), tudo está. */
export function usarPerto(peca: RefObject<Element | null>, comeca = false): boolean {
  const vigia = useContext(DaLista);
  const [perto, setPerto] = useState(comeca || !vigia);
  useEffect(() => (vigia ? vigia.olhar(peca.current!, setPerto) : undefined), [vigia, peca]);
  return perto;
}
