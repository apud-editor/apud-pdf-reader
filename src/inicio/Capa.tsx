import type { CSSProperties, ReactNode } from "react";
import type { VistaDaCapa } from "./capas.ts";
import css from "./Capa.module.css";

interface Props {
  capa: VistaDaCapa;
  /** O nome do PDF, escrito na capa neutra. */
  nome: string;
  className?: string;
  /** O que fica num canto da capa. */
  children?: ReactNode;
}

/** A primeira página em miniatura. Sem ela (senha, PDF estragado, só na nuvem), uma folha branca com o nome. */
export function Capa({ capa: { imagem, neutra, proporcao = 0.75 }, nome, className = "", children }: Props) {
  const forma = { "--proporcao": imagem ? Math.max(0.75, proporcao) : 0.75 } as CSSProperties;
  return (
    <span className={`${css.capa} ${className}`} style={forma} data-pagina="branca">
      {imagem ? (
        <img src={imagem} alt="" draggable={false} />
      ) : (
        neutra && (
          <span className={css.neutra} aria-hidden="true">
            <b>{nome}</b>
            <i />
          </span>
        )
      )}
      {children}
    </span>
  );
}
