import { encaixesDe } from "../encaixes/index.ts";
import { CartaoDaFerramenta } from "./Cartao.tsx";
import { GRUPOS } from "./fichas.ts";
import css from "./Ferramentas.module.css";

/** Só aparece a ferramenta que existe. Um grupo ainda vazio também não aparece. */
export function Ferramentas() {
  const todas = encaixesDe("ferramenta");
  const primeira = GRUPOS.flatMap((g) => todas.filter((f) => f.grupo === g.id))[0];
  return (
    <main className={css.tela}>
      <div className={css.dentro}>
        <h1>Ferramentas</h1>
        <div className={css.grupos}>
          {GRUPOS.map((grupo) => {
            const deste = todas.filter((f) => f.grupo === grupo.id);
            if (!deste.length) return null;
            return (
              <section key={grupo.id} aria-label={grupo.nome} className={css.grupo}>
                <h2>{grupo.nome}</h2>
                {deste.map((f) => (
                  <CartaoDaFerramenta key={f.id} ferramenta={f} foco={f === primeira} />
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
