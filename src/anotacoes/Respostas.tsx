import type { Nota } from "../contratos/anotacoes.ts";
import { quemEscreveu } from "./conversas.ts";
import css from "./Respostas.module.css";

/** O que alguém respondeu, com o nome de quem foi em cima. */
export const Resposta = ({ r }: { r: Nota }) => (
  <>
    <span className={css.quem}>{quemEscreveu(r)}</span>
    <span className={css.dito}>{r.texto}</span>
  </>
);
