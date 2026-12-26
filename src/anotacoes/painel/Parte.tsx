import { memo, useMemo, useRef, type ReactNode } from "react";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { regua } from "../../leitura/texto/regua.ts";
import type { Conversas } from "../conversas.ts";
import { escritoEm } from "./acoes.ts";
import { Nota, type DaListaParaANota } from "./Nota.tsx";
import { emOrdem } from "./ordem.ts";
import { usarPagina } from "./paginas.ts";
import { usarPerto } from "./vigia.ts";
import css from "./Painel.module.css";

/** Uma página com centenas de anotações também se monta aos poucos. */
const POR_VEZ = 25;

/** Mais ou menos quanto a anotação ocupa. Só vale até ela aparecer, para a barra de rolagem não mentir muito. */
function alturaProvavel(a: Anotacao, respostas: Conversas["respostas"]): number {
  const linhas = (texto: string, cabem: number) => Math.max(1, Math.ceil(texto.length / cabem));
  const dasRespostas = respostas(a.id).reduce((soma, r) => soma + 43 + 21 * linhas(r.texto, 36), 0);
  if (a.tipo === "nota" || a.tipo === "texto") return 19 + 22.5 * linhas(a.texto, 38) + dasRespostas;
  const trecho = a.tipo === "area" ? 108 : 23.25 * Math.min(4, linhas(a.trecho, 36));
  return 19 + trecho + (escritoEm(a).trim() ? 25 + 21 * linhas(a.comentario, 34) : 0) + dasRespostas;
}

interface Props {
  leitura: Leitura;
  pagina: number | null;
  capitulo: string | null;
  anotacoes: readonly Anotacao[];
  respostas: Conversas["respostas"];
  /** É a página que a pessoa está lendo. */
  aqui: boolean;
  /** Já se sabe que estará à vista quando o painel abrir. */
  comeca: boolean;
  /** A anotação que se quer mostrar: a parte dela se monta mesmo longe da vista. */
  alvo: string | null;
  lista: DaListaParaANota;
}

/** As anotações de uma página, embaixo do título, que fica preso no alto enquanto elas passam. */
export const Parte = memo(function Parte({ leitura, pagina, capitulo, anotacoes, respostas, aqui, comeca, alvo, lista }: Props) {
  const peca = useRef<HTMLElement>(null);
  const perto = usarPerto(peca, comeca) || (alvo !== null && anotacoes.some((a) => a.id === alvo));
  const da = usarPagina(leitura.pdf, pagina, perto);
  const naOrdem = useMemo(() => emOrdem(anotacoes, da, regua), [anotacoes, da]);
  const pedacos = useMemo(() => Array.from({ length: Math.ceil(naOrdem.length / POR_VEZ) }, (_, i) => naOrdem.slice(i * POR_VEZ, (i + 1) * POR_VEZ)), [naOrdem]);
  const numero = pagina === null ? null : `p. ${pagina}`;
  const titulo = pagina === null ? "Sobre o PDF" : (capitulo ?? numero);

  return (
    <section ref={peca} aria-label={titulo === numero ? `Página ${pagina}` : numero ? `${titulo}, página ${pagina}` : titulo!} data-pagina-da-lista={pagina ?? 0} className={css.parte}>
      <h3 className={css.titulo} aria-current={aqui || undefined}>
        <span>{titulo}</span>
        {titulo !== numero && numero && <span className={css.numero}>{numero}</span>}
      </h3>
      {pedacos.map((p, i) => (
        <Pedaco key={i} anotacoes={p} respostas={respostas} comeca={comeca && i === 0} alvo={alvo}>
          {(a) => <Nota key={a.id} leitura={leitura} a={a} respostas={respostas(a.id)} da={da} lista={lista} />}
        </Pedaco>
      ))}
    </section>
  );
});

function Pedaco({ anotacoes, respostas, comeca, alvo, children }: { anotacoes: readonly Anotacao[]; respostas: Conversas["respostas"]; comeca: boolean; alvo: string | null; children: (a: Anotacao) => ReactNode }) {
  const peca = useRef<HTMLUListElement>(null);
  const perto = usarPerto(peca, comeca);
  // O que já se montou fica: quem sobe e desce a lista não espera de novo, e o navegador não desenha o que não se vê.
  const montado = useRef(false);
  montado.current ||= perto || (alvo !== null && anotacoes.some((a) => a.id === alvo));
  const altura = Math.round(anotacoes.reduce((soma, a) => soma + alturaProvavel(a, respostas), 0));
  return (
    <ul ref={peca} className={css.pedaco} style={montado.current ? { containIntrinsicSize: `auto ${altura}px` } : { height: altura }}>
      {montado.current && anotacoes.map(children)}
    </ul>
  );
}

