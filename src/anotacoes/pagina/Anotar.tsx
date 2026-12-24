import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { abas, ativarAba, fecharAba, guardarAba, semPdf, usarAbas, type AbaDePdf } from "../../moldura/abas.ts";
import { pedidoDeCopia, pedirCopia } from "../../nada-se-perde/pedido.ts";
import { avisar, tirarAviso } from "../../pecas/Aviso.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { focoDe, SEM_FOCO } from "../foco.ts";
import { Barrinha } from "./Barrinha.tsx";
import { Cartao } from "./Cartao.tsx";
import { FecharSemGravar } from "./FecharSemGravar.tsx";
import { desfazer, fecharCartao, grifar, refazer } from "./gestos.ts";
import { vigiarAGravacao } from "./gravacao.ts";
import { foraDaImagem } from "./imagem.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { marcaAtual } from "./marca.ts";
import { sessaoDe } from "./sessao.ts";
import { SelecaoPeloTeclado, type Seta } from "./teclado.ts";
import { trechoSelecionado } from "./trecho.ts";
import css from "./Flutuante.module.css";

interface Props {
  aba: AbaDePdf;
  leitura: Leitura;
  /** As folhas estão na tela. */
  comFolhas: boolean;
  /** O arquivo mudou por fora, e o que faltava já está na versão nova: abre o PDF outra vez, no mesmo lugar. */
  abrirDeNovo: () => void;
}

/** Tudo o que anotar pede em volta das folhas de um PDF aberto. O que vai em cada folha entra pelos encaixes. */
export function Anotar({ aba, leitura, comFolhas, abrirDeNovo }: Props) {
  const loja = leitura.anotacoes instanceof LojaDaAba ? leitura.anotacoes : null;
  return (
    <>
      {loja && <NaImagem leitura={leitura} loja={loja} />}
      {loja && <Gravacao aba={aba} leitura={leitura} loja={loja} abrirDeNovo={abrirDeNovo} />}
      <Desfazer leitura={leitura} />
      {comFolhas && <NasFolhas leitura={leitura} />}
    </>
  );
}

function NaImagem({ leitura, loja }: { leitura: Leitura; loja: LojaDaAba }) {
  // Antes de a primeira imagem ser pedida: senão as páginas se desenhariam duas vezes ao abrir.
  useLayoutEffect(() => {
    const mesa = mesaDe(leitura.pdf);
    const poe = () => mesa.esconder(foraDaImagem(loja));
    poe();
    return loja.ouvir(poe);
  }, [leitura.pdf, loja]);
  return null;
}

const emCampo = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("input, textarea, [contenteditable]");

function Desfazer({ leitura }: { leitura: Leitura }) {
  // Num campo, desfazer é o do próprio texto.
  const fora = (faz: () => void) => (e: KeyboardEvent) => (emCampo(e) ? false : faz());
  usarAtalhos({
    "Ctrl+Z": fora(() => desfazer(leitura)),
    "Ctrl+Y": fora(() => refazer(leitura)),
    "Ctrl+Shift+Z": fora(() => refazer(leitura)),
  });
  return null;
}

/** Quanto se espera calado, ao fechar a aba, antes de dizer que ainda grava. */
const DEMORA = 800;

function Gravacao({ aba, leitura, loja, abrirDeNovo }: { aba: AbaDePdf; leitura: Leitura; loja: LojaDaAba; abrirDeNovo: () => void }) {
  const [perguntando, setPerguntando] = useState(false);
  const naFrente = usarAbas().ativa === aba.id;
  const vigia = useRef<ReturnType<typeof vigiarAGravacao>>(null);
  const deNovo = useRef(abrirDeNovo);
  useEffect(() => {
    deNovo.current = abrirDeNovo;
  });

  const salvarCopia = useCallback(() => {
    ativarAba(aba.id);
    pedirCopia(leitura);
  }, [aba.id, leitura]);
  useEffect(() => {
    const nome = () => (abas().ativa === aba.id ? undefined : semPdf(aba.nome));
    const v = (vigia.current = vigiarAGravacao({ loja, nome, abrirDeNovo: () => deNovo.current(), salvarCopia }));
    return v.parar;
  }, [loja, aba.id, aba.nome, salvarCopia]);
  // Com a janela da cópia aberta, o aviso espera; se a pessoa desistiu dela, ele volta.
  const copiando = usarLoja(pedidoDeCopia) === leitura;
  useEffect(() => {
    if (!copiando) return;
    vigia.current?.esconder();
    return () => vigia.current?.mostrar();
  }, [copiando]);
  // O aviso é um só para todas as abas: com outra na frente, ele diz o nome do PDF.
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) primeira.current = false;
    else vigia.current?.trocarDeAba();
  }, [naFrente]);

  const fechar = useCallback(async () => {
    const id = `gravando-${aba.id}`;
    const relogio = setTimeout(() => avisar({ id, texto: `Gravando as anotações de “${semPdf(aba.nome)}”…` }), DEMORA);
    const gravou = await loja.fechar();
    clearTimeout(relogio);
    tirarAviso(id);
    if (gravou) return fecharAba(aba.id, true);
    ativarAba(aba.id);
    vigia.current?.esconder();
    setPerguntando(true);
  }, [aba.id, aba.nome, loja]);

  useEffect(
    () =>
      guardarAba(aba.id, () => {
        if (!loja.falta()) return true;
        void fechar();
        return false;
      }),
    [aba.id, loja, fechar],
  );

  if (!perguntando) return null;
  return (
    <FecharSemGravar
      nome={semPdf(aba.nome)}
      motivo={loja.motivo()}
      perdeuPaginas={loja.perdeuPaginas()}
      aoFicar={() => {
        setPerguntando(false);
        vigia.current?.mostrar();
      }}
      aoTentar={() => {
        setPerguntando(false);
        void loja.tentarDeNovo().then(fechar);
      }}
      aoCopiar={() => {
        setPerguntando(false);
        salvarCopia();
      }}
      aoFechar={() => {
        loja.largar();
        fecharAba(aba.id, true);
      }}
    />
  );
}

const SETAS: readonly Seta[] = ["←", "→", "↑", "↓"];

function NasFolhas({ leitura }: { leitura: Leitura }) {
  const palco = useRef<HTMLDivElement>(null);
  const selecao = selecaoDe(leitura.pdf);
  const sessao = sessaoDe(leitura);
  const selecionado = useSyncExternalStore(selecao.ouvir, selecao.atual);
  const { grifando } = usarLoja(sessao);
  const { escrevendo } = usarLoja(focoDe(leitura));
  const [arrastando, setArrastando] = useState(false);
  const teclado = useRef<SelecaoPeloTeclado>(null);

  const folhas = () => palco.current?.parentElement?.querySelector<HTMLElement>("[data-foco]") ?? null;
  const aoSair = useCallback(() => folhas()?.focus({ preventScroll: true }), []);

  const grifarOSelecionado = useCallback(async () => {
    const partes = await trechoSelecionado(leitura);
    if (!partes.length) return;
    grifar(leitura, partes, marcaAtual());
    selecaoDe(leitura.pdf).limpar();
  }, [leitura]);

  useEffect(() => {
    const el = folhas();
    if (!el) return;
    teclado.current = new SelecaoPeloTeclado(leitura, el);
    // A barrinha só aparece, e o grifo só se faz, quando a pessoa solta o botão do mouse.
    const parar = new AbortController();
    const { signal } = parar;
    let desceu = false;
    el.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || !(e.target as Element).closest("[data-folha]")) return;
      desceu = true;
      setArrastando(true);
    }, { signal, capture: true });
    const soltou = () => {
      if (!desceu) return;
      desceu = false;
      setArrastando(false);
      if (sessaoDe(leitura).ler().grifando) void grifarOSelecionado();
    };
    window.addEventListener("mouseup", soltou, { signal });
    window.addEventListener("blur", soltou, { signal });
    return () => parar.abort();
  }, [leitura, grifarOSelecionado]);

  useEffect(() => {
    const el = folhas();
    if (el && grifando) el.dataset.grifando = "";
    return () => void delete el?.dataset.grifando;
  }, [grifando]);

  // Uma seleção nova toma o lugar do cartão.
  useEffect(() => {
    if (selecionado) fecharCartao(leitura);
  }, [selecionado, leitura]);

  const nasFolhas = (faz: () => void | false) => (e: KeyboardEvent) => (e.target === folhas() ? faz() : false);
  usarAtalhos({
    Esc: () => {
      const foco = focoDe(leitura);
      if (foco.ler().escrevendo?.onde === "pagina") fecharCartao(leitura);
      else if (selecao.atual()) selecao.limpar();
      else if (grifando) sessao.mudar((s) => ({ ...s, grifando: false }));
      else if (foco.ler().escolhida) foco.mudar((f) => ({ ...SEM_FOCO, olhada: f.olhada }));
      else return false;
    },
    Enter: nasFolhas(() => {
      if (!selecao.atual()) return false;
      if (grifando) void grifarOSelecionado();
      else palco.current?.querySelector("button")?.focus();
    }),
    ...Object.fromEntries(
      SETAS.flatMap((seta) => [
        [seta, nasFolhas(() => (teclado.current?.andando() ? teclado.current.ir(seta) : false))],
        [`Shift+${seta}`, nasFolhas(() => teclado.current?.esticar(seta, false))],
        [`Ctrl+Shift+${seta}`, nasFolhas(() => teclado.current?.esticar(seta, true))],
      ]),
    ),
  });

  const cartao = escrevendo?.onde === "pagina" ? escrevendo.id : null;
  return (
    <div ref={palco} className={css.palco}>
      {selecionado && !arrastando && !grifando && !cartao && <Barrinha leitura={leitura} selecionado={selecionado} aoSair={aoSair} />}
      {cartao && <Cartao key={`${cartao} ${sessao.ler().vez}`} leitura={leitura} id={cartao} aoSair={aoSair} />}
    </div>
  );
}
