import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { encaixesDe } from "../encaixes/index.ts";
import { Avisos, mudouDeLugar } from "../pecas/Aviso.tsx";
import { Camada } from "../pecas/Camada.tsx";
import { Voz } from "../pecas/falar.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { janelaDoPrograma } from "../ponte/janela.ts";
import {
  abas,
  andarNasAbas,
  ativarNumero,
  fecharAba,
  INICIO,
  moverAba,
  ouvirAbas,
  reabrirAba,
  semPdf,
  usarAbas,
  type AbaDePdf,
  type Abas,
  type Lugar,
} from "./abas.ts";
import { escolherEAbrir } from "./abrir.ts";
import { Lateral, telas } from "./Lateral.tsx";
import { usarLateralFina } from "./lateral-aberta.ts";
import { telaCheia, usarTelaCheia } from "./tela-cheia.ts";
import { idDaAba, idDoPainel, Tira } from "./Tira.tsx";
import { travarOZoomDaJanela } from "./zoom-da-janela.ts";
import css from "./Moldura.module.css";

/** Com uma janela aberta pedindo resposta, estes atalhos esperam. */
const semJanela = (faz: () => void) => (e: KeyboardEvent) => {
  if (!(e.target instanceof Element && e.target.closest("[role=dialog]"))) faz();
};

function moverAtiva(passo: 1 | -1) {
  const { ativa, pdfs } = abas();
  const de = pdfs.findIndex((p) => p.id === ativa);
  if (de >= 0) moverAba(ativa, de + passo);
}

const ATALHOS = {
  "Ctrl+Tab": () => andarNasAbas(1),
  "Ctrl+Shift+Tab": () => andarNasAbas(-1),
  "Ctrl+PageDown": () => andarNasAbas(1),
  "Ctrl+PageUp": () => andarNasAbas(-1),
  "Ctrl+Shift+PageDown": () => moverAtiva(1),
  "Ctrl+Shift+PageUp": () => moverAtiva(-1),
  "Ctrl+W": semJanela(() => fecharAba(abas().ativa)),
  "Ctrl+Shift+T": semJanela(reabrirAba),
  "Ctrl+O": semJanela(() => void escolherEAbrir()),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Ctrl+${n}`, () => ativarNumero(n)])),
};

/** O Esc é antes de quem mais o quiser (um grifo ligado, uma seleção): só no fim, se sobrou, é que ele sai da tela cheia. */
function sairDaTelaCheia(e: KeyboardEvent) {
  setTimeout(() => e.defaultPrevented || telaCheia(false));
  return false as const;
}

/** O programa inteiro: a tira das abas, a barra lateral e a área de trabalho. `pdf` diz o que a aba de um PDF mostra. */
export function Moldura({ pdf }: { pdf: (aba: AbaDePdf) => ReactNode }) {
  const { inicio, pdfs, ativa } = usarAbas();
  const fina = usarLateralFina();
  const semLateral = "ferramenta" in inicio;
  usarAtalhos(ATALHOS);
  useEffect(travarOZoomDaJanela, []);

  // Só um PDF fica em tela cheia: quem vai ao Início, ou fecha o último, sai dela.
  const cheia = usarTelaCheia() && ativa !== INICIO;
  useEffect(() => {
    if (ativa === INICIO) telaCheia(false);
  }, [ativa]);
  usarAtalhos({ Esc: sairDaTelaCheia }, cheia);

  // Na mesma hora, e não depois de desenhar: quem troca de aba e avisa em seguida não perde o aviso.
  useEffect(() => {
    let antes = abas();
    return ouvirAbas(() => {
      const agora = abas();
      if (agora.ativa !== antes.ativa || agora.inicio !== antes.inicio) mudouDeLugar();
      antes = agora;
    });
  }, []);

  const titulo = tituloDaJanela({ inicio, pdfs, ativa });
  useEffect(() => janelaDoPrograma.titulo(titulo), [titulo]);

  return (
    <div className={css.moldura} data-cheia={cheia || undefined}>
      {!cheia && <Tira lateral={ativa !== INICIO || semLateral ? null : fina ? "fina" : "aberta"} />}
      <div className={css.corpo}>
        <Painel id={INICIO} nome="Início" semTira={cheia} naFrente={ativa === INICIO}>
          {!semLateral && <Lateral fina={fina} />}
          <Camada className={`${css.area} ${semLateral ? "" : css.comLateral}`}>
            <OLugar key={JSON.stringify(inicio)} lugar={inicio} />
          </Camada>
        </Painel>
        {pdfs.map((aba) => (
          <Painel key={aba.id} id={aba.id} nome={semPdf(aba.nome)} semTira={cheia} naFrente={ativa === aba.id}>
            <Camada className={css.area}>
              <Conteudo aba={aba} pdf={pdf} />
            </Camada>
          </Painel>
        ))}
        <Avisos />
        <Voz />
      </div>
    </div>
  );
}

/** O que a barra de tarefas mostra e o leitor de tela diz ao chegar na janela: o que está aberto, e o programa. */
function tituloDaJanela({ inicio, pdfs, ativa }: Pick<Abas, "inicio" | "pdfs" | "ativa">): string {
  const PROGRAMA = "Apud PDF Reader";
  const nome =
    ativa !== INICIO ? semPdf(pdfs.find((p) => p.id === ativa)?.nome ?? "")
    : "ferramenta" in inicio ? encaixesDe("ferramenta").find((f) => f.id === inicio.ferramenta)?.nome
    : inicio.tela === INICIO ? undefined
    : telas().find((t) => t.id === inicio.tela)?.nome;
  return nome ? `${nome} - ${PROGRAMA}` : PROGRAMA;
}

/** Trocar de aba não refaz o que está dentro das outras. */
const Conteudo = memo(({ aba, pdf }: { aba: AbaDePdf; pdf: (aba: AbaDePdf) => ReactNode }) => pdf(aba));

function OLugar({ lugar }: { lugar: Lugar }) {
  if ("ferramenta" in lugar) {
    const Ferramenta = encaixesDe("ferramenta").find((f) => f.id === lugar.ferramenta)?.Componente;
    return Ferramenta ? <Ferramenta arquivo={lugar.arquivo} /> : null;
  }
  const Tela = telas().find((t) => t.id === lugar.tela)?.Componente;
  return Tela ? <Tela /> : null;
}

/**
 * O que cada aba mostra. As que não estão na frente continuam montadas, para voltar exatamente como estavam, mas não
 * aparecem nem recebem foco. Quem vem para a frente recebe o foco onde ele parou ou, na primeira vez, em `[data-foco]`.
 */
function Painel({ id, nome, semTira, naFrente, children }: { id: string; nome: string; semTira: boolean; naFrente: boolean; children: ReactNode }) {
  const peca = useRef<HTMLElement>(null);
  const ultimo = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!naFrente) return;
    const p = peca.current!;
    // O próprio painel não conta: ele só recebeu o foco porque o que há dentro ainda não tinha chegado.
    const parou = ultimo.current?.isConnected && ultimo.current !== p ? ultimo.current : null;
    // O botão principal de uma ferramenta começa desligado: aí quem recebe é a tela, e não o que ficou na aba de trás.
    (parou ?? p.querySelector<HTMLElement>("[data-foco]:not(:disabled)") ?? p.querySelector<HTMLElement>("main[tabindex]") ?? p).focus({ preventScroll: true });
  }, [naFrente]);
  return (
    <section
      ref={peca}
      role="tabpanel"
      id={idDoPainel(id)}
      // Em tela cheia não há a aba que lhe dá o nome.
      {...(semTira ? { "aria-label": nome } : { "aria-labelledby": idDaAba(id) })}
      tabIndex={-1}
      inert={!naFrente}
      className={`${css.painel} ${naFrente ? "" : css.atras}`}
      onFocus={(e) => (ultimo.current = e.target)}
    >
      {children}
    </section>
  );
}
