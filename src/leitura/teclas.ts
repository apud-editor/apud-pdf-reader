// O zoom pela roda do mouse e pelo teclado.
import type { Mesa } from "./mesa.ts";
import type { Ponto } from "./medidas.ts";

/** Com dois PDFs na tela, as teclas valem para o último em que a pessoa mexeu. */
let emUso: Mesa | null = null;

export function ligarOZoom(mesa: Mesa, el: HTMLElement): () => void {
  const parar = new AbortController();
  const { signal } = parar;
  const usa = () => void (emUso = mesa);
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

  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || (emUso && emUso !== mesa) || !el.clientHeight) return;
    const faz = { "+": mesa.aumentar, "=": mesa.aumentar, "-": mesa.diminuir, _: mesa.diminuir, "0": mesa.paginaInteira, "1": () => mesa.mudarZoom(1), "2": mesa.ajustarLargura }[e.key];
    if (!faz) return;
    e.preventDefault();
    faz();
  }, { signal });

  return () => {
    parar.abort();
    cancelAnimationFrame(quadro);
    if (emUso === mesa) emUso = null;
  };
}
