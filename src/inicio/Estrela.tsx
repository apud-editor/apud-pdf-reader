import type { ComponentProps } from "react";
import { usarDica } from "../pecas/Dica.tsx";
import { Icone } from "../pecas/icones.tsx";
import css from "./Estrela.module.css";

interface Props extends Omit<ComponentProps<"button">, "children" | "aria-label" | "onClick"> {
  /** O nome do PDF, para o leitor de tela. */
  pdf: string;
  cheia: boolean;
  aoClicar: () => void;
}

/** Favoritar com um clique. Cheia, é cor de mel e está sempre à vista; vazia, quem a mostra é a capa sob o mouse. */
export function Estrela({ pdf, cheia, aoClicar, className = "", ...resto }: Props) {
  const nome = cheia ? "Tirar dos favoritos" : "Favoritar";
  const { dono, dica } = usarDica({ nome });
  return (
    <>
      <button
        type="button"
        {...resto}
        {...dono}
        aria-label={`${nome}: ${pdf}`}
        data-cheia={cheia || undefined}
        className={`${css.estrela} ${className}`}
        onClick={aoClicar}
      >
        <Icone nome="favorito" tamanho={18} />
      </button>
      {dica}
    </>
  );
}
