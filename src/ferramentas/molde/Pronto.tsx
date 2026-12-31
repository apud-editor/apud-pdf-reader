import type { CSSProperties } from "react";
import { Selo } from "../desenhos.tsx";
import { usarSessao } from "./contexto.ts";
import { Papel, Pilha } from "./Pagina.tsx";
import { temVarias, type ArquivoPronto } from "./sessao.ts";
import css from "./Pronto.module.css";

const LARGURA = 196;
/** Num leque cabem poucas antes de virar um borrão. */
const NO_LEQUE = 5;

/** O arquivo como ficou, com o selo do que ele virou. */
export function Pronto({ feito }: { feito: ArquivoPronto }) {
  const { molde, estado } = usarSessao();
  const selo = <Selo nome={feito.selo ?? molde.selo ?? "certo"} className={css.selo} />;
  // Uma imagem é uma folha só; um Word ou um PDF, quase sempre várias.
  const varias = !/\.(png|jpg)$/i.test(feito.salvos[0]?.nome ?? "") && (feito.varias ?? estado.arquivos.some(temVarias));
  const noLeque = feito.capas.slice(0, NO_LEQUE);
  return (
    <div className={css.pronto}>
      {feito.leque && noLeque.length > 1 ? (
        <span className={css.leque}>
          {noLeque.map((capa, i) => (
            <span key={i} style={{ "--giro": `${(i - (noLeque.length - 1) / 2) * 5}deg` } as CSSProperties}>
              <Papel imagem={capa} largura={LARGURA} />
            </span>
          ))}
          {selo}
        </span>
      ) : (
        <div className={css.lado}>
          {(feito.capas.length ? feito.capas : [null]).map((capa, i) => (
            <span key={i} className={css.um}>
              <Pilha varias={varias} className={css.abre}>
                <Papel imagem={capa} largura={LARGURA} />
              </Pilha>
              {selo}
            </span>
          ))}
        </div>
      )}
      <div className={css.dizeres}>
        <h2>{feito.resumo}</h2>
        {feito.nome && <p className={css.nome}>{feito.nome}</p>}
        <p>{feito.legenda}</p>
      </div>
    </div>
  );
}
