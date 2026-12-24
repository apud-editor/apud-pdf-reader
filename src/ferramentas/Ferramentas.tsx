import { encaixesDe } from "../encaixes/index.ts";
import { abrirFerramenta } from "../moldura/abas.ts";
import { DesenhoDaFerramenta } from "./desenhos.tsx";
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
                  <button key={f.id} type="button" className={css.ferramenta} data-foco={f === primeira ? "" : undefined} onClick={() => abrirFerramenta(f.id)}>
                    <DesenhoDaFerramenta id={f.id} />
                    {f.nome}
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
