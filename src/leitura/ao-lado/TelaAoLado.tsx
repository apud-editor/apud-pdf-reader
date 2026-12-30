// A TELA "DOIS PDFs LADO A LADO" (Ler 13), por cima da leitura da aba, que fica embaixo como estava. Aqui ficam o alto, os
// dois lugares e o divisor; o que vai em cada lugar quem põe é a aba daquele PDF (Lado.tsx).
import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { AbaDePdf } from "../../moldura/abas.ts";
import { BotaoDeBarra, FioEmPe } from "../../pecas/Botao.tsx";
import { Camada, usarCamada } from "../../pecas/Camada.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { comparacoes, escolhendo, porLugar, verUmSo, type Comparacao } from "./comparando.ts";
import { EscolherOutro } from "./EscolherOutro.tsx";
import { PainelDasMudancas } from "./PainelDasMudancas.tsx";
import css from "./AoLado.module.css";

/** Tudo do lado a lado que mora na aba de um PDF: a janela de escolher o outro, e a tela, quando ela está comparando. */
export function AoLadoDaAba({ aba }: { aba: AbaDePdf }) {
  const c = usarLoja(comparacoes).find((x) => x.aba === aba.id);
  const pedido = usarLoja(escolhendo);
  return (
    <>
      {pedido?.id === aba.id && <EscolherOutro aba={aba} />}
      {c && <Tela c={c} />}
    </>
  );
}

/** Nenhum lado fica menor que isto, em parte da largura. */
const MENOR = 0.25;
/** Quanto a seta do teclado anda o divisor. */
const PASSO = 0.02;
const entre = (v: number) => Math.min(1 - MENOR, Math.max(MENOR, v));

function Tela({ c }: { c: Comparacao }) {
  const camada = usarCamada();
  const tela = useRef<HTMLElement>(null);
  const meio = useRef<HTMLDivElement>(null);
  const juntos = usarLoja(c.juntos.ligado);
  const divisor = usarLoja(c.divisor);

  // O que ficou embaixo não recebe foco nem clique, e continua no lugar exato. O PDF desta aba pode ainda estar abrindo, e
  // a tela dele chega depois. Uma janela que pergunta algo (tem o véu dela) fica por cima, e se usa.
  useLayoutEffect(() => {
    const veu = tela.current!.closest("[data-veu]")!;
    const atras = new Set<Element>();
    const cobrir = (pecas: Iterable<Element>, comVeu: boolean) => {
      for (const x of pecas) {
        if (x === veu || x.hasAttribute("inert") || (!comVeu && x.hasAttribute("data-veu"))) continue;
        x.setAttribute("inert", "");
        atras.add(x);
      }
    };
    cobrir(camada.children, true);
    const olho = new MutationObserver(() => cobrir(camada.children, false));
    olho.observe(camada, { childList: true });
    return () => {
      olho.disconnect();
      for (const x of atras) x.removeAttribute("inert");
    };
  }, [camada]);

  const lugarA = useCallback((el: HTMLElement | null) => porLugar(c.aba, 0, el), [c.aba]);
  const lugarB = useCallback((el: HTMLElement | null) => porLugar(c.aba, 1, el), [c.aba]);

  const puxar = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const alvo = e.currentTarget;
    alvo.focus({ preventScroll: true });
    alvo.setPointerCapture(e.pointerId);
  };
  const arrastar = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = meio.current!.getBoundingClientRect();
    if (r.width) c.divisor.mudar(() => entre((e.clientX - r.left) / r.width));
  };
  const tecla = (e: KeyboardEvent) => {
    const para = e.key === "ArrowLeft" ? divisor - PASSO : e.key === "ArrowRight" ? divisor + PASSO : e.key === "Home" ? MENOR : e.key === "End" ? 1 - MENOR : null;
    if (para === null || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    c.divisor.mudar(() => entre(para));
  };

  return createPortal(
    <Camada data-veu="" className={css.veu}>
      <main ref={tela} className={css.tela}>
        <div className={css.alto}>
          <BotaoDeBarra nome="Ver um só" icone="seta-esquerda" onClick={() => verUmSo(c.aba)} />
          <FioEmPe />
          <h1 className={css.titulo}>Dois PDFs lado a lado</h1>
          <CaixaDeMarcar nome="Rolar juntos" marcada={juntos} aoMudar={(v) => c.juntos.mudar(v)} />
        </div>
        <div className={css.meio}>
          <div ref={meio} className={css.dois}>
            <div ref={lugarA} className={css.lado} style={{ flexGrow: divisor }} />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Largura dos dois lados"
              aria-valuenow={Math.round(divisor * 100)}
              aria-valuemin={MENOR * 100}
              aria-valuemax={(1 - MENOR) * 100}
              tabIndex={0}
              className={css.divisor}
              onPointerDown={puxar}
              onPointerMove={arrastar}
              onKeyDown={tecla}
            />
            <div ref={lugarB} className={css.lado} style={{ flexGrow: 1 - divisor }} />
          </div>
          {c.mudancas && <PainelDasMudancas mudancas={c.mudancas} />}
        </div>
      </main>
    </Camada>,
    camada,
  );
}
