import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usarCamada } from "./Camada.tsx";
import { posicionar, type Lado } from "./posicao.ts";
import css from "./Dica.module.css";

interface OQueDizer {
  nome: string;
  atalho?: string;
  lado?: Lado;
  /** Uma última pergunta, feita na hora de mostrar. Serve para "só quando o nome está cortado". */
  quando?: (dono: HTMLElement) => boolean;
}

/**
 * A dica do mouse: o nome e o atalho, meio segundo depois, com o mouse ou com o foco do teclado. Devolve o que espalhar
 * no elemento e a dica para pôr ao lado dele. Não aparece em botão ligado, para não cobrir o que ele abriu.
 */
export function usarDica(dizer: OQueDizer | null): {
  dono: {
    onPointerEnter: (e: PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
    onPointerDown: () => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
  };
  dica: ReactNode;
} {
  const [sobre, setSobre] = useState<HTMLElement | null>(null);
  const relogio = useRef<number>(undefined);
  const quando = useRef(dizer?.quando);
  useEffect(() => {
    quando.current = dizer?.quando;
  });

  const some = useCallback(() => {
    clearTimeout(relogio.current);
    setSobre(null);
  }, []);
  useEffect(() => some, [some]);

  const mostra = (dono: HTMLElement) => {
    clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => {
      const ligado = dono.matches('[aria-pressed="true"], [aria-expanded="true"]');
      if (dono.isConnected && !ligado && (quando.current?.(dono) ?? true)) setSobre(dono);
    }, 500);
  };

  return {
    dono: {
      onPointerEnter: (e) => e.pointerType !== "touch" && mostra(e.currentTarget),
      onPointerLeave: some,
      onPointerDown: some,
      onFocus: (e) => e.currentTarget.matches(":focus-visible") && mostra(e.currentTarget),
      onBlur: some,
    },
    dica: sobre && dizer ? <Balao sobre={sobre} {...dizer} aoSumir={some} /> : null,
  };
}

function Balao({ sobre, nome, atalho, lado = "baixo", aoSumir }: OQueDizer & { sobre: HTMLElement; aoSumir: () => void }) {
  const peca = useRef<HTMLSpanElement>(null);
  const camada = usarCamada();
  const [onde, setOnde] = useState<{ left: number; top: number }>();

  useLayoutEffect(() => {
    const { left, top } = posicionar(
      sobre.getBoundingClientRect(),
      peca.current!.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
      { lado, alinhar: "centro", vao: 8 },
    );
    setOnde({ left, top });
  }, [sobre, lado, nome]);

  useEffect(() => {
    // Qualquer tecla tira a dica da frente; o Esc, inclusive, sem fechar mais nada.
    const tecla = () => aoSumir();
    window.addEventListener("keydown", tecla, true);
    window.addEventListener("blur", tecla);
    return () => {
      window.removeEventListener("keydown", tecla, true);
      window.removeEventListener("blur", tecla);
    };
  }, [aoSumir]);

  // Escondida do leitor de tela: ela repete o nome que o botão já tem.
  return createPortal(
    <span ref={peca} className={css.dica} style={onde ?? { left: 0, top: 0, visibility: "hidden" }} aria-hidden="true">
      {nome}
      {atalho && <span className={css.atalho}>{atalho}</span>}
    </span>,
    camada,
  );
}
