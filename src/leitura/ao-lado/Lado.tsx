// UM LADO da comparação: o nome, a página, o ✕ e o PDF embaixo. Quem o desenha é a aba daquele PDF, no lugar que a tela
// lhe abriu. Por isso o que houver de errado com o arquivo (senha, estragado, sumido) aparece aqui dentro.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Leitura } from "../../encaixes/index.ts";
import { ativarAba, semPdf, type AbaDePdf } from "../../moldura/abas.ts";
import { BotaoDeIcone } from "../../pecas/Botao.tsx";
import { QuandoParar } from "../../pecas/Falado.tsx";
import { Camada } from "../../pecas/Camada.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { comandosDe, useVista } from "../comandos.ts";
import { Folhas } from "../Folhas.tsx";
import { mesaDe } from "../mesa.ts";
import { Voltar } from "../navegar/Voltar.tsx";
import { ProcurarNaBarra } from "../procurar/ProcurarNaBarra.tsx";
import { esquecerMudancas, verUmSo, type Emprestimo } from "./comparando.ts";
import { NOMES } from "./mudancas.ts";
import { NaComparacao } from "./MudancasNaFolha.tsx";
import css from "./AoLado.module.css";

interface Props {
  aba: AbaDePdf;
  lado: Emprestimo;
  /** Quando o PDF já abriu. */
  leitura?: Leitura;
  /** As imagens das páginas estão na memória (a aba da comparação é das que se viram há pouco). */
  comImagens?: boolean;
  /** Sem `leitura`: a senha, o que deu errado. */
  children?: ReactNode;
}

/** Põe o lado no lugar que a tela abriu. */
export function NoLado(props: Props) {
  const { lado } = props;
  return lado.el && createPortal(<Lado {...props} />, lado.el);
}

function Lado({ aba, lado: { c, qual }, leitura, comImagens = true, children }: Props) {
  const peca = useRef<HTMLElement>(null);
  const nome = semPdf(aba.nome);
  // O primeiro fica com o ✕ fechado: sobra o outro, na aba dele, no ponto em que estava. O segundo sai, e sobra o primeiro.
  const fechar = () => {
    verUmSo(c.aba);
    if (qual === 0) ativarAba(c.outra);
  };

  // Aqui, e não no lugar que a tela abriu: para o React, o que está no lado é filho da aba do PDF, e não da tela.
  const usado = () => c.emUso.mudar(() => qual);

  return (
    // A camada é deste lado: o que se abre daqui (a busca, o endereço de um link) não mora na aba que o empresta.
    <Camada className={css.camada}>
      <section ref={peca} className={css.coluna} aria-label={nome} data-lado="" onPointerEnter={usado} onFocus={usado}>
        <div className={css.cabeca}>
          {c.mudancas && <span className={css.qual}>{NOMES[qual]}</span>}
          <strong className={css.nome} title={nome}>
            {nome}
          </strong>
          {leitura && <Paginas leitura={leitura} peca={peca} c={c} qual={qual} />}
          <BotaoDeIcone nome={`Fechar ${nome}`} icone="fechar" onClick={fechar} />
        </div>
        <div className={css.corpo}>{leitura ? comImagens && <Comparado leitura={leitura} c={c} qual={qual} /> : children}</div>
      </section>
    </Camada>
  );
}

/** As folhas de um lado, ligadas ao "Rolar juntos". */
function Comparado({ leitura, c, qual }: { leitura: Leitura; c: Emprestimo["c"]; qual: Emprestimo["qual"] }) {
  const peca = useRef<HTMLDivElement>(null);
  // Depois das folhas (o efeito delas é o do filho): a mesa já está ligada.
  useEffect(() => c.juntos.ligar(qual, mesaDe(leitura.pdf)), [c, qual, leitura.pdf]);
  // Antes de os dois se alinharem: é nessa hora que se vai à primeira mudança.
  useEffect(() => {
    if (c.mudancas?.ligar(qual, leitura.pdf) === false) esquecerMudancas(c);
  }, [c, qual, leitura.pdf]);
  const daComparacao = useMemo(() => (c.mudancas ? { mudancas: c.mudancas, qual } : null), [c.mudancas, qual]);
  // Quem estava no "Só o texto" volta à página: aqui se comparam as folhas.
  useEffect(() => void comandosDe(leitura).voltarAPagina(), [leitura]);
  // O primeiro lado começa com o foco, para as setas e o PageDown valerem logo.
  useEffect(() => {
    const foco = document.activeElement;
    // Também se o foco ficou no botão "Mais", que agora está atrás da tela.
    if (qual === 0 && (foco === document.body || foco?.matches("[role=tabpanel], [data-foco]") || foco?.closest("[inert]"))) peca.current!.querySelector<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
  }, [qual]);
  return (
    <div ref={peca} className={css.folhas}>
      <NaComparacao.Provider value={daComparacao}>
        <Folhas leitura={leitura} aoLado />
      </NaComparacao.Provider>
      {/* Depois de um link ou da busca. A janela dele é a camada do lado. */}
      <Voltar leitura={leitura} />
    </div>
  );
}

/** ‹ 1 de 2 ›, e a busca, que não tem botão aqui: abre pelo Ctrl+F, no lado em que a pessoa está. */
function Paginas({ leitura, peca, c, qual }: { leitura: Leitura; peca: { current: HTMLElement | null }; c: Emprestimo["c"]; qual: Emprestimo["qual"] }) {
  const comandos = comandosDe(leitura);
  const { paginas } = leitura.pdf;
  const pagina = useVista(leitura, (v) => v.pagina);
  const emUso = usarLoja(c.emUso) === qual;
  const busca = useRef<HTMLSpanElement>(null);

  /** As setas de lado viram a página, com a mesma regra da leitura, no lado em que a pessoa está. */
  const pelaSeta = (passo: 1 | -1) => (e: globalThis.KeyboardEvent) => {
    const alvo = e.target as Element;
    const folhas = peca.current!.querySelector<HTMLElement>("[data-foco]");
    const daqui = alvo === document.body || alvo.matches("[role=tabpanel]") || peca.current!.contains(alvo);
    if (!daqui || !folhas || folhas.scrollWidth > folhas.clientWidth + 1) return false;
    comandos.virar(passo);
  };
  usarAtalhos({ "←": pelaSeta(-1), "→": pelaSeta(1) }, emUso);
  // O botão invisível da busca não entra na ordem do Tab.
  useEffect(() => void busca.current?.querySelector("button")?.setAttribute("tabindex", "-1"), []);

  return (
    <>
      <span ref={busca} className={css.busca}>
        <ProcurarNaBarra leitura={leitura} atalhos={emUso} />
      </span>
      <BotaoDeIcone nome="Página anterior" atalho="←" icone="seta-esquerda" disabled={pagina <= 1} onClick={() => void comandos.virar(-1)} />
      <span className={css.pagina}>
        <strong>{pagina}</strong> <span>de {paginas}</span>
      </span>
      {emUso && <QuandoParar texto={`Página ${pagina} de ${paginas}`} />}
      <BotaoDeIcone nome="Próxima página" atalho="→" icone="seta-direita" disabled={pagina >= paginas} onClick={() => void comandos.virar(1)} />
    </>
  );
}
