// O PÉ DA LEITURA: o aviso do programa e o "Voltar para a p. N" ficam no meio da janela; os recados, à direita das folhas.
// Com os painéis abertos, ou numa janela estreita, eles se encontram. Aí um sobe, e nenhum cobre o outro: o aviso fica
// embaixo, os recados em cima dele e a volta em cima dos dois.
import { useEffect, useLayoutEffect } from "react";
import { usarAvisoNaTela } from "../pecas/Aviso.tsx";
import { usarCamada } from "../pecas/Camada.tsx";

const FOLGA = 8;

function seEncontram(a: HTMLElement, b: HTMLElement) {
  const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
  return p.width > 0 && q.width > 0 && p.left < q.right + FOLGA && q.left < p.right + FOLGA;
}

/** Quanto se sobe para ficar em cima de uma peça que já subiu `dela`. */
const emCimaDe = (peca: HTMLElement, dela = 0) => dela + peca.offsetHeight + FOLGA;

function arrumar(camada: HTMLElement) {
  const aviso = document.querySelector<HTMLElement>("[data-aviso]");
  const recados = camada.querySelector<HTMLElement>("[data-recados]");
  const volta = camada.querySelector<HTMLElement>("[data-volta]");
  const dosRecados = recados && aviso && seEncontram(recados, aviso) ? emCimaDe(aviso) : 0;
  recados?.style.setProperty("--sobe", `${dosRecados}px`);
  const daVolta = Math.max(aviso ? emCimaDe(aviso) : 0, volta && recados && seEncontram(volta, recados) ? emCimaDe(recados, dosRecados) : 0);
  volta?.parentElement!.style.setProperty("--sobe", `${daVolta}px`);
}

/** Para quem mora no pé da leitura: arruma-o a cada desenho, e quando a janela ou um painel muda a largura. */
export function usarPeDaLeitura() {
  const camada = usarCamada();
  // Um aviso que chega, muda ou sai refaz o pé.
  usarAvisoNaTela();
  useLayoutEffect(() => arrumar(camada));
  useEffect(() => {
    const folhas = camada.querySelector("[data-recados]")?.parentElement;
    const observador = new ResizeObserver(() => arrumar(camada));
    for (const e of [camada, folhas]) if (e) observador.observe(e);
    return () => observador.disconnect();
  }, [camada]);
}
