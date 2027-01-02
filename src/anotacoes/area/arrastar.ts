// ARRASTAR NA FOLHA, com o mouse, o dedo ou a caneta. Perto da borda da janela, as folhas rolam e o arrasto continua.
import type { Ponto } from "../../leitura/medidas.ts";

const BORDA = 28;

interface Arrasto {
  /** Onde o mouse está agora, em pixels da folha (pode ter saído dela) e da janela. */
  move: (ponto: Ponto, naJanela: NaJanela) => void;
  /** `desistiu`: a pessoa apertou Esc, ou o Windows tirou o mouse dela. */
  fim?: (desistiu: boolean) => void;
  /** O que se arrasta passa de uma folha para outra: a rolagem não para no fim desta. */
  entreFolhas?: boolean;
}
type NaJanela = Pick<PointerEvent, "clientX" | "clientY">;

export const pontoNaFolha = (folha: Element, e: NaJanela): Ponto => {
  const r = folha.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

/** Começa num `pointerdown` de uma peça que está dentro da folha. */
export function arrastar(e: PointerEvent, peca: Element, { move, fim, entreFolhas }: Arrasto) {
  const folha = peca.closest("[data-folha]");
  const janela = peca.closest<HTMLElement>("[data-foco], [data-rola]");
  if (!folha || !janela) return;
  let ultimo: PointerEvent = e;
  let quadro = 0;
  const parar = new AbortController();
  const { signal } = parar;

  const rola = () => {
    quadro = 0;
    const r = janela.getBoundingClientRect();
    const f = folha.getBoundingClientRect();
    /** Só enquanto a folha continua para aquele lado, se o que se arrasta não sai dela. */
    const passo = (v: number, de: number, tamanho: number, daFolha: number, ateAFolha: number) => {
      const ate = de + tamanho;
      const d = v < de + BORDA && (entreFolhas || daFolha < de) ? v - de - BORDA : v > ate - BORDA && (entreFolhas || ateAFolha > ate) ? v - ate + BORDA : 0;
      return Math.sign(d) * Math.min(40, Math.abs(d) * 0.35);
    };
    const [x, y] = [passo(ultimo.clientX, r.left, janela.clientWidth, f.left, f.right), passo(ultimo.clientY, r.top, janela.clientHeight, f.top, f.bottom)];
    if (!x && !y) return;
    const antes = [janela.scrollLeft, janela.scrollTop];
    janela.scrollLeft += x;
    janela.scrollTop += y;
    if (janela.scrollLeft === antes[0] && janela.scrollTop === antes[1]) return;
    move(pontoNaFolha(folha, ultimo), ultimo);
    quadro = requestAnimationFrame(rola);
  };
  const acaba = (desistiu: boolean) => {
    parar.abort();
    cancelAnimationFrame(quadro);
    fim?.(desistiu);
  };

  window.addEventListener("pointermove", (m) => {
    if (m.pointerId !== e.pointerId) return;
    ultimo = m;
    move(pontoNaFolha(folha, m), m);
    quadro ||= requestAnimationFrame(rola);
  }, { signal });
  window.addEventListener("pointerup", (m) => m.pointerId === e.pointerId && acaba(false), { signal });
  window.addEventListener("pointercancel", (m) => m.pointerId === e.pointerId && acaba(true), { signal });
  window.addEventListener("blur", () => acaba(true), { signal });
  window.addEventListener("keydown", (t) => {
    if (t.key !== "Escape") return;
    t.preventDefault();
    t.stopPropagation();
    acaba(true);
  }, { signal, capture: true });
}
