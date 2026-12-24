import type { ComponentProps } from "react";
import { Icone, type NomeDoIcone } from "../../pecas/icones.tsx";
import css from "./Barrinha.module.css";

interface Props extends ComponentProps<"button"> {
  nome: string;
  icone: NomeDoIcone;
  /** O da barrinha da área: mais largo e mais forte. */
  forte?: boolean;
}

/** O botão com desenho e nome das peças soltas: um pouco menor que o da barra. */
export function BotaoComNome({ nome, icone, forte, ...resto }: Props) {
  return (
    <button type="button" {...resto} className={css.comNome} data-forte={forte || undefined}>
      <Icone nome={icone} tamanho={18} />
      {nome}
    </button>
  );
}
