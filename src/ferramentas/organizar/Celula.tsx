import { memo, useLayoutEffect, useRef } from "react";
import { semPdf } from "../../moldura/abas.ts";
import { escalaDe, TAMANHO_DE_COMECO, usarImagem } from "./desenhar.ts";
import type { Folha } from "./mesa.ts";
import css from "./Organizar.module.css";

interface Props {
  folha: Folha;
  /** A posição no PDF novo, a partir de 1. */
  lugar: number;
  escolhida: boolean;
  /** Está sendo arrastada. */
  naMao: boolean;
  /** Onde o que está na mão vai cair, se for ao lado desta. */
  traco: "antes" | "depois" | null;
  /** Só uma recebe o Tab; daí, as setas. */
  naVez: boolean;
}

/** Uma página na mesa. São centenas: quem não mudou não se desenha de novo. Os gestos são da mesa inteira. */
export const Celula = memo(function Celula({ folha, lugar, escolhida, naMao, traco, naVez }: Props) {
  const { fonte, numero, giro, id } = folha;
  const caixa = useRef<HTMLSpanElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const imagem = usarImagem(caixa, fonte, numero);
  useLayoutEffect(() => {
    if (!imagem || !tela.current) return;
    tela.current.width = imagem.tela.width;
    tela.current.height = imagem.tela.height;
    if (imagem.tela.width && imagem.tela.height) tela.current.getContext("2d")?.drawImage(imagem.tela, 0, 0);
  }, [imagem]);
  const { largura, altura } = imagem ?? TAMANHO_DE_COMECO;
  const escala = escalaDe({ largura, altura }, giro);
  const deitada = giro % 180 !== 0;
  const nome = semPdf(fonte.nome);
  return (
    <button
      type="button"
      data-folha={id}
      className={[css.celula, naMao && css.naMao, traco && css[traco]].filter(Boolean).join(" ")}
      aria-pressed={escolhida}
      aria-label={`Página ${lugar}, ${nome}`}
      aria-describedby="ajuda-de-organizar"
      tabIndex={naVez ? 0 : -1}
    >
      <span ref={caixa} className={css.caixa}>
        <span className={css.contorno} style={{ width: (deitada ? altura : largura) * escala, height: (deitada ? largura : altura) * escala }} />
        <span data-papel="" className={css.papel} style={{ width: largura, height: altura, transform: `rotate(${giro}deg) scale(${escala})` }}>
          {imagem && <canvas ref={tela} />}
        </span>
      </span>
      <strong>{lugar}</strong>
      <span className={css.nome}>{nome}</span>
    </button>
  );
});
