import { encaixesDe, type EncaixeDe } from "../encaixes/index.ts";
import { CartaoDaFerramenta } from "../ferramentas/Cartao.tsx";
import { irPara } from "../moldura/abas.ts";
import { Icone } from "../pecas/icones.tsx";
import css from "./AlgumasFerramentas.module.css";

/** As do Início, nesta ordem. O nome e o desenho são os da página Ferramentas. */
const NO_INICIO = ["pdf-em-word", "juntar", "dividir", "organizar", "diminuir", "pdf-em-imagens"];

/** No lugar da que não existe entra a próxima da página Ferramentas. */
export function escolherSeis(existem: readonly EncaixeDe<"ferramenta">[]) {
  const daqui = NO_INICIO.flatMap((id) => existem.find((f) => f.id === id) ?? []);
  return [...daqui, ...existem.filter((f) => !NO_INICIO.includes(f.id))].slice(0, NO_INICIO.length);
}

export function AlgumasFerramentas() {
  const seis = escolherSeis(encaixesDe("ferramenta"));
  if (!seis.length) return null;
  return (
    <section className={css.lugar} aria-labelledby="ferramentas-no-inicio">
      <div className={css.titulo}>
        <h2 id="ferramentas-no-inicio">Ferramentas</h2>
        <button type="button" onClick={() => irPara("ferramentas")}>
          Ver todas
          <Icone nome="seta-direita" tamanho={16} />
        </button>
      </div>
      <div className={css.fileira}>
        {seis.map((f) => (
          <CartaoDaFerramenta key={f.id} ferramenta={f} baixo />
        ))}
      </div>
    </section>
  );
}
