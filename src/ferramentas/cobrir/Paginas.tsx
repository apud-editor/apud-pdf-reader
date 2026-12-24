// AS PÁGINAS DO PDF, uma embaixo da outra, com as palavras para clicar e o lugar para desenhar uma área.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { PaginaDoArquivo, type ArquivoDaLista, type DasOpcoes } from "../index.ts";
import { usarSessao } from "../molde/contexto.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { Areas } from "./Areas.tsx";
import { comOutras, desfazer, refazer, type Escolhas } from "./escolhas.ts";
import type { Folha } from "./folha.ts";
import type { Leituras } from "./leituras.ts";
import { Palavras, type Alvo } from "./Palavras.tsx";
import type { Area, Tarjas } from "./tarjas.ts";
import css from "./Cobrir.module.css";

/** A do protótipo. Numa janela estreita, a página encolhe. */
const LARGURA = 640;
const NENHUMA_AREA: readonly Area[] = [];

/** `mexendo`: um nome igual ao da vez passada junta as duas numa coisa só, na hora de desfazer. */
export type Mexer = (faz: (tarjas: Tarjas, folhas: readonly Folha[]) => Tarjas, mexendo?: string) => void;

export const paginasDe = (leituras: Leituras) =>
  function Paginas({ arquivos: [arquivo], opcoes, mudar, desligada }: DasOpcoes<Escolhas>) {
    const leitura = usarLoja(leituras.loja);
    const lugar = useRef<HTMLDivElement>(null);
    const largura = usarLargura(lugar);
    const [alvo, setAlvo] = useState<Alvo | null>(null);
    const { modo, tarjas } = opcoes;
    const folhas = leitura && leitura.arquivo.caminho === arquivo!.caminho ? leitura.folhas : [];

    // O que muda a cada clique entra por aqui: assim só se refaz a página em que algo mudou.
    const agora = useRef({ opcoes, mudar, folhas });
    agora.current = { opcoes, mudar, folhas };
    const mexer = useCallback<Mexer>((faz, mexendo) => {
      const { opcoes, mudar, folhas } = agora.current;
      mudar(comOutras(opcoes, faz(opcoes.tarjas, folhas), mexendo));
    }, []);

    // Também com o foco no painel: a pessoa marca "Nomes" lá e desfaz sem sair de onde está.
    useEffect(() => {
      const tecla = (e: globalThis.KeyboardEvent) => {
        const letra = e.key.toLowerCase();
        if (!(e.ctrlKey || e.metaKey) || e.altKey || (letra !== "z" && letra !== "y")) return;
        // No campo de escrever, desfazer é o que se escreveu.
        if (e.target instanceof HTMLInputElement && e.target.type === "text" && e.target.value) return;
        e.preventDefault();
        const { opcoes, mudar } = agora.current;
        mudar(letra === "z" && !e.shiftKey ? desfazer(opcoes) : refazer(opcoes));
      };
      window.addEventListener("keydown", tecla);
      return () => window.removeEventListener("keydown", tecla);
    }, []);

    return (
      <div ref={lugar} className={css.paginas}>
        {largura > 0 &&
          todasAsPaginas(arquivo!.paginas).map((numero) => (
            <PaginaDoArquivo key={numero} arquivo={arquivo!} numero={numero} largura={largura}>
              <PorCima
                arquivo={arquivo!}
                numero={numero}
                largura={largura}
                ultima={numero === arquivo!.paginas}
                folha={folhas[numero - 1]}
                cobertas={tarjas.palavras.get(numero - 1)?.quais}
                areas={tarjas.areas.some((a) => a.pagina === numero - 1) ? tarjas.areas : NENHUMA_AREA}
                modo={modo}
                desligada={desligada}
                alvo={alvo?.pagina === numero ? alvo : null}
                aoIr={setAlvo}
                mexer={mexer}
              />
            </PaginaDoArquivo>
          ))}
      </div>
    );
  };

interface DaPagina {
  arquivo: ArquivoDaLista;
  /** A partir de 1. */
  numero: number;
  largura: number;
  ultima: boolean;
  /** Falta enquanto não se leu. */
  folha: Folha | undefined;
  cobertas: ReadonlySet<number> | undefined;
  areas: readonly Area[];
  modo: Escolhas["modo"];
  desligada: boolean;
  alvo: Alvo | null;
  aoIr: (alvo: Alvo) => void;
  mexer: Mexer;
}

const PorCima = memo(function PorCima({ arquivo: { caminho, senha }, numero, largura, ultima, folha, cobertas, areas, modo, desligada, alvo, aoIr, mexer }: DaPagina) {
  const sessao = usarSessao();
  const lugar = useRef<HTMLDivElement>(null);
  const perto = usarPerto(lugar);
  const [pagina, setPagina] = useState<Pagina | null>(null);

  useEffect(() => {
    if (!perto || pagina) return;
    let vale = true;
    // Uma página estragada fica em branco: não há o que cobrir nela.
    void sessao.medidas({ caminho, senha }, numero).then((p) => vale && setPagina(p), () => {});
    return () => void (vale = false);
  }, [sessao, caminho, senha, numero, perto, pagina]);

  // O teclado vem de outra página: ela aparece, e as palavras põem o foco onde é preciso.
  useEffect(() => {
    if (alvo && !perto) lugar.current?.scrollIntoView({ block: "center" });
  }, [alvo, perto]);

  const escala = pagina ? largura / tamanhoNaTela(pagina, 1).largura : 0;
  return (
    <div ref={lugar} className={css.porCima} data-folha="" role="group" aria-label={`Página ${numero}`}>
      {perto && pagina && (
        <>
          {folha && (
            <Palavras folha={folha} pagina={pagina} escala={escala} ultima={ultima} cobertas={cobertas} parada={desligada || modo === "area"} alvo={alvo} aoIr={aoIr} mexer={mexer} />
          )}
          <Areas areas={areas} pagina={pagina} escala={escala} desenhar={modo === "area" && !desligada} desligada={desligada} mexer={mexer} />
        </>
      )}
    </div>
  );
});

/** Uma página longe da vista não gasta centenas de botões. */
function usarPerto(lugar: RefObject<HTMLElement | null>): boolean {
  const [perto, setPerto] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return setPerto(true);
    const olho = new IntersectionObserver(([e]) => setPerto(e!.isIntersecting), { root: lugar.current!.closest("[data-rola]"), rootMargin: "400px" });
    olho.observe(lugar.current!);
    return () => olho.disconnect();
  }, [lugar]);
  return perto;
}

function usarLargura(lugar: RefObject<HTMLElement | null>): number {
  const [largura, setLargura] = useState(typeof ResizeObserver === "undefined" ? LARGURA : 0);
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const mede = () => setLargura(Math.min(LARGURA, Math.floor(lugar.current!.clientWidth)));
    mede();
    const olha = new ResizeObserver(mede);
    olha.observe(lugar.current!);
    return () => olha.disconnect();
  }, [lugar]);
  return largura;
}
