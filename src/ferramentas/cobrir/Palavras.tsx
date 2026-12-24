// AS PALAVRAS DE UMA PÁGINA, cada uma um botão que cobre e descobre. Só a que tem o foco entra no Tab; as setas levam às
// outras, e de uma página à seguinte.
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import { quadroNaTela, type Caixa } from "../../leitura/medidas.ts";
import type { Folha } from "./folha.ts";
import type { Mexer } from "./Paginas.tsx";
import { grupos, mudarPalavras } from "./tarjas.ts";
import css from "./Cobrir.module.css";

/** Para onde o teclado vai. */
export interface Alvo {
  /** A partir de 1. */
  pagina: number;
  palavra: number | "primeira" | "ultima";
}

interface Props {
  folha: Folha;
  pagina: Pagina;
  escala: number;
  ultima: boolean;
  cobertas: ReadonlySet<number> | undefined;
  /** As palavras se veem, mas não se clicam. */
  parada: boolean;
  alvo: Alvo | null;
  aoIr: (alvo: Alvo) => void;
  mexer: Mexer;
}

const juntar = (quadros: readonly Quadro[]): Quadro => ({
  x1: Math.min(...quadros.map((q) => q.x1)),
  y1: Math.min(...quadros.map((q) => q.y1)),
  x2: Math.max(...quadros.map((q) => q.x2)),
  y2: Math.max(...quadros.map((q) => q.y2)),
});

/** O espaço entre duas palavras da mesma linha. */
function entre(a: Caixa, b: Caixa, emPe: boolean): Caixa {
  if (emPe) {
    const [cima, baixo] = a.top < b.top ? [a, b] : [b, a];
    return { ...a, top: cima.top + cima.height, height: Math.max(0, baixo.top - cima.top - cima.height) };
  }
  const [de, ate] = a.left < b.left ? [a, b] : [b, a];
  return { ...a, left: de.left + de.width, width: Math.max(0, ate.left - de.left - de.width) };
}

export function Palavras({ folha, pagina, escala, ultima, cobertas, parada, alvo, aoIr, mexer }: Props) {
  const { palavras, letras } = folha;
  const lugar = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState(0);
  const caixas = useMemo(() => palavras.map((p) => quadroNaTela(pagina, escala, p.quadro)), [palavras, pagina, escala]);
  const textos = useMemo(() => palavras.map((p) => String.fromCodePoint(...letras.sinais.subarray(p.de, p.ate))), [palavras, letras]);

  /** Numa mesma linha, as cobertas seguidas têm uma tarja só, sem degraus. */
  const { tarjas, vaos } = useMemo(() => {
    const tarjas = new Map<number, Caixa>();
    const vaos: Caixa[] = [];
    for (const [de, ate] of cobertas ? grupos({ folha, quais: cobertas }) : []) {
      for (let i = de; i < ate; ) {
        let fim = i + 1;
        while (fim < ate && palavras[fim]!.linha === palavras[i]!.linha) fim++;
        const linha = quadroNaTela(pagina, escala, juntar(palavras.slice(i, fim).map((p) => p.quadro)));
        const emPe = fim - i > 1 && linha.height > linha.width;
        for (let k = i; k < fim; k++) {
          const c = caixas[k]!;
          const esta = emPe ? { ...c, left: linha.left, width: linha.width } : { ...c, top: linha.top, height: linha.height };
          tarjas.set(k, esta);
          if (k > i) vaos.push(entre(tarjas.get(k - 1)!, esta, emPe));
        }
        i = fim;
      }
    }
    return { tarjas, vaos };
  }, [cobertas, folha, palavras, caixas, pagina, escala]);

  const primeiro = Math.min(foco, palavras.length - 1);
  const irPara = (i: number) => lugar.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus();
  useLayoutEffect(() => {
    if (!alvo || parada) return;
    irPara(alvo.palavra === "primeira" ? 0 : alvo.palavra === "ultima" ? palavras.length - 1 : alvo.palavra);
  }, [alvo, parada, palavras]);

  const qual = (e: { target: EventTarget }) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>("[data-i]")?.dataset.i;
    return i === undefined ? null : Number(i);
  };
  const clique = (e: MouseEvent) => {
    const i = qual(e);
    if (i === null) return;
    setFoco(i);
    const p = pagina.numero - 1;
    mexer((t, folhas) => mudarPalavras(t, folhas, [{ pagina: p, de: i, ate: i + 1 }], !cobertas?.has(i)));
  };
  const tecla = (e: KeyboardEvent) => {
    const i = qual(e);
    if (i === null || e.altKey || e.metaKey) return;
    const para = vaiPara(e, i, folha, caixas);
    if (para === null) return;
    e.preventDefault();
    if (typeof para === "number") return irPara(para);
    if (para === "anterior" && pagina.numero > 1) aoIr({ pagina: pagina.numero - 1, palavra: "ultima" });
    if (para === "seguinte" && !ultima) aoIr({ pagina: pagina.numero + 1, palavra: "primeira" });
  };

  return (
    <div ref={lugar} className={css.palavras} inert={parada} onClick={clique} onKeyDown={tecla} onFocus={(e) => setFoco(qual(e) ?? foco)}>
      {vaos.map((c, i) => (
        <span key={i} className={css.tarja} style={c} />
      ))}
      {palavras.map((_, i) => (
        <button key={i} type="button" data-i={i} className={tarjas.has(i) ? css.coberta : css.palavra} style={tarjas.get(i) ?? caixas[i]} tabIndex={i === primeiro ? 0 : -1} aria-label={textos[i]} aria-pressed={tarjas.has(i)} />
      ))}
    </div>
  );
}

const meio = (c: Caixa) => c.left + c.width / 2;

function vaiPara({ key, ctrlKey }: { key: string; ctrlKey: boolean }, i: number, { palavras }: Folha, caixas: readonly Caixa[]): number | "anterior" | "seguinte" | null {
  const linha = palavras[i]!.linha;
  const fimDaLinha = palavras.findLastIndex((p) => p.linha === linha);
  const comeco = palavras.findIndex((p) => p.linha === linha);
  /** Na linha de cima ou de baixo, a que está mais perto. */
  const naLinha = (outra: number) => {
    let melhor = -1;
    for (const [k, p] of palavras.entries()) {
      if (p.linha === outra && (melhor < 0 || Math.abs(meio(caixas[k]!) - meio(caixas[i]!)) < Math.abs(meio(caixas[melhor]!) - meio(caixas[i]!)))) melhor = k;
    }
    return melhor;
  };
  switch (key) {
    case "ArrowLeft":
      return i > 0 ? i - 1 : "anterior";
    case "ArrowRight":
      return i + 1 < palavras.length ? i + 1 : "seguinte";
    case "ArrowUp":
      return comeco > 0 ? naLinha(palavras[comeco - 1]!.linha) : "anterior";
    case "ArrowDown":
      return fimDaLinha + 1 < palavras.length ? naLinha(palavras[fimDaLinha + 1]!.linha) : "seguinte";
    case "Home":
      return ctrlKey ? 0 : comeco;
    case "End":
      return ctrlKey ? palavras.length - 1 : fimDaLinha;
    case "PageUp":
      return "anterior";
    case "PageDown":
      return "seguinte";
    default:
      return null;
  }
}
