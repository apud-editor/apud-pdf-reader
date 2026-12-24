import { useEffect, useState } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { selecaoDe, type Selecionado } from "../../leitura/texto/selecao.ts";
import { FioEmPe } from "../../pecas/Botao.tsx";
import { BotaoComNome } from "./BotaoComNome.tsx";
import { Cores } from "./Cores.tsx";
import { Fila } from "./Fila.tsx";
import { comentar, copiarSelecao, grifar } from "./gestos.ts";
import type { Marca } from "./marca.ts";
import { trechoSelecionado, type ParteDoTrecho } from "./trecho.ts";

interface Props {
  leitura: Leitura;
  selecionado: Selecionado;
  /** Devolve o foco às folhas. */
  aoSair: () => void;
}

/** O que dá para fazer com o trecho selecionado. */
export function Barrinha({ leitura, selecionado, aoSair }: Props) {
  const [pontas, setPontas] = useState<readonly ParteDoTrecho[]>([]);

  useEffect(() => {
    let vale = true;
    void trechoSelecionado(leitura, { soAsPontas: true }).then((p) => vale && setPontas(p));
    return () => void (vale = false);
  }, [leitura, selecionado]);

  if (!pontas.length) return null;

  const limpar = () => {
    if (document.activeElement?.closest("[role=toolbar]")) aoSair();
    selecaoDe(leitura.pdf).limpar();
  };
  const marcar = async (marca: Marca) => {
    grifar(leitura, await trechoSelecionado(leitura), marca);
    limpar();
  };
  return (
    <Fila leitura={leitura} partes={pontas} passa={120} semLugar="some" aria-label="Trecho selecionado" aoDesistir={limpar}>
      <Cores aoEscolher={(m) => void marcar(m)} />
      <FioEmPe />
      <BotaoComNome
        nome="Comentar"
        icone="comentario"
        onClick={async () => {
          comentar(leitura, await trechoSelecionado(leitura));
          selecaoDe(leitura.pdf).limpar();
        }}
      />
      <BotaoComNome
        nome="Copiar"
        icone="copiar"
        onClick={async () => {
          await copiarSelecao(leitura);
          limpar();
        }}
      />
    </Fila>
  );
}
