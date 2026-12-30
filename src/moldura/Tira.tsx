import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Abelha } from "../marca/Abelha.tsx";
import { BotaoDeIcone } from "../pecas/Botao.tsx";
import { usarDica } from "../pecas/Dica.tsx";
import { Icone } from "../pecas/icones.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { janelaDoPrograma } from "../ponte/janela.ts";
import { ativarAba, fecharAba, INICIO, moverAba, semPdf, usarAbas, type AbaDePdf } from "./abas.ts";
import { escolherEAbrir } from "./abrir.ts";
import { alternarLateral } from "./lateral-aberta.ts";
import { NOME_E_VERSAO } from "./versao.ts";
import css from "./Tira.module.css";

export const idDaAba = (id: string) => `aba-${id}`;
export const idDoPainel = (id: string) => `painel-${id}`;

/**
 * O alto da janela. Ela é nossa, e não a do Windows: por isso `data-tauri-drag-region`, que faz o que não é botão arrastar
 * a janela e, com dois cliques, maximizar.
 */
export function Tira({ lateral }: { lateral: "aberta" | "fina" | null }) {
  const { pdfs, ativa } = usarAbas();
  const marca = usarDica({ nome: NOME_E_VERSAO });

  return (
    <header className={css.tira} data-tauri-drag-region="deep">
      {lateral ? (
        <span className={css.recolher}>
          <BotaoDeIcone
            nome={lateral === "fina" ? "Abrir a barra lateral" : "Recolher a barra lateral"}
            icone="paginas-e-sumario"
            onClick={alternarLateral}
          />
        </span>
      ) : (
        <span className={css.abelha} {...marca.dono}>
          <Abelha tamanho={26} titulo="Apud PDF Reader" />
          {marca.dica}
        </span>
      )}
      <Lista pdfs={pdfs} ativa={ativa} />
      <BotaoDeIcone nome="Abrir outro PDF" atalho="Ctrl+O" icone="adicionar" onClick={() => void escolherEAbrir()} />
      <span className={css.vao} />
      <BotoesDaJanela />
    </header>
  );
}

interface Arrasto {
  id: string;
  anda: number;
  /** Quanto as vizinhas se afastam: a largura da aba arrastada e o vão. */
  passo: number;
  de: number;
  para: number;
}

const FOLGA = 4;

function Lista({ pdfs, ativa }: { pdfs: readonly AbaDePdf[]; ativa: string }) {
  const lista = useRef<HTMLDivElement>(null);
  const rolo = useRef<HTMLDivElement>(null);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const pegou = useRef<{ id: string; x: number; rolagem: number; meios: number[]; passo: number; de: number } | null>(null);
  const arrastou = useRef(false);
  usarAtalhos({ Esc: () => solta(false) }, !!arrasto);

  /** A aba da frente fica à vista quando a janela muda de tamanho, a menos que a pessoa tenha rolado as abas para longe dela. */
  const seguir = useRef(true);
  const daFrente = () => rolo.current!.querySelector("[aria-selected=true]")?.parentElement;
  const mostrarADaFrente = () => daFrente()?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  const estaAVista = () => {
    const aba = daFrente()?.getBoundingClientRect();
    const fila = rolo.current!.getBoundingClientRect();
    // Um ponto de folga: ampliado, o Windows não dá medidas inteiras.
    return !aba || (aba.left >= fila.left - 1 && aba.right <= fila.right + 1);
  };

  // O que não cabe esmaece na beirada em que continua.
  useLayoutEffect(() => {
    const r = rolo.current!;
    const mede = () => {
      r.toggleAttribute("data-antes", r.scrollLeft > 1);
      r.toggleAttribute("data-depois", r.scrollLeft + r.clientWidth < r.scrollWidth - 1);
    };
    mede();
    let largura = r.clientWidth;
    const rolou = () => {
      // Se a largura mudou, quem rolou foi a janela, e não a pessoa.
      if (r.clientWidth === largura) seguir.current = estaAVista();
      mede();
    };
    const mudouDeTamanho = () => {
      largura = r.clientWidth;
      if (seguir.current) mostrarADaFrente();
      else seguir.current = estaAVista();
      mede();
    };
    r.addEventListener("scroll", rolou);
    const tamanho = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mudouDeTamanho);
    tamanho?.observe(r);
    return () => {
      r.removeEventListener("scroll", rolou);
      tamanho?.disconnect();
    };
  }, [pdfs]);

  useEffect(() => {
    seguir.current = true;
    mostrarADaFrente();
  }, [ativa, pdfs.length]);

  const pega = (e: PointerEvent, id: string, de: number) => {
    arrastou.current = false;
    if (e.button !== 0) return;
    const pecas = [...rolo.current!.children].map((x) => x.getBoundingClientRect());
    pegou.current = {
      id,
      x: e.clientX,
      rolagem: rolo.current!.scrollLeft,
      meios: pecas.map((p) => p.left + p.width / 2),
      passo: pecas[de]!.width + FOLGA,
      de,
    };
  };

  const arrasta = (e: PointerEvent) => {
    const p = pegou.current;
    if (!p) return;
    const anda = e.clientX - p.x + rolo.current!.scrollLeft - p.rolagem;
    if (!arrasto) {
      if (Math.abs(anda) < 4) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      arrastou.current = true;
    }
    const meio = p.meios[p.de]! + anda;
    const para = p.meios.filter((m, i) => i !== p.de && (i < p.de ? m < meio + p.passo / 2 - FOLGA : m < meio + p.passo / 2)).length;
    setArrasto({ id: p.id, anda, passo: p.passo, de: p.de, para });
  };

  function solta(vale: boolean) {
    pegou.current = null;
    if (arrasto && vale) moverAba(arrasto.id, arrasto.para);
    setArrasto(null);
  }

  const desvio = (id: string, i: number): number => {
    if (!arrasto) return 0;
    if (id === arrasto.id) return arrasto.anda;
    if (i > arrasto.de && i <= arrasto.para) return -arrasto.passo;
    if (i < arrasto.de && i >= arrasto.para) return arrasto.passo;
    return 0;
  };

  // As setas andam entre as abas; o Enter e o Espaço vão para ela; o Delete fecha.
  const tecla = (e: KeyboardEvent) => {
    const todas = [...lista.current!.querySelectorAll<HTMLElement>("[role=tab]")];
    const i = todas.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    if (e.key === "ArrowRight") todas[(i + 1) % todas.length]!.focus();
    else if (e.key === "ArrowLeft") todas.at(i - 1)!.focus();
    else if (e.key === "Home") todas[0]!.focus();
    else if (e.key === "End") todas.at(-1)!.focus();
    else if (e.key === "Delete" && i > 0) {
      (todas[i + 1] ?? todas[i - 1])!.focus();
      fecharAba(pdfs[i - 1]!.id);
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={lista} className={css.lista} onKeyDown={tecla}>
      {/* A lista das abas só pode ter abas. O "Fechar" mora em cima da sua, na tela, mas fica fora desta lista. */}
      <span role="tablist" aria-label="Abas" className={css.asAbas} aria-owns={[INICIO, ...pdfs.map((p) => p.id)].map(idDaAba).join(" ")} />
      <span className={`${css.aba} ${css.inicio} ${ativa === INICIO ? css.ativa : ""}`}>
        <button
          type="button"
          role="tab"
          id={idDaAba(INICIO)}
          aria-controls={idDoPainel(INICIO)}
          aria-selected={ativa === INICIO}
          tabIndex={ativa === INICIO ? 0 : -1}
          onClick={() => ativarAba(INICIO)}
        >
          <Icone nome="inicio" tamanho={18} />
          Início
        </button>
      </span>
      <div
        ref={rolo}
        className={`${css.rolo} ${arrasto ? css.arrastando : ""}`}
        onWheel={(e) => {
          // Com Ctrl é a pinça, ou o zoom: não move as abas.
          if (!e.ctrlKey) rolo.current!.scrollLeft += e.deltaY;
        }}
      >
        {pdfs.map((aba, i) => (
          <Aba
            key={aba.id}
            aba={aba}
            ativa={aba.id === ativa}
            naMao={arrasto?.id === aba.id}
            desvio={desvio(aba.id, i)}
            aoPegar={(e) => pega(e, aba.id, i)}
            aoArrastar={arrasta}
            aoSoltar={solta}
            aoClicar={() => !arrastou.current && ativarAba(aba.id)}
          />
        ))}
      </div>
    </div>
  );
}

interface DaAba {
  aba: AbaDePdf;
  ativa: boolean;
  naMao: boolean;
  desvio: number;
  aoPegar: (e: PointerEvent) => void;
  aoArrastar: (e: PointerEvent) => void;
  aoSoltar: (vale: boolean) => void;
  aoClicar: () => void;
}

const cortado = (dono: HTMLElement) => {
  const nome = dono.querySelector("[data-nome]")!;
  return nome.scrollWidth > nome.clientWidth;
};

function Aba({ aba, ativa, naMao, desvio, aoPegar, aoArrastar, aoSoltar, aoClicar }: DaAba) {
  const nome = semPdf(aba.nome);
  const { dono, dica } = usarDica({ nome, quando: cortado });
  return (
    <span
      className={`${css.aba} ${ativa ? css.ativa : ""} ${naMao ? css.naMao : ""}`}
      style={desvio ? { transform: `translateX(${desvio}px)` } : undefined}
      // O botão do meio fecha, também em cima do ✕. Sem barrar o `mousedown`, o Windows liga a rolagem automática.
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onAuxClick={(e) => e.button === 1 && fecharAba(aba.id)}
    >
      <button
        type="button"
        role="tab"
        id={idDaAba(aba.id)}
        aria-controls={idDoPainel(aba.id)}
        aria-selected={ativa}
        aria-keyshortcuts="Delete"
        tabIndex={ativa ? 0 : -1}
        {...dono}
        onPointerDown={(e) => {
          dono.onPointerDown();
          aoPegar(e);
        }}
        onPointerMove={aoArrastar}
        onPointerUp={() => aoSoltar(true)}
        onPointerCancel={() => aoSoltar(false)}
        onClick={aoClicar}
      >
        <span data-nome className={css.nome}>
          {nome}
        </span>
      </button>
      {/* Nas outras abas, só aparece com o mouse em cima. Barrar o `mousedown` deixa o foco onde a pessoa lia. */}
      <button
        type="button"
        className={css.fechar}
        aria-label={`Fechar ${nome}`}
        tabIndex={-1}
        onMouseDown={(e) => !ativa && e.preventDefault()}
        // O dedo não passa por cima antes de tocar: o ✕ de trás ele não viu, e só queria ir até a aba.
        onClick={(e) => (!ativa && (e.nativeEvent as globalThis.PointerEvent).pointerType === "touch" ? ativarAba(aba.id) : fecharAba(aba.id))}
      >
        <Icone nome="fechar" tamanho={16} />
      </button>
      {dica}
    </span>
  );
}

function BotoesDaJanela() {
  const [maximizada, setMaximizada] = useState(false);
  useEffect(() => janelaDoPrograma.ouvirMaximizada(setMaximizada), []);
  return (
    <div className={css.janela}>
      <BotaoDaJanela nome="Minimizar" traco="M1 6H11" aoClicar={janelaDoPrograma.minimizar} />
      <BotaoDaJanela
        nome={maximizada ? "Restaurar" : "Maximizar"}
        traco={maximizada ? "M3.5 3.5V1.5H10.5V8.5H8.5M1.5 3.5H8.5V10.5H1.5Z" : "M1.5 1.5H10.5V10.5H1.5Z"}
        aoClicar={janelaDoPrograma.alternarMaximizar}
      />
      <BotaoDaJanela nome="Fechar" traco="M1.5 1.5L10.5 10.5M10.5 1.5L1.5 10.5" aoClicar={janelaDoPrograma.fechar} />
    </div>
  );
}

function BotaoDaJanela({ nome, traco, aoClicar }: { nome: string; traco: string; aoClicar: () => void }) {
  const { dono, dica } = usarDica({ nome });
  return (
    <>
      <button type="button" aria-label={nome} onClick={aoClicar} {...dono}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
          <path d={traco} />
        </svg>
      </button>
      {dica}
    </>
  );
}
