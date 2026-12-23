import css from "./FioDeMel.module.css";

interface Props {
  /** De 0 a 1. Sem valor, só o trilho. */
  onde?: number;
  /** Com as pontas redondas, embaixo de uma capa. Sem isto, é a beirada da barra de leitura. */
  solto?: boolean;
}

/** Em que ponto do PDF a pessoa está. É enfeite para o leitor de tela: escreva também "2 de 6". */
export function FioDeMel({ onde, solto }: Props) {
  const pct = onde === undefined ? undefined : `${Math.min(1, Math.max(0, onde)) * 100}%`;
  return (
    <span aria-hidden="true" className={`${css.fio} ${solto ? css.solto : ""}`}>
      {pct !== undefined && (
        <>
          <i style={{ width: pct }} />
          <b style={{ left: `clamp(5px, ${pct}, calc(100% - 5px))` }} />
        </>
      )}
    </span>
  );
}
