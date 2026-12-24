import type { Cor } from "../../contratos/anotacoes.ts";
import css from "./Painel.module.css";

/** A cor como ela é no papel branco, com o contorno do traço. Igual em qualquer tema e em qualquer cor de página. */
export const Bolinha = ({ cor }: { cor: Cor }) => (
  <span data-pagina="branca" className={css.bolinha} style={{ background: `var(--grifo-${cor})`, borderColor: `var(--traco-${cor})` }} />
);
