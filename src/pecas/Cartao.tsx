import type { ComponentProps } from "react";
import css from "./Cartao.module.css";

interface Props extends ComponentProps<"section"> {
  /**
   * `solto`: em cima da mesa, com sombra (o painel das ferramentas e de Imprimir, na largura `--medida-cartao`).
   * `linhas`: um assunto das Configurações. Cada filho direto é uma linha de 72 px, com um traço entre elas.
   */
  tipo?: "solto" | "linhas";
}

export const Cartao = ({ tipo = "solto", className = "", ...resto }: Props) => <section {...resto} className={`${css[tipo]} ${className}`} />;
