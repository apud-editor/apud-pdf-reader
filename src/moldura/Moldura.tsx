import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { encaixesDe } from "../encaixes/index.ts";
import { Avisos } from "../pecas/Aviso.tsx";
import { Camada } from "../pecas/Camada.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import {
  abas,
  andarNasAbas,
  ativarNumero,
  fecharAba,
  INICIO,
  moverAba,
  reabrirAba,
  usarAbas,
  type AbaDePdf,
  type Lugar,
} from "./abas.ts";
import { escolherEAbrir } from "./abrir.ts";
import { Lateral, telas, usarLateralEscondida } from "./Lateral.tsx";
import { usarLateralFina } from "./lateral-aberta.ts";
import { telaCheia, usarTelaCheia } from "./tela-cheia.ts";
import { idDaAba, idDoPainel, Tira } from "./Tira.tsx";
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
  const semLateral = usarLateralEscondida() || "ferramenta" in inicio;
  usarAtalhos(ATALHOS);

  // Só um PDF fica em tela cheia: quem vai ao Início, ou fecha o último, sai dela.
  const cheia = usarTelaCheia() && ativa !== INICIO;
  useEffect(() => {
    if (ativa === INICIO) telaCheia(false);
  }, [ativa]);
  usarAtalhos({ Esc: sairDaTelaCheia }, cheia);

  return (
    <div className={css.moldura} data-cheia={cheia || undefined}>
      {!cheia && <Tira lateral={ativa !== INICIO || semLateral ? null : fina ? "fina" : "aberta"} />}
      <div className={css.corpo}>
        <Painel id={INICIO} naFrente={ativa === INICIO}>
          {!semLateral && <Lateral fina={fina} />}
          <Camada className={`${css.area} ${semLateral ? "" : css.comLateral}`}>
            <OLugar key={JSON.stringify(inicio)} lugar={inicio} />
          </Camada>
        </Painel>
        {pdfs.map((aba) => (
          <Painel key={aba.id} id={aba.id} naFrente={ativa === aba.id}>
            <Camada className={css.area}>
              <Conteudo aba={aba} pdf={pdf} />
            </Camada>
          </Painel>
        ))}
        <Avisos />
      </div>
    </div>
  );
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
function Painel({ id, naFrente, children }: { id: string; naFrente: boolean; children: ReactNode }) {
  const peca = useRef<HTMLElement>(null);
  const ultimo = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!naFrente) return;
    const p = peca.current!;
    // O próprio painel não conta: ele só recebeu o foco porque o que há dentro ainda não tinha chegado.
    const parou = ultimo.current?.isConnected && ultimo.current !== p ? ultimo.current : null;
    (parou ?? p.querySelector<HTMLElement>("[data-foco]") ?? p).focus({ preventScroll: true });
  }, [naFrente]);
  return (
    <section
      ref={peca}
      role="tabpanel"
      id={idDoPainel(id)}
      aria-labelledby={idDaAba(id)}
      tabIndex={-1}
      inert={!naFrente}
      className={`${css.painel} ${naFrente ? "" : css.atras}`}
      onFocus={(e) => (ultimo.current = e.target)}
    >
      {children}
    </section>
  );
}
