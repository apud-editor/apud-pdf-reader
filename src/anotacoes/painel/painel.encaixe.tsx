import { useEffect, useRef } from "react";
import type { Encaixe, Leitura } from "../../encaixes/index.ts";
import { usarPaineis } from "../../moldura/QuadroDaLeitura.tsx";
import { BotaoDeBarra, FioEmPe } from "../../pecas/Botao.tsx";
import { conversasDe } from "../conversas.ts";
import { Painel, usarLista } from "./Painel.tsx";
import css from "./Painel.module.css";

const ID = "anotacoes";

function BotaoDasAnotacoes({ leitura }: { leitura: Leitura }) {
  const paineis = usarPaineis();
  const lista = usarLista(leitura);
  const aberto = paineis.aberto(ID);
  const lugar = useRef<HTMLSpanElement>(null);

  // Fechou pelo ✕, que sumiu junto com o painel: o foco volta para o botão que o abriu.
  const estava = useRef(aberto);
  useEffect(() => {
    if (estava.current && !aberto && (document.activeElement === document.body || !document.activeElement)) lugar.current?.querySelector("button")?.focus({ preventScroll: true });
    estava.current = aberto;
  }, [aberto]);

  return (
    <>
      <span className={css.fio}>
        <FioEmPe />
      </span>
      <span ref={lugar}>
        <BotaoDeBarra nome="Anotações" icone="anotacoes" conta={conversasDe(lista).comecam.length} importante ligado={aberto} onClick={() => paineis.alternar(ID)} />
      </span>
    </>
  );
}

export default [
  { onde: "barra", id: ID, ordem: 60, zona: "ver", Componente: BotaoDasAnotacoes },
  { onde: "painel", id: ID, ordem: 60, lado: "direita", Componente: Painel },
] satisfies Encaixe[];
