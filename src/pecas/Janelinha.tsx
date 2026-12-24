import { useCallback, useEffect, useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { usarCamada } from "./Camada.tsx";
import { posicionar, type Lado } from "./posicao.ts";
import { focaveis } from "./teclado.ts";
import css from "./Janelinha.module.css";

interface Props extends ComponentProps<"div"> {
  /** O botão que a abriu: ela fica ao lado dele, e o foco volta para ele. */
  ancora: HTMLElement;
  aoFechar: () => void;
  lado?: Lado;
  alinhar?: "inicio" | "centro" | "fim";
  /** Aberta de dentro de outra (um submenu): fica no mesmo lugar do documento em vez de ir para a camada. */
  dentro?: boolean;
  aoPosicionar?: () => void;
  /** Quem recebe o foco de volta, quando não é a própria âncora. */
  devolver?: RefObject<HTMLElement | null>;
}

/**
 * O que abre de um botão e não é uma lista de ações: as cores do grifo, a busca, "Aa". (Para ações, use Menu.)
 * Fecha com Esc, com um clique fora e quando o Tab passa da última peça. Quem a abre põe o foco dentro com `autoFocus`
 * ou deixa que ela ponha no primeiro campo ou botão.
 */
export function Janelinha({
  ancora,
  aoFechar,
  lado = "baixo",
  alinhar = "inicio",
  dentro = false,
  aoPosicionar,
  devolver,
  className = "",
  onKeyDown,
  children,
  ...resto
}: Props) {
  const peca = useRef<HTMLDivElement>(null);
  const cliqueDentro = useRef(false);
  const camada = usarCamada();
  const fecha = useRef(aoFechar);
  const posicionou = useRef(aoPosicionar);
  useEffect(() => {
    fecha.current = aoFechar;
    posicionou.current = aoPosicionar;
  });

  const poeNoLugar = useCallback(() => {
    const p = peca.current;
    if (!p) return;
    const onde = posicionar(
      ancora.getBoundingClientRect(),
      // offsetWidth e não a caixa desenhada: a animação de abrir não entra na conta.
      { width: p.offsetWidth, height: p.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      { lado, alinhar, vao: 8 },
    );
    p.style.left = `${onde.left}px`;
    p.style.top = `${onde.top}px`;
    posicionou.current?.();
  }, [ancora, lado, alinhar]);

  useLayoutEffect(() => {
    poeNoLugar();
    const mede = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(poeNoLugar);
    mede?.observe(peca.current!);
    window.addEventListener("resize", poeNoLugar);
    window.addEventListener("scroll", poeNoLugar, true);
    return () => {
      mede?.disconnect();
      window.removeEventListener("resize", poeNoLugar);
      window.removeEventListener("scroll", poeNoLugar, true);
    };
  }, [poeNoLugar]);

  useLayoutEffect(() => {
    const p = peca.current!;
    if (!p.contains(document.activeElement)) (focaveis(p)[0] ?? p).focus({ preventScroll: true });
    return () => {
      if (p.contains(document.activeElement)) (devolver?.current ?? ancora).focus({ preventScroll: true });
    };
  }, [ancora, devolver]);

  useEffect(() => {
    // O React avisa dos cliques também nas peças abertas de dentro desta, que moram noutro ponto do documento.
    const clique = (e: PointerEvent) => {
      const foi = cliqueDentro.current;
      cliqueDentro.current = false;
      if (!foi && !(e.target instanceof Node && ancora.contains(e.target))) fecha.current();
    };
    document.addEventListener("pointerdown", clique);
    return () => document.removeEventListener("pointerdown", clique);
  }, [ancora]);

  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.isPropagationStopped()) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      aoFechar();
    } else if (e.key === "Tab") {
      const todos = focaveis(peca.current!);
      if (document.activeElement !== (e.shiftKey ? todos[0] : todos.at(-1)) && todos.length) return;
      e.preventDefault();
      aoFechar();
    }
  };

  const corpo = (
    <div
      {...resto}
      ref={peca}
      // Um menu dentro do outro: quem recebe o foco é a lista, e nada pode ficar entre as duas para o leitor de tela.
      tabIndex={dentro ? undefined : -1}
      className={`${css.janelinha} ${className}`}
      onPointerDownCapture={() => (cliqueDentro.current = true)}
      onKeyDown={tecla}
    >
      {children}
    </div>
  );
  return dentro ? corpo : createPortal(corpo, camada);
}
