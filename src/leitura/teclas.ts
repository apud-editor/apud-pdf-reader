// O zoom pela roda do mouse e pelo teclado.
import { usarAtalhos } from "../pecas/teclado.ts";
import type { Mesa } from "./mesa.ts";
import type { Ponto } from "./medidas.ts";

/** As folhas ou o "Só o texto", em que o zoom é o tamanho da letra. */
type ComZoom = Pick<Mesa, "vista" | "mudarZoom" | "aumentar" | "diminuir" | "paginaInteira">;

/** Com dois PDFs na tela, as teclas valem para o último em que a pessoa mexeu. */
let emUso: { mesa: ComZoom; el: HTMLElement } | null = null;

export function ligarARoda(mesa: ComZoom, el: HTMLElement): () => void {
  const parar = new AbortController();
  const { signal } = parar;
  const usa = () => void (emUso = { mesa, el });
  usa();
  el.addEventListener("pointerenter", usa, { signal });
  el.addEventListener("focusin", usa, { signal });

  let fator = 1;
  let ponto: Ponto = { x: 0, y: 0 };
  let quadro = 0;
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    // Um dente da roda muda perto de 10%. A pinça do touchpad chega como roda também, em passos bem menores.
    const passo = e.deltaMode ? e.deltaY * 0.035 : Math.abs(e.deltaY) < 40 ? e.deltaY * 0.01 : e.deltaY * 0.001;
    fator *= Math.exp(-Math.max(-0.25, Math.min(0.25, passo)));
    const r = el.getBoundingClientRect();
    ponto = { x: e.clientX - r.left, y: e.clientY - r.top };
    // Vários eventos podem chegar no mesmo quadro: muda-se uma vez só.
    quadro ||= requestAnimationFrame(() => {
      quadro = 0;
      mesa.mudarZoom(mesa.vista().zoom * fator, ponto);
      fator = 1;
    });
  }, { signal, passive: false });

  return () => {
    parar.abort();
    cancelAnimationFrame(quadro);
    if (emUso?.mesa === mesa) emUso = null;
  };
}

export function usarZoomPeloTeclado(mesa: ComZoom) {
  const seForAqui = (faz: () => void) => () => {
    const outra = emUso && emUso.mesa !== mesa && !emUso.el.closest("[inert]");
    return outra ? false : faz();
  };
  const [mais, menos] = [seForAqui(mesa.aumentar), seForAqui(mesa.diminuir)];
  usarAtalhos({ "Ctrl++": mais, "Ctrl+=": mais, "Ctrl+-": menos, "Ctrl+_": menos, "Ctrl+0": seForAqui(mesa.paginaInteira) });
}
