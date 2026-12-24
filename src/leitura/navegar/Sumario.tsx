import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { ItemDoSumario } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { Icone } from "../../pecas/icones.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { comandosDe } from "../comandos.ts";
import { mesaDe } from "../mesa.ts";
import { saltar } from "../saltar.ts";
import { mesaDoTexto } from "../so-texto/mesa-do-texto.ts";
import { painelDe, trazer, usarAcompanhar } from "./painel.ts";
import { abertosNoComeco, achatar, aVista, noAtual, type Linha, type No } from "./sumario.ts";
import css from "./Painel.module.css";

/** Um salto põe o título a 90 pixels do alto: a linha da leitura fica logo abaixo dele. */
const LINHA = 110;
/** O que dura a rolagem mansa de um salto. */
const CHEGOU = 900;

/** A linha da leitura: na folha, ou no ponto dela que se lê no "Só o texto". */
function ondeSeLe({ pdf }: Leitura): Linha | null {
  const texto = mesaDoTexto(pdf);
  if (texto.aberto.ler()) return texto.linhaNaFolha();
  const f = mesaDe(pdf).folhaNoPonto({ x: 0, y: LINHA });
  return f && { pagina: f.pagina, y: f.dentro.y, escala: f.escala };
}

/** O item em que a pessoa está. Depois de um clique, é o clicado, mesmo que o fim do PDF não o deixe subir até o alto. */
function usarAtual(leitura: Leitura, nos: readonly No[]) {
  const clicado = useRef<{ no: No; ate: number } | null>(null);
  const antes = useRef<{ vista: unknown; no: No | null }>({ vista: null, no: null });
  const comandos = comandosDe(leitura);
  const [, refaz] = useState(0);
  const atual = useSyncExternalStore(comandos.ouvir, () => {
    const vista = comandos.vista();
    if (antes.current.vista !== vista) {
      if (clicado.current && performance.now() > clicado.current.ate) clicado.current = null;
      const linha = ondeSeLe(leitura);
      const no = clicado.current?.no ?? (linha && noAtual(nos, linha));
      antes.current = { vista, no };
    }
    return antes.current.no;
  });
  const clicou = useCallback((no: No) => {
    clicado.current = { no, ate: performance.now() + CHEGOU };
    antes.current = { ...antes.current, no };
    refaz((n) => n + 1);
  }, []);
  return [atual, clicou] as const;
}

export function Sumario({ leitura, itens }: { leitura: Leitura; itens: readonly ItemDoSumario[] }) {
  const loja = painelDe(leitura.pdf);
  const nos = useMemo(() => achatar(itens), [itens]);
  const escolhidos = usarLoja(loja).abertos;
  const abertos = useMemo(() => escolhidos ?? abertosNoComeco(nos), [escolhidos, nos]);
  const linhas = useMemo(() => aVista(nos, abertos), [nos, abertos]);
  const comNiveis = useMemo(() => nos.some((n) => n.temFilhos), [nos]);
  const lista = useRef<HTMLDivElement>(null);

  const [onde, clicou] = usarAtual(leitura, nos);
  // Dentro de um item fechado, a marca fica nele.
  const visiveis = useMemo(() => new Set(linhas), [linhas]);
  let atual = onde;
  while (atual && !visiveis.has(atual)) atual = atual.pai;

  const linhaDe = (no: No | null) => (no && lista.current?.querySelector<HTMLElement>(`[data-no="${no.id}"]`)) || null;
  usarAcompanhar(lista, atual, () => {
    const el = linhaDe(atual);
    return el && { topo: el.offsetTop, altura: el.offsetHeight };
  });

  const abre = useCallback(
    (no: No, sim: boolean) =>
      loja.mudar((p) => {
        const agora = new Set(p.abertos ?? abertosNoComeco(nos));
        if (sim) agora.add(no.id);
        else agora.delete(no.id);
        return { ...p, abertos: agora };
      }),
    [loja, nos],
  );
  const vai = useCallback(
    (no: No) => {
      if (!no.lugar) return;
      clicou(no);
      saltar(leitura, no.lugar, { manso: true });
    },
    [leitura, clicou],
  );

  /** A que o Tab alcança: a atual, ou a que as setas escolheram. */
  const [focado, setFocado] = useState<No | null>(null);
  const daVez = focado && visiveis.has(focado) ? focado : (atual ?? linhas[0]!);
  const andou = useRef(false);
  useLayoutEffect(() => {
    if (!andou.current) return;
    andou.current = false;
    const el = linhaDe(focado);
    if (!el) return;
    el.focus({ preventScroll: true });
    trazer(lista.current!, el.offsetTop, el.offsetHeight, "perto");
  });
  const foca = (no: No | undefined | null) => {
    if (!no) return;
    andou.current = true;
    setFocado(no);
  };
  const tecla = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.shiftKey) return;
    const i = linhas.indexOf(daVez);
    const aberto = abertos.has(daVez.id);
    const faz: Record<string, () => void> = {
      ArrowDown: () => foca(linhas[i + 1]),
      ArrowUp: () => foca(linhas[i - 1]),
      Home: () => foca(linhas[0]),
      End: () => foca(linhas.at(-1)),
      ArrowRight: () => daVez.temFilhos && (aberto ? foca(linhas[i + 1]) : abre(daVez, true)),
      ArrowLeft: () => (daVez.temFilhos && aberto ? abre(daVez, false) : foca(daVez.pai)),
      Enter: () => vai(daVez),
      " ": () => vai(daVez),
    };
    if (!faz[e.key]) return;
    e.preventDefault();
    faz[e.key]!();
  };

  return (
    <div
      ref={lista}
      className={css.lista}
      role="tree"
      aria-label="Sumário"
      onKeyDown={tecla}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocado(null)}
    >
      {linhas.map((no) => (
        <Item key={no.id} no={no} comNiveis={comNiveis} aberto={abertos.has(no.id)} atual={no === atual} daVez={no === daVez} vai={vai} abre={abre} foca={setFocado} />
      ))}
    </div>
  );
}

interface DoItem {
  no: No;
  comNiveis: boolean;
  aberto: boolean;
  atual: boolean;
  daVez: boolean;
  vai: (no: No) => void;
  abre: (no: No, sim: boolean) => void;
  foca: (no: No) => void;
}

const Item = memo(function Item({ no, comNiveis, aberto, atual, daVez, vai, abre, foca }: DoItem) {
  return (
    <div
      role="treeitem"
      className={css.item}
      aria-level={no.nivel}
      aria-posinset={no.posicao}
      aria-setsize={no.irmaos}
      aria-expanded={no.temFilhos ? aberto : undefined}
      aria-current={atual || undefined}
      aria-disabled={!no.lugar || undefined}
      aria-label={no.lugar ? `${no.titulo}, página ${no.lugar.pagina}` : no.titulo}
      tabIndex={daVez ? 0 : -1}
      data-no={no.id}
      // Do quinto nível em diante o recuo não cresce: o título ficaria sem lugar.
      style={{ paddingLeft: 10 + Math.min(no.nivel - 1, 4) * 16 }}
      onFocus={() => foca(no)}
      onClick={() => vai(no)}
    >
      {comNiveis && (
        <span
          className={css.seta}
          data-aberto={aberto || undefined}
          onClick={(e) => {
            if (!no.temFilhos) return;
            e.stopPropagation();
            abre(no, !aberto);
          }}
        >
          {no.temFilhos && <Icone nome="seta-direita" tamanho={14} />}
        </span>
      )}
      <span className={css.titulo}>{no.titulo}</span>
      {no.lugar && <span className={css.numeroDaPagina}>{no.lugar.pagina}</span>}
    </div>
  );
});
