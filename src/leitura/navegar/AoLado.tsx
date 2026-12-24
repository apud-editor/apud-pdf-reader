import { useLayoutEffect, useRef, useState } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { BotaoDeBarra, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { saltar } from "../saltar.ts";
import { presoDe } from "./ao-lado.ts";
import { focarAsFolhas } from "./folhas.ts";
import { Pedaco } from "./Pedaco.tsx";
import css from "./Links.module.css";

export function AoLado({ leitura, fechar }: { leitura: Leitura; fechar: () => void }) {
  const loja = presoDe(leitura.pdf);
  const preso = usarLoja(loja);
  const corpo = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = corpo.current;
    if (!el) return;
    const mede = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      setLargura(el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    };
    mede();
    const observador = new ResizeObserver(mede);
    observador.observe(el);
    return () => observador.disconnect();
  }, [!preso]);
  if (!preso) return null;

  return (
    <div role="complementary" aria-label={`Ao lado: ${preso.nome}`} className={css.aoLado}>
      <div className={css.cabeca}>
        <h2 title={preso.nome}>{preso.nome}</h2>
        <BotaoDeBarra nome={`Ir até a p. ${preso.lugar.pagina}`} onClick={() => saltar(leitura, preso.lugar, { manso: true })} />
        <BotaoDeIcone
          nome="Fechar"
          icone="fechar"
          onClick={(e) => {
            focarAsFolhas(e.currentTarget);
            fechar();
            loja.mudar(() => null);
          }}
        />
      </div>
      <div ref={corpo} className={css.corpo}>
        <Pedaco leitura={leitura} recorte={preso.recorte} largura={largura} nome={`${preso.nome}, da página ${preso.recorte.pagina}`} />
      </div>
    </div>
  );
}
