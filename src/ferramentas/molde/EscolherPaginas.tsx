// "SÓ ALGUMAS": as páginas do PDF em cima da mesa, para marcar clicando, e o campo do painel, para escrever.
import { useEffect, useState, type ReactNode } from "react";
import { usarLoja } from "../../pecas/loja.ts";
import { Campo } from "../../pecas/Campo.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Bloco } from "./Bloco.tsx";
import { usarSessao } from "./contexto.ts";
import { PaginaDoArquivo } from "./Pagina.tsx";
import { todasAsPaginas } from "./paginas.ts";
import type { ArquivoDaLista } from "./tipos.ts";
import css from "./EscolherPaginas.module.css";

interface DaGrade {
  arquivo: ArquivoDaLista;
  /** O que vai por cima de cada página marcada, para a pessoa ver como ela sai. */
  naMarcada?: (tamanho: { largura: number; altura: number }) => ReactNode;
}

export function GradeDePaginas({ arquivo, naMarcada }: DaGrade) {
  const sessao = usarSessao();
  usarLoja(sessao.loja);
  const marcadas = new Set(sessao.paginasLidas().paginas);
  const certo = (
    <span className={css.certo}>
      <Icone nome="certo" tamanho={16} />
    </span>
  );
  return (
    <div role="group" aria-label="Páginas do PDF" className={css.grade}>
      {todasAsPaginas(arquivo.paginas).map((n) => (
        <button key={n} type="button" aria-pressed={marcadas.has(n)} aria-label={`Página ${n}`} className={css.pagina} onClick={() => sessao.alternarPagina(n)}>
          <PaginaDoArquivo arquivo={arquivo} numero={n} largura={172}>
            {naMarcada && marcadas.has(n)
              ? (tamanho) => (
                  <>
                    {naMarcada(tamanho)}
                    {certo}
                  </>
                )
              : certo}
          </PaginaDoArquivo>
          <span className={css.numero}>{n}</span>
        </button>
      ))}
    </div>
  );
}

/** Quanto esperar antes de dizer que está errado: no meio de "1-3" há um "1-". */
const PAUSA = 900;

export function BlocoDasPaginas({ desligada }: { desligada: boolean }) {
  const sessao = usarSessao();
  const { quais, escritas } = usarLoja(sessao.loja);
  const { erro } = sessao.paginasLidas();
  const [diz, setDiz] = useState(false);
  useEffect(() => {
    setDiz(false);
    const relogio = setTimeout(() => setDiz(true), PAUSA);
    return () => clearTimeout(relogio);
  }, [escritas]);
  return (
    <Bloco nome="Páginas">
      <Escolha
        nome="Páginas"
        opcoes={[
          { valor: "todas", nome: "Todas" },
          { valor: "algumas", nome: "Só algumas" },
        ]}
        valor={quais}
        aoMudar={(v) => sessao.mudarQuais(v)}
        desligada={desligada}
      />
      {quais === "algumas" && (
        <Campo
          className={css.quais}
          rotulo="Quais páginas"
          placeholder="1-3, 7"
          valor={escritas}
          aoMudar={(v) => sessao.escrever(v)}
          onBlur={() => setDiz(true)}
          erro={diz ? erro : undefined}
          disabled={desligada}
        />
      )}
    </Bloco>
  );
}
