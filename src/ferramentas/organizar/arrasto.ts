// ARRASTAR PÁGINAS NA MESA. É feito aqui, e não com o arrastar do navegador, porque a janela já usa aquele para os
// arquivos que vêm de fora.
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { usarAtalhos } from "../../pecas/teclado.ts";

type Lado = "antes" | "depois";
export interface Arrasto {
  ids: ReadonlySet<string>;
  alvo: { id: string; lado: Lado } | null;
}

interface Mesa {
  podePegar(): boolean;
  /** As que vão junto com a que se pegou. */
  quaisCom(id: string): ReadonlySet<string>;
  soltar(ids: ReadonlySet<string>, alvo: string, lado: Lado): void;
}

/** A distância da beirada em que a mesa começa a rolar, e o quanto rola, no máximo, em cada quadro. */
const BEIRADA = 70;
const PASSO = 22;

export function usarArrasto(grade: RefObject<HTMLElement | null>, mesa: Mesa) {
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  /** O que acompanha o mouse. Mexe-se nele direto: a cada movimento, a tela não se desenha de novo. */
  const sombra = useRef<HTMLDivElement>(null);
  const pegou = useRef<{ id: string; x: number; y: number; peca: HTMLElement } | null>(null);
  const mouse = useRef({ x: 0, y: 0 });
  const agora = useRef(arrasto);
  agora.current = arrasto;

  const acabar = (vale: boolean) => {
    const a = agora.current;
    pegou.current = null;
    if (!a) return;
    setArrasto(null);
    sombra.current?.replaceChildren();
    // O clique que vem depois de soltar não é uma escolha.
    const calar = (e: Event) => e.stopPropagation();
    window.addEventListener("click", calar, { capture: true });
    setTimeout(() => window.removeEventListener("click", calar, { capture: true }));
    if (vale && a.alvo) mesa.soltar(a.ids, a.alvo.id, a.alvo.lado);
  };
  usarAtalhos({ Esc: () => acabar(false) }, !!arrasto);

  const mirar = () => {
    const a = agora.current;
    if (!a) return;
    const { x, y } = mouse.current;
    if (sombra.current) sombra.current.style.transform = `translate(${x}px, ${y}px)`;
    const embaixo = document.elementFromPoint(x, y);
    const folha = embaixo?.closest<HTMLElement>("[data-folha]");
    let alvo = a.alvo;
    if (folha) {
      const q = folha.getBoundingClientRect();
      alvo = { id: folha.dataset.folha!, lado: x < q.left + q.width / 2 ? "antes" : "depois" };
    } else if (embaixo?.closest("[data-juntar]")) {
      const ultima = [...grade.current!.querySelectorAll<HTMLElement>("[data-folha]")].at(-1);
      if (ultima) alvo = { id: ultima.dataset.folha!, lado: "depois" };
    }
    if (alvo && a.ids.has(alvo.id)) alvo = null;
    if (alvo?.id !== a.alvo?.id || alvo?.lado !== a.alvo?.lado) setArrasto({ ...a, alvo });
  };

  // Perto da beirada, a mesa rola sozinha, mesmo com o mouse parado.
  const andando = !!arrasto;
  useEffect(() => {
    if (!andando) return;
    const rolo = grade.current!.closest<HTMLElement>("[data-rola]")!;
    let quadro = requestAnimationFrame(function rola() {
      const { top, bottom } = rolo.getBoundingClientRect();
      const { y } = mouse.current;
      const forca = y < top + BEIRADA ? (y - top - BEIRADA) / BEIRADA : y > bottom - BEIRADA ? (y - bottom + BEIRADA) / BEIRADA : 0;
      if (forca) {
        rolo.scrollTop += Math.max(-1, Math.min(1, forca)) * PASSO;
        mirar();
      }
      quadro = requestAnimationFrame(rola);
    });
    return () => cancelAnimationFrame(quadro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [andando]);

  const gestos = {
    onPointerDown(e: PointerEvent) {
      const peca = (e.target as Element).closest<HTMLElement>("[data-folha]");
      if (!peca || e.button !== 0 || e.pointerType === "touch" || !mesa.podePegar()) return;
      pegou.current = { id: peca.dataset.folha!, x: e.clientX, y: e.clientY, peca };
    },
    onPointerMove(e: PointerEvent) {
      const p = pegou.current;
      if (!p) return;
      mouse.current = { x: e.clientX, y: e.clientY };
      if (!agora.current) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        const ids = mesa.quaisCom(p.id);
        porNaSombra(sombra.current!, p.peca, ids.size);
        agora.current = { ids, alvo: null };
        setArrasto(agora.current);
      }
      mirar();
    },
    onPointerUp: () => acabar(true),
    onPointerCancel: () => acabar(false),
  };
  return { arrasto, sombra, gestos };
}

/** Uma cópia pequena da página que se pegou e, se vão várias, quantas. */
function porNaSombra(sombra: HTMLElement, peca: HTMLElement, quantas: number) {
  const papel = peca.querySelector<HTMLElement>("[data-papel]")!;
  const copia = papel.cloneNode() as HTMLElement;
  const imagem = papel.querySelector("canvas");
  if (imagem) {
    const tela = document.createElement("canvas");
    [tela.width, tela.height] = [imagem.width, imagem.height];
    tela.getContext("2d")?.drawImage(imagem, 0, 0);
    copia.append(tela);
  }
  sombra.replaceChildren(copia);
  if (quantas > 1) sombra.append(Object.assign(document.createElement("strong"), { textContent: quantas }));
}
