import { useEffect, useId, useState } from "react";
import { JardimDeitado } from "../marca/Jardim.tsx";
import { escolherEAbrir } from "../moldura/abrir.ts";
import { aoPassarArquivos } from "../ponte/arrastar.ts";
import css from "./Faixa.module.css";

/**
 * O lugar de soltar PDFs, no Início de quem tem poucos. Soltar em qualquer ponto da janela já os abre; aqui se vê onde. O
 * quadro inteiro escolhe um arquivo; só "escolha uma pasta…" fica por cima dele.
 */
export function Faixa({ aoEscolherPasta }: { aoEscolherPasta: () => void }) {
  const [porCima, setPorCima] = useState(false);
  const titulo = useId();
  useEffect(() => aoPassarArquivos(setPorCima), []);
  return (
    <section className={css.faixa} data-por-cima={porCima || undefined} aria-labelledby={titulo}>
      <button type="button" className={css.tudo} aria-label="Escolher um PDF…" onClick={() => void escolherEAbrir()} />
      <div className={css.contorno}>
        <FolhaComSeta />
        <div className={css.texto}>
          <h2 id={titulo}>{porCima ? "Pode soltar" : "Arraste um PDF para cá"}</h2>
          <p>
            ou{" "}
            <button type="button" onClick={aoEscolherPasta}>
              escolha uma pasta…
            </button>
          </p>
        </div>
        <JardimDeitado aceso={porCima} className={css.jardim} />
      </div>
    </section>
  );
}

/** Da família dos ícones das ferramentas: a folha, as linhas em mel e a ação em tinta, com o anel da cor do fundo. */
const FolhaComSeta = () => (
  <svg className={css.folha} width="68" height="76" viewBox="0 0 68 76" fill="none" aria-hidden="true">
    <g transform="rotate(-6 30 34)">
      <path
        d="M8 11A5 5 0 0 1 13 6H35.3A5 5 0 0 1 38.8 7.5L50.5 19.2A5 5 0 0 1 52 22.7V57A5 5 0 0 1 47 62H13A5 5 0 0 1 8 57Z"
        fill="var(--petala)"
      />
      <g fill="var(--mel)">
        <rect x="16" y="22" width="20" height="4" rx="2" />
        <rect x="16" y="31" width="28" height="4" rx="2" />
        <rect x="16" y="40" width="22" height="4" rx="2" />
      </g>
    </g>
    <circle cx="50" cy="56" r="16" fill="var(--cena)" />
    <circle cx="50" cy="56" r="13" fill="var(--texto)" />
    <path d="M50 50V62M44.8 57L50 62.2L55.2 57" stroke="var(--sobre-tinta)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
