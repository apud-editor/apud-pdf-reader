// A LISTA ACOMPANHA A LEITURA: quando a pessoa vira a página, o painel mostra as anotações dela. Menos com o mouse na
// lista, com a pessoa escrevendo ou logo depois de um clique, que já pôs a lista onde ela queria.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { useVista } from "../../leitura/comandos.ts";
import { focoDe } from "../foco.ts";
import { rascunhoDe } from "./rascunho.ts";

/** Quem passa depressa por várias páginas não arrasta a lista por todas elas. */
const ESPERA = 220;
const DEPOIS_DO_CLIQUE = 1500;

const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Rola manso se é perto. Longe, pula, e confere depois: o que há no caminho ainda não tinha a altura certa. */
export function rolar(lista: HTMLElement, alvo: () => number, manso: boolean) {
  const longe = Math.abs(alvo() - lista.scrollTop) > 2 * lista.clientHeight;
  if (manso && !longe && !quieto()) return lista.scrollTo({ top: alvo(), behavior: "smooth" });
  lista.scrollTop = alvo();
  requestAnimationFrame(() => requestAnimationFrame(() => void (lista.scrollTop = alvo())));
}

/** Onde a lista deve ficar para esta página: na parte dela ou, sem anotações nela, na próxima que tem. */
export function parteDa(lista: HTMLElement, pagina: number): HTMLElement | null {
  const partes = [...lista.querySelectorAll<HTMLElement>("[data-pagina-da-lista]")];
  const numero = (p: HTMLElement) => Number(p.dataset.paginaDaLista);
  const achada = partes.find((p) => numero(p) >= pagina) ?? partes.at(-1) ?? null;
  // Antes da primeira página anotada, o que vale ver é o começo: "Sobre o PDF".
  const primeira = partes.find((p) => numero(p) > 0);
  return achada === primeira && achada && numero(achada) > pagina ? partes[0]! : achada;
}

export function usarAcompanhar(leitura: Leitura, lista: RefObject<HTMLElement | null>) {
  const pagina = useVista(leitura, (v) => v.pagina);
  const parada = useRef(0);
  const comeco = useRef(pagina);
  const ultima = useRef(pagina);

  useLayoutEffect(() => {
    const l = lista.current!;
    const parte = parteDa(l, comeco.current);
    if (parte && focoDe(leitura).ler().escolhida === null) rolar(l, () => parte.offsetTop, false);
  }, [leitura, lista]);

  useEffect(() => {
    if (ultima.current === pagina) return;
    ultima.current = pagina;
    const relogio = setTimeout(() => {
      const l = lista.current;
      const escrevendo = focoDe(leitura).ler().escrevendo !== null || rascunhoDe(leitura).ler().aberto;
      if (!l || escrevendo || l.matches(":hover") || Date.now() < parada.current) return;
      const parte = parteDa(l, pagina);
      if (parte) rolar(l, () => parte.offsetTop, true);
    }, ESPERA);
    return () => clearTimeout(relogio);
  }, [leitura, lista, pagina]);

  return { pagina, parar: () => void (parada.current = Date.now() + DEPOIS_DO_CLIQUE) };
}
