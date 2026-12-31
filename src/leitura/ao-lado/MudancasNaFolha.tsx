// O QUE MUDOU, NA PÁGINA: riscado no antigo, sublinhado no novo. A cor ajuda, mas quem diz é o traço. Só no lado a lado
// de quem pediu para comparar; em qualquer outra folha, esta camada não mostra nada.
import { createContext, useContext, useLayoutEffect, useRef } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { quadroNaTela } from "../medidas.ts";
import type { Qual } from "./juntos.ts";
import type { Mudancas } from "./mudancas.ts";
import css from "./Mudancas.module.css";

export const NaComparacao = createContext<{ mudancas: Mudancas; qual: Qual } | null>(null);

interface Props {
  pagina: Pagina;
  escala: number;
}

export function MudancasNaFolha(props: Props) {
  const deste = useContext(NaComparacao);
  return deste && deste.mudancas.naPagina(deste.qual, props.pagina.numero).length > 0 ? <DaPagina {...deste} {...props} /> : null;
}

function DaPagina({ mudancas, qual, pagina, escala }: Props & { mudancas: Mudancas; qual: Qual }) {
  const atual = usarLoja(mudancas.atual);
  const camada = useRef<HTMLDivElement>(null);

  // A mesa vai até a altura sozinha. Numa folha mais larga que o lado, falta ir para o lado.
  useLayoutEffect(() => {
    const [marca, janela] = [camada.current!.querySelector("[data-atual]"), camada.current!.closest<HTMLElement>("[data-foco]")];
    if (!marca || !janela) return;
    const [m, j] = [marca.getBoundingClientRect(), janela.getBoundingClientRect()];
    if (m.left < j.left || m.right > j.right) janela.scrollLeft += m.left - j.left - Math.max(12, (j.width - m.width) / 2);
  }, [atual]);

  return (
    <div ref={camada} className={css.marcas} aria-hidden="true">
      {mudancas.naPagina(qual, pagina.numero).map(({ quadro, i, jeito }, k) => (
        <i key={k} data-jeito={jeito} data-atual={i === atual || undefined} style={quadroNaTela(pagina, escala, quadro)} />
      ))}
    </div>
  );
}
