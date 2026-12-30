// ORGANIZAR PÁGINAS: por cima da leitura do PDF, que fica embaixo como estava. Nada muda no arquivo: sai uma cópia.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ErroAoAbrir } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe } from "../../leitura/comandos.ts";
import { motorDeTela } from "../../leitura/motor/index.ts";
import { senhaDe as senhaSabida } from "../../leitura/senhas.ts";
import { ativarAba, fecharAba, guardarAba, semPdf, type AbaDePdf } from "../../moldura/abas.ts";
import { impedeDeAtualizar } from "../../atualizacao/impede.ts";
import { avisar, mudouDeLugar } from "../../pecas/Aviso.tsx";
import { Botao, BotaoDeBarra, BotaoDeIcone, FioEmPe } from "../../pecas/Botao.tsx";
import { Camada, usarCamada } from "../../pecas/Camada.tsx";
import { falar } from "../../pecas/falar.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { lerComoNaTela } from "../../ponte/como-na-tela.ts";
import { escolherArquivos } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import { aJanelaFicou, semLojaAinda } from "../../ponte/loja-no-pdf.ts";
import { DesenhoDaFerramenta } from "../desenhos.tsx";
import { noCartao, problemaDe } from "../molde/motivos.ts";
import { paginas } from "../montagem.ts";
import { mesaDe, pararDeOrganizar, usarPedido } from "./abertas.ts";
import { Celula } from "./Celula.tsx";
import { Desenhos, DosDesenhos } from "./desenhar.ts";
import type { Mesa } from "./mesa.ts";
import { SairSemSalvar, SenhaParaJuntar } from "./janelas.tsx";
import { salvarCopia } from "./salvar.ts";
import { usarArrasto } from "./arrasto.ts";
import css from "./Organizar.module.css";

interface Props {
  aba: AbaDePdf;
  leitura: Leitura;
  senha?: string;
}

/** Fica sempre na aba do PDF, e só aparece quando a pessoa pede. */
export function TelaDeOrganizar(props: Props) {
  return usarPedido(props.leitura.caminho) && <Tela {...props} />;
}

function Tela({ aba, leitura, senha }: Props) {
  const camada = usarCamada();
  const { caminho } = leitura;
  const [mesa] = useState(() => mesaDe({ caminho, nome: leitura.nome, senha, total: leitura.pdf.paginas }));
  const { folhas, escolhidas, antes, salvando } = usarLoja(mesa.loja);
  const [desenhos, setDesenhos] = useState<Desenhos | null>(null);
  const [naVez, setNaVez] = useState(() => folhas[comandosDe(leitura).vista().pagina - 1]?.id ?? "");
  const [senhaDe, setSenhaDe] = useState<ArquivoEscolhido | null>(null);
  /** A pessoa quer sair sem ter salvado: daqui, ou fechando a aba. */
  const [saindo, setSaindo] = useState<"leitura" | "aba" | null>(null);
  const grade = useRef<HTMLDivElement>(null);
  const nada = !escolhidas.size || salvando;

  useLayoutEffect(() => {
    // Com o que se grifou há pouco, as páginas aparecem como vão sair.
    const novos = new Desenhos(motorDeTela, (qual) => lerComoNaTela(qual));
    setDesenhos(novos);
    return () => novos.fechar();
  }, []);

  // ─── sair ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const sair = useCallback(
    (para: "leitura" | "aba") => {
      // O que não se salvou, a pessoa já disse que não quer: ninguém pergunta de novo.
      mesa.salvou(mesa.estado.folhas);
      pararDeOrganizar(caminho);
      mudouDeLugar();
      if (para === "aba") fecharAba(aba.id);
    },
    [caminho, aba.id, mesa],
  );
  const pedirParaSair = () => (mesa.mudou() ? setSaindo("leitura") : sair("leitura"));
  useEffect(() => porGuardas(aba, mesa, () => setSaindo("aba")), [aba, mesa]);

  // O que ficou embaixo não recebe foco nem clique, e continua no lugar exato.
  useLayoutEffect(() => {
    const veu = grade.current!.closest("[data-veu]")!;
    const eraDe = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const atras = [...camada.children].filter((x) => x !== veu && !x.hasAttribute("inert"));
    for (const x of atras) x.setAttribute("inert", "");
    return () => {
      for (const x of atras) x.removeAttribute("inert");
      if (!camada.closest("[inert]")) (eraDe?.isConnected && eraDe !== document.body ? eraDe : camada.querySelector<HTMLElement>("[data-foco]"))?.focus({ preventScroll: true });
    };
  }, [camada]);
  // Começa na página que a pessoa lia.
  useLayoutEffect(() => {
    if (!desenhos) return;
    const peca = folhaNaTela(grade.current!, naVez);
    peca?.scrollIntoView({ block: "center" });
    if (!camada.closest("[inert]")) peca?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desenhos]);

  // Mudar de lugar tira o foco da página, e apagar tira a página: ele volta para ela, ou para a que ficou no lugar.
  const antesDisto = useRef(folhas);
  useLayoutEffect(() => {
    const eram = antesDisto.current;
    antesDisto.current = folhas;
    let vez = folhas.find((f) => f.id === naVez);
    if (!vez) {
      const ficou = new Map(folhas.map((f) => [f.id, f]));
      const lugar = eram.findIndex((f) => f.id === naVez);
      vez = [...eram.slice(lugar + 1), ...eram.slice(0, Math.max(0, lugar)).reverse()].map((f) => ficou.get(f.id)).find(Boolean) ?? folhas[0];
    }
    if (vez && vez.id !== naVez) setNaVez(vez.id);
    if (document.activeElement !== document.body || camada.closest("[inert]")) return;
    const peca = vez ? folhaNaTela(grade.current!, vez.id) : grade.current!.querySelector<HTMLElement>("[data-juntar]");
    peca?.focus({ preventScroll: true });
    peca?.scrollIntoView({ block: "nearest" });
  }, [folhas, naVez, camada]);

  // ─── mexer nas páginas ──────────────────────────────────────────────────────────────────────────────────────────
  const dasEscolhidas = (id: string) => (escolhidas.has(id) ? escolhidas : new Set([id]));
  const { arrasto, sombra, gestos, cancelar } = usarArrasto(grade, {
    podePegar: () => !mesa.estado.salvando,
    quaisCom: (id) => (mesa.estado.escolhidas.has(id) ? mesa.estado.escolhidas : new Set([id])),
    soltar: (ids, alvo, lado) => mesa.mover(ids, alvo, lado),
  });
  const ultimaEscolhida = useRef<string | null>(null);

  const clicar = (e: MouseEvent) => {
    const id = idDe(e.target);
    if (!id || salvando) return;
    if (e.shiftKey && ultimaEscolhida.current) mesa.escolherAte(ultimaEscolhida.current, id);
    else mesa.alternar(id);
    ultimaEscolhida.current = id;
  };

  const girar = (ids = escolhidas) => {
    mesa.girar(ids);
    falar(ids.size === 1 ? "Página girada" : `${ids.size} páginas giradas`);
  };
  const apagar = (ids = escolhidas) => {
    mesa.apagar(ids);
    falar(ids.size === 1 ? "Página apagada" : `${ids.size} páginas apagadas`);
  };

  const desfazer = () => {
    if (antes.length) falar("Desfeito");
    mesa.desfazer();
  };

  const tecla = (e: KeyboardEvent) => {
    const id = idDe(e.target);
    if (!id || arrasto) return;
    const colunas = getComputedStyle(grade.current!).gridTemplateColumns.split(" ").length;
    const passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -colunas, ArrowDown: colunas }[e.key];
    const aqui = folhas.findIndex((f) => f.id === id);
    if (e.key === "Delete") apagar(dasEscolhidas(id));
    else if (passo && e.ctrlKey) {
      mesa.andar(dasEscolhidas(id), passo);
      falar(`Lugar ${mesa.estado.folhas.findIndex((f) => f.id === id) + 1} de ${folhas.length}`);
    } else if (passo || e.key === "Home" || e.key === "End") {
      const para = e.key === "Home" ? 0 : e.key === "End" ? folhas.length - 1 : aqui + passo!;
      const vizinha = folhas[para];
      if (vizinha) {
        if (e.shiftKey) mesa.escolherAte(id, vizinha.id);
        const peca = folhaNaTela(grade.current!, vizinha.id)!;
        peca.focus({ preventScroll: true });
        peca.scrollIntoView({ block: "nearest" });
      } else if (passo && para >= folhas.length) grade.current!.querySelector<HTMLElement>("[data-juntar]")?.focus();
    } else return;
    e.preventDefault();
  };

  // ─── juntar outro ───────────────────────────────────────────────────────────────────────────────────────────────
  const juntar = async (arquivo: ArquivoEscolhido, senha = senhaSabida(arquivo.caminho)): Promise<boolean> => {
    try {
      const total = await desenhos!.contar(arquivo.caminho, senha);
      const primeira = mesa.juntar({ ...arquivo, senha, total });
      falar(`${semPdf(arquivo.nome)}: mais ${paginas(total)}`);
      requestAnimationFrame(() => grade.current && folhaNaTela(grade.current, primeira)?.scrollIntoView({ block: "nearest" }));
      return true;
    } catch (erro) {
      if (erro instanceof ErroAoAbrir && (erro.motivo === "pede-senha" || erro.motivo === "senha-errada")) {
        setSenhaDe(arquivo);
        return false;
      }
      const problema = problemaDe(erro);
      if (problema === "outro") console.error("juntar:", erro);
      const porque = noCartao(problema, "pdf");
      avisar({ texto: `Não deu para juntar ${semPdf(arquivo.nome)}: ${porque[0]!.toLowerCase()}${porque.slice(1)}` });
      return true;
    }
  };
  const escolhendo = useRef(false);
  const escolherOutro = async () => {
    if (escolhendo.current || salvando) return;
    escolhendo.current = true;
    try {
      for (const arquivo of await escolherArquivos("pdf", false)) await juntar(arquivo);
    } catch (erro) {
      console.error("escolher:", erro);
    } finally {
      escolhendo.current = false;
    }
  };

  // A página em que o Tab entra é sempre uma só.
  const celulas = useMemo(
    () =>
      folhas.map((f, i) => (
        <Celula
          key={f.id}
          folha={f}
          lugar={i + 1}
          escolhida={escolhidas.has(f.id)}
          naMao={!!arrasto?.ids.has(f.id)}
          traco={arrasto?.alvo?.id === f.id ? arrasto.alvo.lado : null}
          naVez={f.id === naVez}
        />
      )),
    [folhas, escolhidas, arrasto, naVez],
  );

  return createPortal(
    <Camada data-veu="" className={css.tela}>
      {/* Com páginas na mão, só o Esc responde, e as devolve ao lugar. */}
      <Teclas
        aoDesfazer={() => !arrasto && desfazer()}
        aoEscolherTodas={() => !arrasto && mesa.escolherTodas()}
        aoApagar={() => !arrasto && !nada && apagar()}
        aoEsc={() => (arrasto ? cancelar() : escolhidas.size ? mesa.soltarTodas() : pedirParaSair())}
      />
      <main className={css.tudo}>
      <div className={css.barra}>
        <BotaoDeBarra nome="Voltar à leitura" icone="seta-esquerda" importante onClick={pedirParaSair} />
        <FioEmPe />
        <DesenhoDaFerramenta id="organizar" tamanho={32} />
        <h1>Organizar páginas</h1>
        <span className={css.vao} />
        <BotaoDeBarra nome="Girar" icone="girar" disabled={nada} onClick={() => girar()} />
        <BotaoDeBarra nome="Separar em outro PDF…" icone="separar" disabled={nada} onClick={() => void salvarCopia(mesa, "escolhidas")} />
        <BotaoDeBarra nome="Apagar" icone="apagar" disabled={nada} onClick={() => apagar()} />
        <FioEmPe />
        <BotaoDeIcone nome="Desfazer" atalho="Ctrl+Z" icone="desfazer" disabled={!antes.length || salvando} onClick={desfazer} />
        <Botao tipo="principal" className={css.salvar} disabled={!folhas.length || salvando} onClick={() => void salvarCopia(mesa, "todas")}>
          Salvar uma cópia…
        </Botao>
      </div>
      <div className={css.rola} data-rola="">
        <span id="ajuda-de-organizar" hidden>
          Espaço escolhe. Ctrl e as setas mudam de lugar. Delete apaga.
        </span>
        <div
          ref={grade}
          role="group"
          aria-label="Páginas"
          className={`${css.grade} ${arrasto ? css.arrastando : ""}`}
          onClick={clicar}
          onKeyDown={tecla}
          onFocus={(e) => {
            const id = idDe(e.target);
            if (id) setNaVez(id);
          }}
          {...(gestos as { onPointerDown: (e: PointerEvent) => void })}
        >
          {desenhos && <DosDesenhos.Provider value={desenhos}>{celulas}</DosDesenhos.Provider>}
          <button type="button" data-juntar="" className={css.juntar} disabled={salvando} onClick={() => void escolherOutro()}>
            <Icone nome="adicionar" />
            Juntar outro PDF…
          </button>
        </div>
      </div>
      </main>
      <div ref={sombra} className={css.sombra} aria-hidden="true" />
      {senhaDe && (
        <SenhaParaJuntar
          nome={semPdf(senhaDe.nome)}
          aoFechar={() => setSenhaDe(null)}
          aoAbrir={async (senha) => {
            const foi = await juntar(senhaDe, senha);
            if (foi) setSenhaDe(null);
            return foi;
          }}
        />
      )}
      {saindo && (
        <SairSemSalvar
          aoFicar={() => setSaindo(null)}
          aoSair={() => sair(saindo)}
          aoSalvar={() => {
            setSaindo(null);
            void salvarCopia(mesa, "todas", () => sair(saindo));
          }}
        />
      )}
    </Camada>,
    camada,
  );
}

const idDe = (alvo: EventTarget) => (alvo as Element).closest<HTMLElement>("[data-folha]")?.dataset.folha ?? null;
const folhaNaTela = (grade: HTMLElement, id: string) => grade.querySelector<HTMLElement>(`[data-folha="${id}"]`);

/** Fechar a aba, ou a janela do programa, com páginas mudadas e não salvas: a pessoa fica sabendo antes. */
function porGuardas(aba: AbaDePdf, mesa: Mesa, aoFechar: () => void) {
  const falta = `Falta salvar as páginas que você organizou em “${semPdf(aba.nome)}”.`;
  const pode = async () => !mesa.mudou();
  const aoFicar = () => {
    if (mesa.mudou()) avisar({ id: `organizar-${aba.id}`, naoGravou: true, texto: `${falta} Para sair assim mesmo, feche a janela de novo.` });
  };
  const soltarAAtualizacao = impedeDeAtualizar(() => (mesa.mudou() ? falta : null));
  semLojaAinda.add(pode);
  aJanelaFicou.add(aoFicar);
  const soltar = guardarAba(aba.id, () => {
    if (!mesa.mudou()) return true;
    // A pergunta mora nesta aba: fechada pelo ✕ de trás, ela vem para a frente.
    ativarAba(aba.id);
    aoFechar();
    return false;
  });
  return () => {
    semLojaAinda.delete(pode);
    aJanelaFicou.delete(aoFicar);
    soltarAAtualizacao();
    soltar();
  };
}

/** Dentro da camada da tela: com uma janela aberta por cima, estas teclas esperam. */
function Teclas({ aoDesfazer, aoEscolherTodas, aoApagar, aoEsc }: Record<"aoDesfazer" | "aoEscolherTodas" | "aoApagar" | "aoEsc", () => unknown>) {
  usarAtalhos({
    "Ctrl+Z": () => void aoDesfazer(),
    "Ctrl+A": () => void aoEscolherTodas(),
    Delete: () => void aoApagar(),
    Esc: () => void aoEsc(),
  });
  return null;
}
