import { memo, useEffect, useRef, type KeyboardEvent } from "react";
import { PaginaDoArquivo, type ArquivoDaLista } from "../index.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { daPagina, type NasPaginas } from "./escolhas.ts";
import { enderecoDe } from "./imagem.ts";
import css from "./Mesa.module.css";

/** A do protótipo. Numa janela estreita, ela encolhe (Mesa.module.css). */
const LARGURA = 84;

interface Props {
  arquivo: ArquivoDaLista;
  aberta: number;
  nasPaginas: NasPaginas;
  aoAbrir: (numero: number) => void;
}

export function Miniaturas({ arquivo, aberta, nasPaginas, aoAbrir }: Props) {
  const lista = useRef<HTMLDivElement>(null);
  const total = arquivo.paginas;
  const abrir = useRef(aoAbrir);
  abrir.current = aoAbrir;
  const { current: aoClicar } = useRef((n: number) => abrir.current(n));

  useEffect(() => {
    lista.current!.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [aberta]);

  // O Tab para numa só, a aberta; dali, as setas abrem as outras.
  const tecla = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const n =
      e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "PageDown" ? Math.min(total, aberta + 1)
      : e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "PageUp" ? Math.max(1, aberta - 1)
      : e.key === "Home" ? 1
      : e.key === "End" ? total
      : null;
    if (n === null) return;
    e.preventDefault();
    if (n === aberta) return;
    aoAbrir(n);
    lista.current!.querySelector<HTMLElement>(`[data-pagina="${n}"]`)?.focus({ preventScroll: true });
  };

  return (
    <nav aria-label="Páginas do PDF" className={css.miniaturas}>
      <div ref={lista} className={css.lista} data-rola="" onKeyDown={tecla}>
        {todasAsPaginas(total).map((n) => (
          <Mini key={n} arquivo={arquivo} numero={n} aberta={n === aberta} nasPaginas={nasPaginas} aoClicar={aoClicar} />
        ))}
      </div>
      <span aria-hidden="true">
        {aberta} de {total}
      </span>
    </nav>
  );
}

interface DaMini {
  arquivo: ArquivoDaLista;
  numero: number;
  aberta: boolean;
  nasPaginas: NasPaginas;
  aoClicar: (numero: number) => void;
}

/** O que há nela, para quem ouve. O tamanho da folha não faz diferença aqui. */
function dizer(nasPaginas: NasPaginas, numero: number): string {
  const quais = new Set(daPagina(nasPaginas, numero, { largura: 1000, altura: 1000 }).map((p) => p.qual));
  return [quais.has("assinatura") && "com assinatura", quais.has("rubrica") && "com rubrica"].filter(Boolean).join(" e ");
}

const Mini = memo(function Mini({ arquivo, numero, aberta, nasPaginas, aoClicar }: DaMini) {
  return (
    <button
      type="button"
      data-pagina={numero}
      tabIndex={aberta ? 0 : -1}
      aria-label={[`Página ${numero}`, aberta && "aberta", dizer(nasPaginas, numero)].filter(Boolean).join(", ")}
      aria-current={aberta ? "page" : undefined}
      onClick={() => aoClicar(numero)}
    >
      <PaginaDoArquivo arquivo={arquivo} numero={numero} largura={LARGURA}>
        {(folha) =>
          daPagina(nasPaginas, numero, folha).map(({ id, imagem, caixa }) => (
            <img
              key={id}
              src={enderecoDe(imagem)}
              alt=""
              draggable={false}
              style={{ left: `${(100 * caixa.left) / folha.largura}%`, top: `${(100 * caixa.top) / folha.altura}%`, width: `${(100 * caixa.width) / folha.largura}%`, height: `${(100 * caixa.height) / folha.altura}%` }}
            />
          ))
        }
      </PaginaDoArquivo>
    </button>
  );
});
