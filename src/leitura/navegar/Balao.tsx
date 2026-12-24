import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usarCamada } from "../../pecas/Camada.tsx";
import { posicionar } from "../../pecas/posicao.ts";
import { focaveis } from "../../pecas/teclado.ts";
import { folhasPertoDe } from "./folhas.ts";
import css from "./Links.module.css";

interface Props {
  nome: string;
  ancora: HTMLElement;
  /** O mouse está em cima: ele não some. */
  aoEntrar: () => void;
  aoSair: () => void;
  aoFechar: () => void;
  /** O foco vai logo para o primeiro botão. */
  comFoco?: boolean;
  children: ReactNode;
}

/** O começo do balão fica um pouco à esquerda do link, como no desenho. */
const RECUO = 24;

/**
 * O que aparece perto de um link quando o mouse para nele ou o foco chega. Não rouba o foco: quem está no teclado entra
 * nele com o Tab e sai com o Esc ou com outro Tab, que segue para o link seguinte.
 */
export function Balao({ nome, ancora, aoEntrar, aoSair, aoFechar, comFoco, children }: Props) {
  const peca = useRef<HTMLDivElement>(null);
  const camada = usarCamada();

  useLayoutEffect(() => {
    const p = peca.current!;
    const poe = () => {
      // Dentro da área das folhas: por cima da barra ele esconderia os botões.
      const r = (folhasPertoDe(ancora) ?? document.documentElement).getBoundingClientRect();
      const a = ancora.getBoundingClientRect();
      const de = { left: a.left - RECUO - r.left, right: a.right - r.left, top: a.top - r.top, bottom: a.bottom - r.top };
      const onde = posicionar(de, { width: p.offsetWidth, height: p.offsetHeight }, r, { lado: "cima", vao: 6 });
      p.style.left = `${Math.round(onde.left + r.left)}px`;
      p.style.top = `${Math.round(onde.top + r.top)}px`;
    };
    poe();
    const mede = new ResizeObserver(poe);
    mede.observe(p);
    return () => mede.disconnect();
  }, [ancora]);

  useLayoutEffect(() => {
    if (comFoco) focaveis(peca.current!)[0]?.focus({ preventScroll: true });
  }, [comFoco]);

  const tecla = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      ancora.focus({ preventScroll: true });
      aoFechar();
    } else if (e.key === "Tab") {
      const todos = focaveis(peca.current!);
      if (document.activeElement !== (e.shiftKey ? todos[0] : todos.at(-1))) return;
      // De volta ao link. Para a frente, o próprio Tab segue dele para o próximo.
      if (e.shiftKey) e.preventDefault();
      ancora.focus({ preventScroll: true });
      aoFechar();
    }
  };

  return createPortal(
    <div
      ref={peca}
      role="group"
      aria-label={nome}
      // Um clique numa parte sem botão não tira o foco daqui de dentro.
      tabIndex={-1}
      data-balao=""
      className={css.balao}
      onPointerEnter={aoEntrar}
      onPointerLeave={aoSair}
      onFocus={aoEntrar}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && aoFechar()}
      onKeyDown={tecla}
    >
      {children}
    </div>,
    camada,
  );
}
