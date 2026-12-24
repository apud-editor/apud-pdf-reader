import type { ComponentProps } from "react";
import { Icone, type NomeDoIcone } from "../../pecas/icones.tsx";
import css from "./Barrinha.module.css";

/** O botão com desenho e nome das peças soltas: um pouco menor que o da barra. */
export function BotaoComNome({ nome, icone, ...resto }: { nome: string; icone: NomeDoIcone } & ComponentProps<"button">) {
  return (
    <button type="button" {...resto} className={css.comNome}>
      <Icone nome={icone} tamanho={18} />
      {nome}
    </button>
  );
}
