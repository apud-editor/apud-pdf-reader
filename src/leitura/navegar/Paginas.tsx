import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { CORES, type Anotacao, type Cor } from "../../contratos/anotacoes.ts";
import type { Pagina, PdfAberto } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { usarAparencia, type CorDaPagina } from "../../tema/tema.ts";
import { fotosDe } from "../aparencia/fotos.ts";
import { Pintada } from "../aparencia/Pintada.tsx";
import { comandosDe, useVista } from "../comandos.ts";
import { folhaInteira, tamanhoNaTela } from "../medidas.ts";
import { mesaDe } from "../mesa.ts";
import { saltar } from "../saltar.ts";
import { Miniaturas, type DaLeitura } from "./miniaturas.ts";
import { trazer, usarAcompanhar } from "./painel.ts";
import css from "./Painel.module.css";

/** A miniatura cabe nesta caixa. */
const LARGURA = 112;
const ALTURA = 158;
/** O que há em volta dela: a folga de cima, o número e a folga de baixo. */
const EM_VOLTA = 47;
const ENTRE = 4;
/** O respiro da lista, antes da primeira. */
const EM_CIMA = 6;
const NOMES: Record<Cor, string> = { amarelo: "amarelo", laranja: "laranja", rosa: "rosa", lilas: "lilás", azul: "azul", verde: "verde" };

interface Mini {
  largura: number;
  altura: number;
  /** Pixels por ponto. */
  escala: number;
  folha: Pagina | null;
}

const A4: Mini = { folha: null, largura: LARGURA, altura: ALTURA, escala: LARGURA / 595.28 };

/** O tamanho de cada miniatura. Enquanto não se sabe, o da primeira que chegar. */
function usarMinis(pdf: PdfAberto): readonly Mini[] {
  const [minis, setMinis] = useState<readonly Mini[]>(() => Array.from({ length: pdf.paginas }, () => A4));
  useEffect(() => {
    let vale = true;
    // As folhas já pediram o tamanho de todas ao abrir: isto só o pega de novo.
    const uma = (n: number) =>
      pdf.pagina(n).then(
        (p): Mini => {
          const t = tamanhoNaTela(p, 1);
          const cabe = Math.min(LARGURA / t.largura, ALTURA / t.altura);
          return { folha: p, largura: Math.max(8, Math.round(t.largura * cabe)), altura: Math.max(8, Math.round(t.altura * cabe)), escala: cabe };
        },
        () => null,
      );
    void Promise.all(Array.from({ length: pdf.paginas }, (_, i) => uma(i + 1))).then((todas) => {
      const modelo = todas.find((m) => m) ?? A4;
      if (vale) setMinis(todas.map((m) => m ?? modelo));
    });
    return () => void (vale = false);
  }, [pdf]);
  return minis;
}

/** Depois de a pessoa parar de rolar, espera isto; e por uma folha que não vem, não mais que o outro. */
const PAROU = 150;
const DESISTE = 1500;

function daLeitura(leitura: Leitura, aoMexer: () => void): DaLeitura & { parar: () => void } {
  const mesa = mesaDe(leitura.pdf);
  let mexeu = -Infinity;
  const parar = comandosDe(leitura).ouvir(() => {
    mexeu = performance.now();
    aoMexer();
  });
  return {
    parar,
    ocupada() {
      const faz = performance.now() - mexeu;
      const falta = () =>
        mesa.cena().montadas.some(({ pagina }) => {
          const f = mesa.folha(pagina.numero);
          return f && !f.falhou && (!f.inteira || f.inteira.previa);
        });
      return faz < PAROU || (faz < DESISTE && falta());
    },
    imagem(numero) {
      const inteira = mesa.folha(numero)?.inteira;
      return inteira && !inteira.previa ? inteira.tela : null;
    },
  };
}

/** As cores dos grifos de cada página, na ordem dos menus. */
export function coresPorPagina(lista: readonly Anotacao[]): Map<number, Cor[]> {
  const achadas = new Map<number, Set<Cor>>();
  for (const a of lista) {
    if ((a.tipo !== "grifo" && a.tipo !== "area") || !a.cor) continue;
    achadas.set(a.pagina, (achadas.get(a.pagina) ?? new Set()).add(a.cor));
  }
  return new Map([...achadas].map(([pagina, cores]) => [pagina, CORES.filter((c) => cores.has(c))]));
}

export function Paginas({ leitura }: { leitura: Leitura }) {
  const { pdf, anotacoes } = leitura;
  const lista = useRef<HTMLDivElement>(null);
  const pagina = useVista(leitura, (v) => v.pagina);
  const anotadas = useSyncExternalStore(anotacoes.ouvir, () => anotacoes.lista());
  const cores = useMemo(() => coresPorPagina(anotadas), [anotadas]);
  const minis = usarMinis(pdf);
  const { pagina: cor } = usarAparencia();
  /** Onde começa cada uma; o último é o fim da lista. */
  const topos = useMemo(() => {
    const t = [0];
    for (const m of minis) t.push(t.at(-1)! + m.altura + EM_VOLTA + ENTRE);
    return t;
  }, [minis]);
  const altura = (n: number) => minis[n - 1]!.altura + EM_VOLTA;

  const medidas = useRef(minis);
  medidas.current = minis;
  const [desenho, setDesenho] = useState<Miniaturas | null>(null);
  useEffect(() => {
    const nitidez = Math.min(2, devicePixelRatio || 1);
    const daqui = daLeitura(leitura, () => m.ceder());
    const m = new Miniaturas(pdf, daqui, (n) => {
      const { largura, altura, escala } = medidas.current[n - 1]!;
      return { largura: Math.round(largura * nitidez), altura: Math.round(altura * nitidez), escala: escala * nitidez };
    });
    setDesenho(m);
    return () => {
      daqui.parar();
      m.fechar();
    };
  }, [leitura, pdf]);

  // As que estão na tela, com uma janela de sobra para cada lado.
  const [perto, setPerto] = useState<readonly [number, number]>([1, 0]);
  useLayoutEffect(() => {
    const el = lista.current!;
    const em = (y: number) => {
      let [de, ate] = [0, minis.length - 1];
      while (de < ate) {
        const meio = (de + ate + 1) >> 1;
        if (topos[meio]! <= y) de = meio;
        else ate = meio - 1;
      }
      return de + 1;
    };
    const olha = () => {
      const { scrollTop: y, clientHeight: h } = el;
      const [de, ate] = [em(y - h), em(y + 2 * h)];
      setPerto((p) => (p[0] === de && p[1] === ate ? p : [de, ate]));
      const [primeira, ultima] = [em(y), em(y + h)];
      const longe = (n: number) => (n < primeira ? primeira - n : n > ultima ? n - ultima : 0);
      const quero = Array.from({ length: ate - de + 1 }, (_, i) => de + i);
      desenho?.querer(quero.sort((a, b) => longe(a) - longe(b) || a - b));
    };
    olha();
    el.addEventListener("scroll", olha, { passive: true });
    const mede = new ResizeObserver(olha);
    mede.observe(el);
    return () => {
      el.removeEventListener("scroll", olha);
      mede.disconnect();
    };
  }, [topos, minis, desenho]);

  usarAcompanhar(lista, pagina, () => ({ topo: EM_CIMA + topos[pagina - 1]!, altura: altura(pagina) }));
  // Os tamanhos de verdade chegaram: a lista cresceu ou encolheu, e a atual saiu do lugar.
  useLayoutEffect(() => trazer(lista.current!, EM_CIMA + topos[pagina - 1]!, altura(pagina), "ja-no-meio"), [topos]);

  /** A que o Tab alcança: a atual, ou a que as setas escolheram. */
  const [focada, setFocada] = useState<number | null>(null);
  const daVez = focada ?? pagina;
  const andou = useRef(false);
  useLayoutEffect(() => {
    if (!andou.current || focada === null) return;
    andou.current = false;
    lista.current!.querySelector<HTMLElement>(`[data-mini="${focada}"]`)?.focus({ preventScroll: true });
  }, [focada]);
  const tecla = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.shiftKey) return;
    const porJanela = Math.max(1, Math.floor(lista.current!.clientHeight / (altura(daVez) + ENTRE)));
    const para = { ArrowDown: daVez + 1, ArrowUp: daVez - 1, PageDown: daVez + porJanela, PageUp: daVez - porJanela, Home: 1, End: pdf.paginas }[e.key];
    if (para === undefined) return;
    e.preventDefault();
    const n = Math.min(pdf.paginas, Math.max(1, para));
    andou.current = n !== daVez;
    trazer(lista.current!, EM_CIMA + topos[n - 1]!, altura(n), "perto");
    setFocada(n);
  };

  const naTela: number[] = [];
  for (let n = perto[0]; n <= perto[1]; n++) naTela.push(n);
  if (daVez < perto[0]) naTela.unshift(daVez);
  else if (daVez > perto[1]) naTela.push(daVez);

  return (
    <div ref={lista} className={css.lista} onKeyDown={tecla} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocada(null)}>
      <ul className={css.minis} style={{ height: topos.at(-1)! - ENTRE }}>
        {naTela.map((n) => (
          <Miniatura
            key={n}
            leitura={leitura}
            numero={n}
            total={pdf.paginas}
            topo={topos[n - 1]!}
            mini={minis[n - 1]!}
            cor={cor}
            atual={n === pagina}
            daVez={n === daVez}
            cores={cores.get(n)}
            desenho={desenho}
          />
        ))}
      </ul>
    </div>
  );
}

interface DaMiniatura {
  leitura: Leitura;
  numero: number;
  total: number;
  topo: number;
  mini: Mini;
  cor: CorDaPagina;
  atual: boolean;
  daVez: boolean;
  cores?: readonly Cor[];
  desenho: Miniaturas | null;
}

const nada = () => () => {};

const Miniatura = memo(function Miniatura({ leitura, numero, total, topo, mini: { folha, largura, altura, escala }, cor, atual, daVez, cores, desenho }: DaMiniatura) {
  const tela = useSyncExternalStore(desenho?.ouvir ?? nada, () => desenho?.tela(numero) ?? null);
  const grifos = cores?.length ? `, com grifo ${cores.map((c) => NOMES[c]).join(", ")}` : "";
  return (
    <li style={{ top: topo }} aria-setsize={total} aria-posinset={numero}>
      <button
        type="button"
        className={css.mini}
        style={{ height: altura + EM_VOLTA }}
        aria-label={`Página ${numero}${grifos}`}
        aria-current={atual || undefined}
        tabIndex={daVez ? 0 : -1}
        data-mini={numero}
        onClick={() => saltar(leitura, { pagina: numero })}
      >
        <span className={css.capa} style={{ width: largura, height: altura }}>
          {tela && folha && <Pintada tela={tela} parte={null} pagina={folha} escala={escala} cor={cor} fotos={fotosDe(tela, folhaInteira(folha), leitura.pdf.fotos?.(numero) ?? null)} />}
        </span>
        <span className={css.numero}>
          {numero}
          {cores?.map((c) => <i key={c} style={{ background: `var(--traco-${c})` }} />)}
        </span>
      </button>
    </li>
  );
});
