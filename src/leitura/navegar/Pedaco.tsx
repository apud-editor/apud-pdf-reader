import { useEffect, useRef, useState } from "react";
import { ErroDaPagina, type Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { PIXELS_POR_PONTO, quadroNaTela } from "../medidas.ts";
import type { Recorte } from "./recorte.ts";
import css from "./Links.module.css";

/** Um pedaço de página, desenhado de verdade na largura dada. O que é estreito não cresce mais que isto do tamanho real. */
const MAIOR = 1.15 * PIXELS_POR_PONTO;

export function Pedaco({ leitura, recorte, largura, nome }: { leitura: Leitura; recorte: Recorte; largura: number; nome: string }) {
  const { pdf } = leitura;
  const lugar = useRef<HTMLSpanElement>(null);
  const [pagina, setPagina] = useState<Pagina | null>(null);

  useEffect(() => {
    let vale = true;
    pdf.pagina(recorte.pagina).then((p) => vale && setPagina(p), () => {});
    return () => void (vale = false);
  }, [pdf, recorte]);

  const real = pagina && quadroNaTela(pagina, 1, recorte.quadro);
  const escala = real && largura > 0 ? Math.min(MAIOR, largura / real.width) : 0;

  useEffect(() => {
    if (!escala) return;
    const tela = document.createElement("canvas");
    const parar = new AbortController();
    pdf.desenhar(recorte.pagina, tela, escala * (devicePixelRatio || 1), parar.signal, recorte.quadro).then(
      () => !parar.signal.aborted && lugar.current?.replaceChildren(tela),
      (erro: unknown) => erro instanceof ErroDaPagina || console.error(erro),
    );
    return () => {
      parar.abort();
      tela.width = tela.height = 0;
    };
  }, [pdf, recorte, escala]);

  return <span ref={lugar} role="img" aria-label={nome} className={css.pedaco} style={real ? { width: real.width * escala, height: real.height * escala } : undefined} />;
}
