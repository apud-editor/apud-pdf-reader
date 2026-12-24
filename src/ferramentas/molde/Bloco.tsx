import type { ReactNode } from "react";
import css from "./Bloco.module.css";

/** Um assunto do painel, com o nome em cima. */
export const Bloco = ({ nome, children }: { nome: string; children: ReactNode }) => (
  <section aria-label={nome} className={css.bloco}>
    <h2>{nome}</h2>
    {children}
  </section>
);
