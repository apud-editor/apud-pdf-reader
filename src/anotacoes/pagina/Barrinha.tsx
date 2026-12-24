import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { selecaoDe, type Selecionado } from "../../leitura/texto/selecao.ts";
import { FioEmPe } from "../../pecas/Botao.tsx";
import { BotaoComNome } from "./BotaoComNome.tsx";
import { Cores } from "./Cores.tsx";
import { Flutuante } from "./Flutuante.tsx";
import { comentar, copiarSelecao, grifar } from "./gestos.ts";
import type { Marca } from "./marca.ts";
import { trechoSelecionado, type ParteDoTrecho } from "./trecho.ts";
import css from "./Barrinha.module.css";

interface Props {
  leitura: Leitura;
  selecionado: Selecionado;
  /** Devolve o foco às folhas. */
  aoSair: () => void;
}

/** O que dá para fazer com o trecho selecionado. */
export function Barrinha({ leitura, selecionado, aoSair }: Props) {
  const [pontas, setPontas] = useState<readonly ParteDoTrecho[]>([]);
  const fila = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vale = true;
    void trechoSelecionado(leitura, { soAsPontas: true }).then((p) => vale && setPontas(p));
    return () => void (vale = false);
  }, [leitura, selecionado]);

  if (!pontas.length) return null;

  const limpar = () => {
    if (fila.current?.contains(document.activeElement)) aoSair();
    selecaoDe(leitura.pdf).limpar();
  };
  const marcar = async (marca: Marca) => {
    grifar(leitura, await trechoSelecionado(leitura), marca);
    limpar();
  };
  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") limpar();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const botoes = [...e.currentTarget.querySelectorAll("button")];
      const i = botoes.indexOf(document.activeElement as HTMLButtonElement);
      botoes.at((i + (e.key === "ArrowRight" ? 1 : -1)) % botoes.length)?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <Flutuante
      leitura={leitura}
      partes={pontas}
      passa={120}
      semLugar="some"
      className={css.barrinha}
      role="toolbar"
      aria-label="Trecho selecionado"
      onKeyDown={tecla}
      // O clique não pode tirar o foco das folhas nem desfazer a seleção.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={fila} className={css.fila}>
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
      </div>
    </Flutuante>
  );
}
