import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Leitura } from "../../encaixes/index.ts";
import { usarAvisoNaTela } from "../../pecas/Aviso.tsx";
import { BotaoDeBarra, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarCamada } from "../../pecas/Camada.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { comandosDe, useVista } from "../comandos.ts";
import { voltaDe } from "../saltar.ts";
import { focarAsFolhas } from "./folhas.ts";
import css from "./Voltar.module.css";

/** "Voltar para a p. N", depois de um salto. Fica até a pessoa voltar, por aqui ou rolando, ou dizer que fica. */
export function Voltar({ leitura }: { leitura: Leitura }) {
  const loja = voltaDe(leitura);
  const volta = usarLoja(loja);
  const pagina = useVista(leitura, (v) => v.pagina);
  const comAviso = usarAvisoNaTela();
  const camada = usarCamada();

  // Só vale depois de sair da página: no começo do salto a pessoa ainda está nela. E, se ela voltou sozinha, acabou.
  const saiu = useRef<typeof volta>(null);
  const aparece = !!volta && pagina !== volta.pagina;
  useEffect(() => {
    if (!volta) return;
    if (pagina !== volta.pagina) saiu.current = volta;
    else if (saiu.current === volta) loja.mudar(() => null);
  }, [volta, pagina, loja]);

  const volte = () => {
    if (!aparece) return false;
    loja.mudar(() => null);
    comandosDe(leitura).irPara(volta.lugar, { folga: 0, manso: true });
  };
  usarAtalhos({ "Alt+←": volte });

  return createPortal(
    <div role="status" className={css.lugar} data-com-aviso={comAviso || undefined}>
      {aparece && (
        <div className={css.volta}>
          <BotaoDeBarra
            nome={`Voltar para a p. ${volta.pagina}`}
            atalho="Alt+←"
            icone="voltar"
            forte
            onClick={(e) => {
              focarAsFolhas(e.currentTarget);
              volte();
            }}
          />
          <BotaoDeIcone
            nome="Ficar aqui"
            icone="fechar"
            tamanho={28}
            onClick={(e) => {
              focarAsFolhas(e.currentTarget);
              loja.mudar(() => null);
            }}
          />
        </div>
      )}
    </div>,
    camada,
  );
}
