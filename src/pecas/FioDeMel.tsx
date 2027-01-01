import type { CSSProperties } from "react";
import css from "./FioDeMel.module.css";

interface Props {
  /** De 0 a 1. Sem valor, só o trilho. */
  onde?: number;
  /** Com as pontas redondas, embaixo de uma capa. Sem isto, é a beirada da barra de leitura, e anda com a rolagem. */
  solto?: boolean;
}

/** Em que ponto do PDF a pessoa está. É enfeite para o leitor de tela: escreva também "2 de 6". */
export function FioDeMel({ onde, solto }: Props) {
  const parte = onde === undefined ? undefined : Math.min(1, Math.max(0, onde));
  return (
    <span aria-hidden="true" data-fio="" className={`${css.fio} ${solto ? css.solto : css.daBarra}`} style={{ "--onde": parte } as CSSProperties}>
      {parte !== undefined && (
        <>
          <i />
          <b />
        </>
      )}
    </span>
  );
}
