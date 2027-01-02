import { useCallback, useLayoutEffect, useRef, type ComponentProps } from "react";
import type { Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { quadroNaTela, type Caixa } from "../../leitura/medidas.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { ondePor, porDentro, VAO, type Passa } from "./lugar.ts";
import css from "./Flutuante.module.css";

interface Props extends ComponentProps<"div"> {
  leitura: Leitura;
  /** O trecho, em volta do qual ela fica. Uma nota não tem quadros: vale o balão dela. */
  partes: readonly { pagina: number; quadros: readonly Quadro[]; nota?: string }[];
  passa: Passa;
  /** Quanto ela se afasta do trecho. */
  vao?: number;
  /**
   * Quando não há lugar sem cobrir o trecho, some (a barrinha), segue embaixo dele, mesmo saindo da vista (o cartão), ou
   * fica por cima dele, no pé da janela (a barrinha da área, que pode ser do tamanho da folha).
   */
  semLugar: "some" | "segue" | "dentro";
}

/** Uma peça solta em cima das folhas, presa a um trecho: acompanha a rolagem e o zoom sem crescer com eles. */
export function Flutuante({ leitura, partes, passa, vao = VAO, semLugar, className = "", ...resto }: Props) {
  const mesa = mesaDe(leitura.pdf);
  const peca = useRef<HTMLDivElement>(null);

  const linhas = useCallback((): Caixa[] => {
    const palco = peca.current!.parentElement!;
    const { escala, montadas } = mesa.cena();
    const canto = palco.getBoundingClientRect();
    return partes.flatMap(({ pagina, quadros, nota }) => {
      if (nota !== undefined) {
        const balao = palco.parentElement!.querySelector(`[data-nota="${CSS.escape(nota)}"]`)?.getBoundingClientRect();
        return balao ? [{ left: balao.left - canto.left, top: balao.top - canto.top, width: balao.width, height: balao.height }] : [];
      }
      const folha = palco.parentElement!.querySelector(`[data-folha="${pagina}"]`)?.getBoundingClientRect();
      const montada = montadas.find((m) => m.pagina.numero === pagina);
      if (!folha || !montada) return [];
      return quadros.map((q) => {
        const c = quadroNaTela(montada.pagina, escala, q);
        return { ...c, left: c.left + folha.left - canto.left, top: c.top + folha.top - canto.top };
      });
    });
  }, [mesa, partes]);

  const poe = useCallback(() => {
    const p = peca.current;
    if (!p) return;
    const palco = p.parentElement!;
    const [medida, janela] = [
      { width: p.offsetWidth, height: p.offsetHeight },
      { width: palco.clientWidth, height: palco.clientHeight },
    ];
    const ls = linhas();
    const ultima = ls.at(-1);
    const lugar = ondePor(ls, medida, janela, passa, vao) ?? (ultima && semLugar === "dentro" ? porDentro(ultima, medida, janela) : null);
    // `opacity`, e não `visibility`: a peça escondida não pode perder o foco de quem está nela.
    p.style.opacity = lugar || (ultima && semLugar === "segue") ? "" : "0";
    p.style.pointerEvents = p.style.opacity ? "none" : "";
    const noFim = ultima && (passa === "do-comeco" ? ultima.left : ultima.left + ultima.width + passa - medida.width);
    const onde = lugar ?? (ultima && { left: Math.max(12, Math.min(noFim!, janela.width - medida.width - 12)), top: ultima.top + ultima.height + vao });
    if (onde) p.style.transform = `translate(${onde.left}px, ${onde.top}px)`;
  }, [linhas, passa, vao, semLugar]);

  useLayoutEffect(() => {
    poe();
    const palco = peca.current!.parentElement!;
    const mede = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(poe);
    mede?.observe(peca.current!);
    mede?.observe(palco);
    // A cena nova só está no documento depois que o React a põe lá.
    const parar = mesa.ouvirCena(() => requestAnimationFrame(poe));
    const pai = palco.parentElement!;
    pai.addEventListener("scroll", poe, { capture: true, passive: true });
    return () => {
      mede?.disconnect();
      parar();
      pai.removeEventListener("scroll", poe, { capture: true });
    };
  }, [poe, mesa]);

  // Acabou de abrir e não cabe: as folhas sobem o que falta.
  useLayoutEffect(() => {
    const p = peca.current!;
    const palco = p.parentElement!;
    const ls = linhas();
    const ultima = ls.at(-1);
    if (!ultima || semLugar === "dentro" || ondePor(ls, { width: p.offsetWidth, height: p.offsetHeight }, { width: palco.clientWidth, height: palco.clientHeight }, passa, vao)) return;
    const pe = ultima.top + ultima.height;
    const falta = pe + vao + p.offsetHeight + 24 - palco.clientHeight;
    if (pe > 0 && pe <= palco.clientHeight + ultima.height && falta > 0) mesa.rolarPor(0, falta);
  }, [mesa, linhas, passa, vao, semLugar]);

  // O Tab voltou a ela com as folhas já longe do trecho: elas voltam a ele, para o foco não ficar num lugar que não se vê.
  const aoReceberOFoco = () => {
    const p = peca.current!;
    const [dela, janela] = [p.getBoundingClientRect(), p.parentElement!.getBoundingClientRect()];
    const sumiu = p.style.opacity === "0" || dela.bottom < janela.top || dela.top > janela.bottom;
    const ultima = partes.at(-1);
    if (semLugar !== "segue" || !sumiu || !ultima) return;
    const q = ultima.quadros.at(-1);
    mesa.irPara({ pagina: ultima.pagina, ...(q && { x: q.x1, y: q.y2 }) }, { folga: 48 });
  };

  return <div {...resto} ref={peca} className={`${css.peca} ${className}`} onFocus={aoReceberOFoco} />;
}
