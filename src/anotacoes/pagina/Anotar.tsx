import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { impedeDeAtualizar } from "../../atualizacao/impede.ts";
import { perguntaAntesDeSalvar } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { abas, ativarAba, fecharAba, guardarAba, semPdf, usarAbas, type AbaDePdf } from "../../moldura/abas.ts";
import { pedidoDeCopia, pedirCopia } from "../../nada-se-perde/pedido.ts";
import { avisar, tirarAviso } from "../../pecas/Aviso.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { BarrinhaDaArea } from "../area/BarrinhaDaArea.tsx";
import { entregarTudo } from "../entregar.ts";
import { focoDe, SEM_FOCO } from "../foco.ts";
import { rascunhoDe } from "../painel/rascunho.ts";
import { abaAberta, type RespostaDaAba } from "./ao-sair.ts";
import { Barrinha } from "./Barrinha.tsx";
import { Cartao } from "./Cartao.tsx";
import { FecharSemGravar } from "./FecharSemGravar.tsx";
import { desfazer, eTextoNosso, fecharCartao, grifar, partesDe, refazer } from "./gestos.ts";
import { gravandoAinda, oQueTirou, porqueNaoGravou, vigiarAGravacao } from "./gravacao.ts";
import { foraDaImagem } from "./imagem.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { marcaAtual } from "./marca.ts";
import { porNoMeio } from "./no-meio.ts";
import { vigiarAQueda } from "./queda.ts";
import { SalvarAoFechar } from "./SalvarAoFechar.tsx";
import { ligar, sessaoDe } from "./sessao.ts";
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

const emCampo = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("input:not([type=checkbox], [type=radio]), textarea, [contenteditable]");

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
  /** Se é para salvar o que falta ou, quando não se conseguiu gravar, o que fazer. */
  const [perguntando, setPerguntando] = useState<"salvar" | "falhou" | null>(null);
  /** Quem espera a resposta é a janela do programa, que está fechando. Sem ninguém, é só esta aba que fecha. */
  const janela = useRef<((r: RespostaDaAba) => void) | null>(null);
  const naFrente = usarAbas().ativa === aba.id;
  const vigia = useRef<ReturnType<typeof vigiarAGravacao>>(null);
  const queda = useRef<ReturnType<typeof vigiarAQueda>>(null);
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
    const q = (queda.current = vigiarAQueda({ loja, naFrente: () => abas().ativa === aba.id, salvarCopia }));
    // O que está por salvar não impede: sobre ele se pergunta antes. Nem o que ela já disse que não quer.
    const soltar = impedeDeAtualizar(() => (loja.falta() && loja.estado() !== "por-salvar" && !loja.descartou() ? porqueNaoGravou(loja.motivo(), loja.oQueFalta(), nome()) : null));
    return () => {
      v.parar();
      q.parar();
      soltar();
    };
  }, [loja, aba.id, aba.nome, salvarCopia]);
  // O "+ Anotar" só entra no PDF quando a pessoa o salva.
  useEffect(() => impedeDeAtualizar(() => (rascunhoDe(leitura).ler().texto.trim() ? `Falta salvar a anotação que você começou em “${semPdf(aba.nome)}”.` : null)), [leitura, aba.nome]);
  // Com a janela da cópia aberta, o aviso espera; se a pessoa desistiu dela, ele volta.
  const copiando = usarLoja(pedidoDeCopia) === leitura;
  useEffect(() => {
    if (!copiando) return;
    vigia.current?.esconder();
    queda.current?.esconder();
    return () => {
      vigia.current?.mostrar();
      queda.current?.mostrar();
    };
  }, [copiando]);
  // O aviso é um só para todas as abas: com outra na frente, ele diz o nome do PDF.
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) primeira.current = false;
    else {
      vigia.current?.trocarDeAba();
      queda.current?.trocarDeAba();
    }
  }, [naFrente]);

  const acabar = useCallback(
    (resposta: RespostaDaAba) => {
      setPerguntando(null);
      if (resposta === "voltou") vigia.current?.mostrar();
      const responde = janela.current;
      janela.current = null;
      if (responde) return responde(resposta);
      if (resposta === "voltou") return;
      if (resposta === "descartou") void loja.descartar();
      loja.largar();
      fecharAba(aba.id, true);
    },
    [aba.id, loja],
  );
  const perguntar = useCallback(
    (oQue: "salvar" | "falhou") => {
      ativarAba(aba.id);
      vigia.current?.esconder();
      setPerguntando(oQue);
    },
    [aba.id],
  );
  /** Espera a gravação, dizendo que grava se ela demora, e fecha. Se não deu, pergunta o que fazer. */
  const fecharDepoisDe = useCallback(
    async (gravar: () => Promise<boolean>) => {
      setPerguntando(null);
      const id = `gravando-${aba.id}`;
      const relogio = setTimeout(() => avisar({ id, texto: gravandoAinda(semPdf(aba.nome), loja.oQueFalta()) }), DEMORA);
      const gravou = await gravar();
      clearTimeout(relogio);
      tirarAviso(id);
      if (gravou) acabar("salvou");
      else perguntar(loja.porSalvar() ? "salvar" : "falhou");
    },
    [aba.id, aba.nome, loja, acabar, perguntar],
  );
  // Em "perguntar", só se espera a gravação que a pessoa já tinha mandado fazer.
  const fechar = useCallback(() => fecharDepoisDe(perguntaAntesDeSalvar() ? loja.assentar : () => loja.fechar()), [loja, fecharDepoisDe]);

  useEffect(
    () =>
      guardarAba(aba.id, () => {
        // Fechada uma aba de trás, quem escreve na da frente continua: o campo vazio dela ainda não vale.
        entregarTudo(abas().ativa === aba.id);
        if (!loja.falta()) return true;
        void fechar();
        return false;
      }),
    [aba.id, loja, fechar],
  );
  useEffect(() => {
    const sair = abaAberta({
      id: aba.id,
      nome: semPdf(aba.nome),
      loja,
      perguntar: () =>
        new Promise((responde) => {
          janela.current = responde;
          perguntar("salvar");
        }),
    });
    return () => {
      sair();
      janela.current?.("voltou");
      janela.current = null;
    };
  }, [aba.id, aba.nome, loja, perguntar]);

  /** A cópia no lugar de salvar: feita ela, o PDF fecha como estava. */
  const fecharPelaCopia = () => {
    setPerguntando(null);
    pedirCopia(leitura, (levouTudo) => acabar(levouTudo ? "descartou" : "voltou"));
  };

  if (perguntando === "salvar")
    return <SalvarAoFechar nomes={[semPdf(aba.nome)]} aoSalvar={() => void fecharDepoisDe(loja.salvar)} aoNaoSalvar={() => acabar("descartou")} aoCopiar={fecharPelaCopia} aoVoltar={() => acabar("voltou")} />;
  if (!perguntando) return null;
  return (
    <FecharSemGravar
      nome={semPdf(aba.nome)}
      motivo={loja.motivo()}
      oQueFalta={loja.oQueFalta()}
      tirou={oQueTirou(loja)}
      aoFicar={() => acabar("voltou")}
      aoTentar={() => void fecharDepoisDe(loja.salvar)}
      aoCopiar={() => {
        if (janela.current) return fecharPelaCopia();
        setPerguntando(null);
        salvarCopia();
      }}
      aoFechar={() => acabar("descartou")}
    />
  );
}

const SETAS: readonly Seta[] = ["←", "→", "↑", "↓"];

function NasFolhas({ leitura }: { leitura: Leitura }) {
  const palco = useRef<HTMLDivElement>(null);
  const selecao = selecaoDe(leitura.pdf);
  const sessao = sessaoDe(leitura);
  const selecionado = useSyncExternalStore(selecao.ouvir, selecao.atual);
  const { ferramenta, area, noMeio } = usarLoja(sessao);
  const grifando = ferramenta === "grifar";
  const { escrevendo } = usarLoja(focoDe(leitura));
  const cartao = escrevendo?.onde === "pagina" ? escrevendo.id : null;
  const aberta = useSyncExternalStore(leitura.anotacoes.ouvir, () => (cartao === null ? undefined : partesDe(leitura, cartao)[0]));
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
      if (sessaoDe(leitura).ler().ferramenta === "grifar") void grifarOSelecionado();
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

  // A folha em que se marca ou se escreve não sai da tela, por mais que a pessoa role.
  const naMao = area?.pagina ?? (aberta && eTextoNosso(aberta) ? aberta.pagina : null);
  useEffect(() => {
    const mesa = mesaDe(leitura.pdf);
    mesa.segurar("na-mao", naMao === null ? [] : [naMao]);
    return () => mesa.segurar("na-mao", []);
  }, [leitura.pdf, naMao]);

  // As folhas saíram da tela: o pedaço que se marcava não espera por elas.
  useEffect(() => () => sessaoDe(leitura).mudar((s) => (s.area ? { ...s, area: null } : s)), [leitura]);

  // O botão da barra veio do teclado: já aparece algo no meio da vista, para as setas moverem.
  useEffect(() => {
    const el = folhas();
    if (noMeio && el) porNoMeio(leitura, el);
  }, [noMeio, leitura]);

  const nasFolhas = (faz: () => void | false) => (e: KeyboardEvent) => (e.target === folhas() ? faz() : false);
  usarAtalhos({
    Esc: () => {
      const foco = focoDe(leitura);
      if (foco.ler().escrevendo?.onde === "pagina") fecharCartao(leitura);
      else if (selecao.atual()) selecao.limpar();
      else if (ferramenta) {
        if (area) aoSair();
        ligar(leitura, null);
      }
      else if (foco.ler().escolhida) foco.mudar((f) => ({ ...SEM_FOCO, olhada: f.olhada }));
      else return false;
    },
    Enter: (e) => {
      const naArea = e.target instanceof Element && e.target.matches("[data-area-nova]");
      if (!naArea && e.target !== folhas()) return false;
      if (ferramenta === "escrever" || (ferramenta === "area" && !area)) porNoMeio(leitura, folhas()!);
      else if (!area && !selecao.atual()) return false;
      else if (grifando) void grifarOSelecionado();
      else palco.current?.querySelector("button")?.focus();
    },
    ...Object.fromEntries(
      SETAS.flatMap((seta) => [
        [seta, nasFolhas(() => (teclado.current?.andando() ? teclado.current.ir(seta) : false))],
        [`Shift+${seta}`, nasFolhas(() => teclado.current?.esticar(seta, false))],
        [`Ctrl+Shift+${seta}`, nasFolhas(() => teclado.current?.esticar(seta, true))],
      ]),
    ),
  });

  return (
    <div ref={palco} className={css.palco}>
      {selecionado && !arrastando && !ferramenta && !cartao && <Barrinha leitura={leitura} selecionado={selecionado} aoSair={aoSair} />}
      {area?.pronta && <BarrinhaDaArea leitura={leitura} area={area} aoSair={aoSair} />}
      {cartao && !(aberta && eTextoNosso(aberta)) && <Cartao key={`${cartao} ${sessao.ler().vez}`} leitura={leitura} id={cartao} aoSair={aoSair} />}
    </div>
  );
}
