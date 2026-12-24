import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { Flutuante } from "./Flutuante.tsx";
import css from "./Barrinha.module.css";

interface Props extends Omit<ComponentProps<typeof Flutuante>, "className" | "onKeyDown" | "onMouseDown" | "role"> {
  "aria-label": string;
  aoDesistir: () => void;
  children: ReactNode;
}

/** A fila de botões solta em cima da folha. As setas andam nela, e Esc desiste. */
export function Fila({ aoDesistir, children, ...resto }: Props) {
  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") aoDesistir();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const botoes = [...e.currentTarget.querySelectorAll("button")];
      const i = botoes.indexOf(document.activeElement as HTMLButtonElement);
      botoes.at((i + (e.key === "ArrowRight" ? 1 : -1)) % botoes.length)?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    // O clique não pode tirar o foco das folhas nem desfazer a seleção.
    <Flutuante {...resto} className={css.barrinha} role="toolbar" onKeyDown={tecla} onMouseDown={(e) => e.preventDefault()}>
      <div className={css.fila}>{children}</div>
    </Flutuante>
  );
}
