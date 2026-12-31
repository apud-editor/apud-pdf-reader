// DOIS ARQUIVOS, CADA UM NO SEU LUGAR ("O antigo" e "O novo"), e o botão que troca um pelo outro. O lugar vazio tem o
// tamanho de uma folha: quando o arquivo chega, nada muda de lugar.
import { useId } from "react";
import { Botao, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import type { Ponto } from "../../ponte/arrastar.ts";
import { semFinal } from "../../ponte/salvar.ts";
import { BotaoDeTirar, Cadeado, CapaDoArquivo, classesDoCartao, DizeresDoArquivo } from "./Arquivos.tsx";
import { usarSessao } from "./contexto.ts";
import { trancado } from "./sessao.ts";
import type { Qual } from "./tipos.ts";
import doCartao from "./Arquivos.module.css";
import css from "./Lugares.module.css";

/** O lugar que está neste ponto da janela: é para ele que vai o arquivo que se solta ali. */
export function lugarEm({ x, y }: Ponto): Qual | undefined {
  const lugar = document.elementFromPoint?.(x, y)?.closest<HTMLElement>("[data-lugar]")?.dataset.lugar;
  return lugar === undefined ? undefined : lugar === "0" ? 0 : 1;
}

interface Props {
  nomes: readonly [string, string];
  /** Há arquivos na mão da pessoa, em cima da janela. */
  porCima: boolean;
  aoEscolher: (lugar: Qual) => void;
  /** Para o leitor de tela. */
  aoDizer: (texto: string) => void;
}

export function Lugares({ nomes, porCima, aoEscolher, aoDizer }: Props) {
  const sessao = usarSessao();
  const { arquivos } = usarLoja(sessao.loja);
  const id = useId();

  const lugar = (qual: Qual) => {
    const a = arquivos.find((x) => x.lugar === qual);
    return (
      <section aria-labelledby={`${id}${qual}`} data-lugar={qual} className={css.lugar}>
        <h2 id={`${id}${qual}`}>{nomes[qual]}</h2>
        {a ? (
          <div data-cartao="" className={classesDoCartao(a, false)} aria-busy={a.estado === "lendo"}>
            <span className={doCartao.alto}>
              <CapaDoArquivo arquivo={a} />
              {trancado(a) && <Cadeado />}
              <BotaoDeTirar
                arquivo={a}
                aoTirar={() => {
                  sessao.tirar(a.id);
                  aoDizer(`${semFinal(a.nome)} saiu da lista`);
                }}
              />
            </span>
            <DizeresDoArquivo arquivo={a} />
          </div>
        ) : (
          <div className={`${css.vazio} ${porCima ? css.porCima : ""}`}>
            <p>Arraste o PDF para cá</p>
            <Botao data-foco="" aria-label={`Escolher PDF… ${nomes[qual]}`} onClick={() => aoEscolher(qual)}>
              Escolher PDF…
            </Botao>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className={css.lugares}>
      {lugar(0)}
      <BotaoDeIcone
        nome="Trocar de lugar"
        icone="trocar"
        className={css.trocar}
        disabled={!arquivos.length}
        onClick={() => {
          sessao.trocarDeLugar();
          const [primeiro] = sessao.estado.arquivos;
          if (primeiro) aoDizer(`${nomes[primeiro.lugar!]}: ${semFinal(primeiro.nome)}`);
        }}
      />
      {lugar(1)}
    </div>
  );
}
