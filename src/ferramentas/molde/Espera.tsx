// A ESPERA: a página de verdade da pessoa sendo lida, com o fio de mel descendo por ela. A folha que terminou sai para o
// lado e a seguinte aparece. A ferramenta pode andar mais depressa do que se vê: então algumas folhas não aparecem, mas o
// número e a barra dizem sempre a verdade.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usarLoja } from "../../pecas/loja.ts";
import { usarSessao, type QualquerSessao } from "./contexto.ts";
import { Papel, Pilha } from "./Pagina.tsx";
import { temVarias } from "./sessao.ts";
import { dizer } from "./tipos.ts";
import css from "./Espera.module.css";

const LARGURA = 240;
/** Em milésimos: menos que isto numa folha, e ela só pisca. */
const MENOR_TEMPO = 450;
/** O que se imagina que uma página demora, antes de a primeira terminar. */
const PALPITE = 1600;

/** A folha número `n`, a partir de 0, de todas as que vão ser feitas. */
function folha(sessao: QualquerSessao, n: number) {
  const { arquivos, paginas } = sessao.preparo();
  for (const arquivo of arquivos) {
    const quantas = paginas?.length ?? arquivo.paginas;
    if (n < quantas) return { arquivo, numero: paginas?.[n] ?? n + 1 };
    n -= quantas;
  }
  return null;
}

interface NaMesa {
  n: number;
  imagem: HTMLCanvasElement | null;
  /** Quanto o fio leva para chegar embaixo. */
  tempo: number;
}

const daVezDe = ({ prontas, total }: { prontas: number; total: number }) => Math.min(prontas, total - 1);

const CONTA = { pdf: "Página", imagem: "Imagem", word: "Arquivo" };

/** "Página 3 de 12", ou nada enquanto não se sabe quantas são. */
export function contaDe(sessao: QualquerSessao): string {
  const { andamento } = sessao.estado;
  return andamento.contando ? `${CONTA[sessao.molde.aceita.tipo]} ${daVezDe(andamento) + 1} de ${andamento.total}` : "";
}

export function Espera() {
  const sessao = usarSessao();
  const { andamento, arquivos } = usarLoja(sessao.loja);
  const { prontas, total, contando } = andamento;
  const daVez = daVezDe(andamento);
  const frase = dizer(sessao.molde.frases.espera, sessao.preparo());
  const conta = contaDe(sessao);
  return (
    <div className={css.espera} style={{ "--feito": total > 1 ? (daVez + 0.5) / total : 0.5 } as CSSProperties}>
      <Folhas sessao={sessao} daVez={daVez} varias={arquivos.length > 1 || total > 1 || arquivos.some(temVarias)} />
      <h2 className={css.frase}>{frase}</h2>
      <p className={css.conta}>{conta || "\u00a0"}</p>
      <div
        role="progressbar"
        aria-label={frase}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={contando ? prontas : undefined}
        aria-valuetext={conta || undefined}
        className={css.barra}
      >
        <i style={{ transform: `scaleX(${total ? prontas / total : 0})` }} />
      </div>
    </div>
  );
}

function Folhas({ sessao, daVez, varias }: { sessao: QualquerSessao; daVez: number; varias: boolean }) {
  const [naMesa, setNaMesa] = useState<NaMesa>(() => ({ n: 0, imagem: sessao.capa(folha(sessao, 0)?.numero === 1 ? folha(sessao, 0)!.arquivo.id : ""), tempo: PALPITE }));
  const [saindo, setSaindo] = useState<NaMesa | null>(null);
  const comeco = useRef(performance.now());
  const trocou = useRef(performance.now());

  useEffect(() => {
    const proxima = folha(sessao, daVez);
    if (!proxima || (daVez === naMesa.n && naMesa.imagem)) return;
    const parar = new AbortController();
    const { signal } = parar;
    void (async () => {
      const imagem = await sessao.desenhar(proxima.arquivo, proxima.numero, LARGURA, signal).catch(() => null);
      const falta = naMesa.n === daVez ? 0 : trocou.current + MENOR_TEMPO - performance.now();
      if (falta > 0) await new Promise((r) => setTimeout(r, falta));
      if (signal.aborted) return;
      trocou.current = performance.now();
      const media = daVez ? (performance.now() - comeco.current) / daVez : PALPITE;
      if (daVez !== naMesa.n) setSaindo(naMesa);
      setNaMesa({ n: daVez, imagem, tempo: Math.min(8000, Math.max(MENOR_TEMPO, media)) });
    })();
    return () => parar.abort();
  }, [sessao, daVez, naMesa]);

  return (
    <div className={css.folhas} aria-hidden="true">
      <Pilha varias={varias}>
        <Papel key={naMesa.n} imagem={naMesa.imagem} largura={LARGURA}>
          <span className={css.lendo} style={{ animationDuration: `${naMesa.tempo}ms` }}>
            <i />
          </span>
        </Papel>
      </Pilha>
      {saindo && (
        <span key={saindo.n} className={css.saindo} onAnimationEnd={() => setSaindo(null)}>
          <Papel imagem={saindo.imagem} largura={LARGURA} />
        </span>
      )}
    </div>
  );
}
