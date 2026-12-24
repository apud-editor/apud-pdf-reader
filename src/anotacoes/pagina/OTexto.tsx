import { useLayoutEffect, useRef } from "react";
import type { Caixa } from "../../leitura/medidas.ts";
import css from "./OTexto.module.css";

/** Os mesmos da oficina, em pontos (src-tauri/caixas/oficina/src/aparencia.rs). */
const LETRA = 14;
const MENOR = 4;

/**
 * O que a pessoa escreveu na página, quando já não é o que está na imagem dela. A letra diminui até caber no quadro,
 * como no arquivo. Escrever na página é da parte 3c.
 */
export function OTexto({ texto, caixa, escala }: { texto: string; caixa: Caixa; escala: number }) {
  const peca = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const p = peca.current!;
    let letra = LETRA;
    do p.style.fontSize = `${letra * escala}px`;
    while ((p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1) && (letra -= 0.5) > MENOR);
  }, [texto, caixa.width, caixa.height, escala]);
  return (
    <span ref={peca} className={css.texto} style={{ ...caixa, padding: `0 ${2 * escala}px` }}>
      {texto}
    </span>
  );
}
