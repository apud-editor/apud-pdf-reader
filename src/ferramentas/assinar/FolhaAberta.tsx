// A PÁGINA NO MEIO, com as assinaturas para arrastar. Na conta delas, tudo é em 1/72 de polegada (conta.ts); aqui vira pixels.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { arrastar, pontoNaFolha } from "../../anotacoes/area/arrastar.ts";
import { mover, passoDaSeta, type Folha } from "../../anotacoes/area/quadro-novo.ts";
import { tamanhoNaTela, type Caixa } from "../../leitura/medidas.ts";
import { usarBarra } from "../../pecas/barra.ts";
import { BotaoDeBarra, BotaoDeIcone, FioEmPe } from "../../pecas/Botao.tsx";
import { falar } from "../../pecas/falar.tsx";
import { PaginaDoArquivo, type ArquivoDaLista, type DasOpcoes } from "../index.ts";
import { CM, esticar, mudarTamanho, nova } from "./conta.ts";
import { comOutras, daPagina, DAS_OUTRAS, levar, por, tirar, type Escolhas, type Posta } from "./escolhas.ts";
import { enderecoDe } from "./imagem.ts";
import type { Medida } from "./Mesa.tsx";
import css from "./Mesa.module.css";

/** A do protótipo. Numa janela estreita, a página encolhe. */
const LARGURA = 640;
/** Menos que isto, em pixels, foi um clique, e não um arrasto. */
const TREMIDA = 3;
/** Da assinatura até a moldura. */
const FOLGA = { deLado: 8, doAlto: 6 };
/** Da moldura até a barrinha, e da barrinha até a beirada do que se vê. No alto há o botão "Ferramentas". */
const ENTRE = 10;
const DA_BEIRADA = { alto: 52, resto: 8 };

const CANTOS = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
] as const;
type Canto = (typeof CANTOS)[number];

interface Props extends Pick<DasOpcoes<Escolhas>, "opcoes" | "mudar" | "desligada"> {
  arquivo: ArquivoDaLista;
  /** A partir de 1. */
  numero: number;
  medida: Medida;
}

export function FolhaAberta({ arquivo, numero, medida, opcoes, mudar, desligada }: Props) {
  const rola = useRef<HTMLElement>(null);
  const naTela = useRef<HTMLDivElement>(null);
  const largura = usarLargura(rola);
  const pagina = medida === "estragada" ? null : medida;
  const folha = pagina && tamanhoNaTela(pagina, 1);
  const escala = folha ? largura / folha.largura : 0;
  /** Onde está a que se arrasta agora: só vale para todos quando a pessoa solta. */
  const [levando, setLevando] = useState<{ id: number; caixa: Caixa } | null>(null);

  const { nasPaginas, escolhida, pedida } = opcoes;
  const daqui = folha ? daPagina(nasPaginas, numero, folha).map((p) => (p.id === levando?.id ? { ...p, caixa: levando.caixa } : p)) : [];

  // A que o painel pediu vai para o meio do que se vê, já escolhida e com o foco.
  const focar = useRef<number | null>(null);
  const atendida = useRef<typeof pedida>(null);
  useEffect(() => {
    if (!pedida || pedida === atendida.current || medida === null || !largura) return;
    atendida.current = pedida;
    if (!folha) return mudar({ pedida: null });
    const meio = meioDaVista(naTela.current!, rola.current!, escala);
    const posta = por(nasPaginas, { ...pedida, pagina: numero, caixa: nova(pedida.imagem, pedida.qual, meio, folha) }, folha);
    focar.current = posta.id;
    mudar({ ...comOutras(opcoes, posta.nasPaginas), escolhida: posta.id, pedida: null });
  });
  useEffect(() => {
    if (focar.current === null || focar.current !== escolhida) return;
    focar.current = null;
    naTela.current!.querySelector<HTMLElement>(`[data-posta="${escolhida}"] > button`)?.focus();
  }, [escolhida]);

  // Um clique fora solta a escolha.
  const soltar = useRef(() => {});
  soltar.current = () => mudar({ escolhida: null });
  const haEscolhida = escolhida !== null;
  useEffect(() => {
    if (!haEscolhida) return;
    const fora = (e: globalThis.PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest("[data-posta], [data-barrinha]"))) soltar.current();
    };
    window.addEventListener("pointerdown", fora);
    return () => window.removeEventListener("pointerdown", fora);
  }, [haEscolhida]);

  const escolher = ({ id, qual }: Posta) => id !== escolhida && mudar({ escolhida: id, lugar: qual });
  const mudou = (p: Posta, caixa: Caixa, mexendo?: string) => mudar({ ...comOutras(opcoes, levar(nasPaginas, p.id, caixa, folha!), mexendo), escolhida: p.id, lugar: p.qual });
  const sair = (p: Posta) => {
    // O que tinha o foco some: ele passa para a miniatura desta página.
    if (naTela.current!.contains(document.activeElement)) naTela.current!.closest(`.${css.mesa}`)!.querySelector<HTMLElement>("[data-pagina][aria-current]")?.focus({ preventScroll: true });
    mudar({ ...comOutras(opcoes, tirar(nasPaginas, p.id, numero)), escolhida: null });
  };

  const pegar = (p: Posta, canto: Canto | null) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || desligada) return;
    // Sem isto, o navegador começaria a arrastar a imagem. O foco tem de ir à mão.
    e.preventDefault();
    e.currentTarget.closest("[data-posta]")!.querySelector("button")!.focus({ preventScroll: true });
    escolher(p);
    const de = pontoNaFolha(naTela.current!, e);
    let caixa: Caixa | null = null;
    arrastar(e.nativeEvent, e.currentTarget, {
      move: (ate) => {
        const [dx, dy] = [ate.x - de.x, ate.y - de.y];
        if (!caixa && Math.hypot(dx, dy) < TREMIDA) return;
        caixa = canto ? esticar(p.caixa, canto, dx / escala, dy / escala, folha!) : mover(p.caixa, dx / escala, dy / escala, folha!);
        setLevando({ id: p.id, caixa });
      },
      fim: (desistiu) => {
        setLevando(null);
        if (caixa && !desistiu) aoSoltar.current(p, caixa);
      },
    });
  };
  // Entre pegar e soltar, a tela já se refez: vale o que ela sabe agora.
  const aoSoltar = useRef(mudou);
  aoSoltar.current = mudou;

  const tecla = (p: Posta) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      return sair(p);
    }
    if (e.key === "Escape" && haEscolhida) {
      e.stopPropagation();
      return soltar.current();
    }
    const passo = passoDaSeta(e);
    if (!passo || e.altKey || e.metaKey) return;
    e.preventDefault();
    const [dx, dy] = [passo.x / escala, passo.y / escala];
    const r = p.caixa.width / p.caixa.height;
    const cresce = dx || dy * r;
    const caixa = e.shiftKey ? esticar(p.caixa, { x: 1, y: 1 }, cresce, cresce / r, folha!) : mover(p.caixa, dx, dy, folha!);
    mudou(p, caixa, `levar ${p.id}`);
    falar(e.shiftKey ? `${emCm(caixa.width)} de largura` : `${emCm(caixa.left)} da esquerda, ${emCm(caixa.top)} do alto`);
  };

  return (
    <section ref={rola} aria-label={`Página ${numero}`} className={css.rola} data-rola="">
      {largura > 0 && (
        <PaginaDoArquivo arquivo={arquivo} numero={numero} largura={largura}>
          <div ref={naTela} className={css.folha} data-folha="">
            {daqui.map((p) => (
              <Peca key={p.id} posta={p} escala={escala} escolhida={p.id === escolhida} desligada={desligada} aoEscolher={() => escolher(p)} aoPegar={(canto) => pegar(p, canto)} aoTeclar={tecla(p)}>
                {p.id === escolhida && folha && !desligada && (
                  <Barrinha
                    posta={p}
                    escala={escala}
                    folha={folha}
                    rola={rola}
                    parada={!!levando}
                    aoMudar={(maior) => mudou(p, mudarTamanho(p.caixa, maior, folha), `tamanho ${p.id}`)}
                    aoTirar={() => sair(p)}
                    aoSair={() => {
                      naTela.current!.querySelector<HTMLElement>(`[data-posta="${p.id}"] > button`)?.focus({ preventScroll: true });
                      soltar.current();
                    }}
                  />
                )}
              </Peca>
            ))}
          </div>
        </PaginaDoArquivo>
      )}
    </section>
  );
}

const emCm = (pontos: number) => `${(pontos / CM).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} cm`;

/** Em pontos da folha. */
function meioDaVista(folha: Element, janela: HTMLElement, escala: number) {
  const [f, v] = [folha.getBoundingClientRect(), janela.getBoundingClientRect()];
  const meio = (de: number, ate: number, vDe: number, vAte: number) => (Math.max(de, vDe) + Math.min(ate, vAte)) / 2 - de;
  return { x: meio(f.left, f.right, v.left, v.right) / escala, y: meio(f.top, f.bottom, v.top, v.bottom) / escala };
}

interface DaPeca {
  posta: Posta;
  escala: number;
  escolhida: boolean;
  desligada: boolean;
  aoEscolher: () => void;
  aoPegar: (canto: Canto | null) => (e: PointerEvent<HTMLElement>) => void;
  aoTeclar: (e: KeyboardEvent<HTMLElement>) => void;
  children: React.ReactNode;
}

function Peca({ posta: { id, qual, imagem, caixa }, escala, escolhida, desligada, aoEscolher, aoPegar, aoTeclar, children }: DaPeca) {
  const nome = qual === "assinatura" ? "Sua assinatura" : id === DAS_OUTRAS ? "Sua rubrica, igual nas outras páginas" : "Sua rubrica";
  const { left, top, width, height } = caixa;
  return (
    <>
      <div data-posta={id} className={`${css.posta} ${escolhida ? css.escolhida : ""}`} style={{ left: left * escala, top: top * escala, width: width * escala, height: height * escala }}>
        <button
          type="button"
          disabled={desligada}
          aria-label={`${nome}. Arraste, ou use as setas, para mudar de lugar`}
          aria-description="Shift com as setas muda o tamanho. Delete tira."
          onPointerDown={aoPegar(null)}
          onFocus={aoEscolher}
          onKeyDown={aoTeclar}
        >
          <img src={enderecoDe(imagem)} alt="" draggable={false} />
        </button>
        {escolhida && !desligada && CANTOS.map((c) => <span key={`${c.x} ${c.y}`} data-canto={`${c.x} ${c.y}`} className={css.canto} onPointerDown={aoPegar(c)} />)}
      </div>
      {children}
    </>
  );
}

interface DaBarrinha {
  posta: Posta;
  escala: number;
  folha: Folha;
  rola: RefObject<HTMLElement | null>;
  /** Enquanto se arrasta, ela só acompanha. */
  parada: boolean;
  aoMudar: (maior: boolean) => void;
  aoTirar: () => void;
  aoSair: () => void;
}

/** Em cima da moldura ou, perto do alto, embaixo dela. Nunca sai do que se vê. */
function Barrinha({ posta: { qual, caixa }, escala, folha, rola, parada, aoMudar, aoTirar, aoSair }: DaBarrinha) {
  const { onKeyDown, ...barra } = usarBarra<HTMLDivElement>();
  const [onde, setOnde] = useState<{ left: number; top: number } | null>(null);
  const { left, top, height } = caixa;

  useLayoutEffect(() => {
    const janela = rola.current!;
    const peca = barra.ref.current!;
    const mede = () => {
      const [f, v] = [peca.closest("[data-folha]")!.getBoundingClientRect(), janela.getBoundingClientRect()];
      const entre = (n: number, de: number, ate: number) => Math.max(de, Math.min(n, ate));
      const doAlto = v.top - f.top + DA_BEIRADA.alto;
      const emCima = top * escala - FOLGA.doAlto - ENTRE - peca.offsetHeight;
      const embaixo = (top + height) * escala + FOLGA.doAlto + ENTRE;
      setOnde({
        left: entre(left * escala - FOLGA.deLado, v.left - f.left + DA_BEIRADA.resto, v.left + janela.clientWidth - f.left - DA_BEIRADA.resto - peca.offsetWidth),
        top: entre(emCima < doAlto ? embaixo : emCima, doAlto, v.top + janela.clientHeight - f.top - DA_BEIRADA.resto - peca.offsetHeight),
      });
    };
    mede();
    janela.addEventListener("scroll", mede, { passive: true });
    window.addEventListener("resize", mede);
    return () => (janela.removeEventListener("scroll", mede), window.removeEventListener("resize", mede));
  }, [barra.ref, rola, left, top, height, escala]);

  const naoMuda = (maior: boolean) => Math.abs(mudarTamanho(caixa, maior, folha).width - caixa.width) < 0.01;
  return (
    <div
      {...barra}
      data-barrinha=""
      aria-label={qual === "assinatura" ? "Assinatura" : "Rubrica"}
      className={css.barrinha}
      style={{ ...onde, visibility: onde ? undefined : "hidden", pointerEvents: parada ? "none" : undefined }}
      onKeyDown={(e) => {
        if (e.key === "Escape") return e.stopPropagation(), aoSair();
        onKeyDown(e);
      }}
    >
      <BotaoDeIcone nome="Diminuir" icone="menos" tamanho={28} disabled={naoMuda(false)} onClick={() => aoMudar(false)} />
      <BotaoDeIcone nome="Aumentar" icone="adicionar" tamanho={28} disabled={naoMuda(true)} onClick={() => aoMudar(true)} />
      <FioEmPe />
      <BotaoDeBarra nome="Tirar" onClick={aoTirar} />
    </div>
  );
}

function usarLargura(lugar: RefObject<HTMLElement | null>): number {
  const [largura, setLargura] = useState(typeof ResizeObserver === "undefined" ? LARGURA : 0);
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const mede = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(lugar.current!);
      setLargura(Math.min(LARGURA, Math.floor(lugar.current!.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight))));
    };
    mede();
    const olha = new ResizeObserver(mede);
    olha.observe(lugar.current!);
    return () => olha.disconnect();
  }, [lugar]);
  return largura;
}
