import { useEffect, useRef, useState } from "react";
import type { Area } from "../../contratos/anotacoes.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { PIXELS_POR_PONTO, quadroNaTela } from "../../leitura/medidas.ts";
import { Icone } from "../../pecas/icones.tsx";
import type { DaPagina } from "./ordem.ts";
import { usarPerto } from "./vigia.ts";
import css from "./Painel.module.css";

/** O tamanho da miniatura do protótipo. Uma área pequena não cresce além do tamanho que tem no papel. */
const CABE = { largura: 200, altura: 108 };

/** Uma de cada vez: a página que a pessoa lê passa na frente das miniaturas. */
const filas = new WeakMap<PdfAberto, Promise<void>>();
function naFila(pdf: PdfAberto, faz: () => Promise<void>): Promise<void> {
  const vez = (filas.get(pdf) ?? Promise.resolve()).then(faz);
  filas.set(pdf, vez.catch(() => {}));
  return vez;
}

/** O pedaço da página, desenhado do próprio PDF. Longe da vista, a imagem sai da memória. */
export function Miniatura({ pdf, area, da }: { pdf: PdfAberto; area: Area; da: DaPagina | null }) {
  const lugar = useRef<HTMLSpanElement>(null);
  const perto = usarPerto(lugar);
  const [falhou, setFalhou] = useState(false);
  const { x1, y1, x2, y2 } = area.quadro;
  const caixa = da && quadroNaTela(da.pagina, 1, area.quadro);
  const escala = caixa ? Math.min(CABE.largura / caixa.width, CABE.altura / caixa.height, PIXELS_POR_PONTO) : 0;

  useEffect(() => {
    if (!perto || !escala) return;
    const onde = lugar.current!;
    const parar = new AbortController();
    const tela = document.createElement("canvas");
    naFila(pdf, async () => {
      if (parar.signal.aborted) return;
      await pdf.desenhar(area.pagina, tela, escala * (devicePixelRatio || 1), parar.signal, { x1, y1, x2, y2 });
      if (!parar.signal.aborted) onde.replaceChildren(tela);
    }).catch(() => !parar.signal.aborted && setFalhou(true));
    return () => {
      parar.abort();
      onde.replaceChildren();
      tela.width = tela.height = 0;
    };
  }, [pdf, perto, escala, area.pagina, x1, y1, x2, y2]);

  if (falhou)
    return (
      <span className={css.semFigura}>
        <Icone nome="selecionar-area" tamanho={18} />
        Área da página
      </span>
    );
  const tamanho = caixa ? { width: Math.max(24, caixa.width * escala), height: Math.max(16, caixa.height * escala) } : { width: CABE.largura, height: CABE.altura };
  return <span ref={lugar} className={css.miniatura} style={tamanho} />;
}
