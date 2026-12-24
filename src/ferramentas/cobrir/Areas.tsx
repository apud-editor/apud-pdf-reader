// AS ÁREAS COBERTAS DE UMA PÁGINA, e o papel onde se desenha uma nova: com o mouse, ou com Enter e as setas.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { arrastar, pontoNaFolha } from "../../anotacoes/area/arrastar.ts";
import { entrePontos, esticar, mover, passoDaSeta } from "../../anotacoes/area/quadro-novo.ts";
import type { Pagina } from "../../contratos/pdf.ts";
import { quadroNaPagina, quadroNaTela, tamanhoNaTela, type Caixa } from "../../leitura/medidas.ts";
import type { Mexer } from "./Paginas.tsx";
import { mudarArea, por, tirarArea, type Area } from "./tarjas.ts";
import css from "./Cobrir.module.css";

/** Menos que isto foi um clique. */
const MENOR = 4;
/** A que o teclado põe: uma linha de texto, no meio do que se vê. */
const DO_TECLADO = { width: 160, height: 20 };
const COMO = "As setas movem, Shift com as setas estica, Delete tira.";

interface Props {
  areas: readonly Area[];
  pagina: Pagina;
  escala: number;
  /** Está em "Uma área". */
  desenhar: boolean;
  desligada: boolean;
  mexer: Mexer;
}

export function Areas({ areas, pagina, escala, desenhar, desligada, mexer }: Props) {
  const papel = useRef<HTMLButtonElement>(null);
  const [nova, setNova] = useState<Caixa | null>(null);
  /** A que acabou de sair do teclado recebe o foco. */
  const focar = useRef(false);
  const folha = tamanhoNaTela(pagina, escala);
  const numero = pagina.numero - 1;
  const daqui = areas.filter((a) => a.pagina === numero);
  const naPagina = (c: Caixa) => quadroNaPagina(pagina, escala, { x: c.left, y: c.top }, { x: c.left + c.width, y: c.top + c.height });

  useEffect(() => {
    if (focar.current) papel.current?.parentElement?.querySelector<HTMLElement>("[data-area]:last-of-type")?.focus();
    focar.current = false;
  }, [daqui.length]);

  const marca = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // Sem isto, começaria também uma seleção de texto.
    e.preventDefault();
    const de = pontoNaFolha(e.currentTarget, e);
    let caixa: Caixa | null = null;
    arrastar(e.nativeEvent, e.currentTarget, {
      move: (p) => setNova((caixa = entrePontos(de, p, folha))),
      fim: (desistiu) => {
        setNova(null);
        const c = caixa;
        if (!desistiu && c && c.width >= MENOR && c.height >= MENOR) mexer((t) => por(t, { pagina: numero, quadro: naPagina(c) }));
      },
    });
  };
  const doTeclado = () => {
    const [f, janela] = [papel.current!.getBoundingClientRect(), papel.current!.closest("[data-rola]")?.getBoundingClientRect()];
    const [de, ate] = [Math.max(f.top, janela?.top ?? f.top), Math.min(f.bottom, janela?.bottom ?? f.bottom)];
    const caixa = mover({ ...DO_TECLADO, left: (folha.largura - DO_TECLADO.width) / 2, top: (de + ate) / 2 - f.top - DO_TECLADO.height / 2 }, 0, 0, folha);
    focar.current = true;
    mexer((t) => por(t, { pagina: numero, quadro: naPagina(caixa) }));
  };
  /** O botão some junto com a tarja: o foco segue para o papel ou, em "Palavras", para a palavra da vez. */
  const tirar = (area: Area, el: HTMLElement) => {
    (papel.current ?? el.closest("[data-folha]")!.querySelector<HTMLElement>('[data-i][tabindex="0"]'))?.focus({ preventScroll: true });
    mexer((t) => tirarArea(t, area.id));
  };
  const tecla = (area: Area, caixa: Caixa) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      return tirar(area, e.currentTarget);
    }
    const passo = passoDaSeta(e);
    if (!passo || e.altKey) return;
    e.preventDefault();
    const outra = e.shiftKey ? esticar(caixa, { x: 1, y: 1 }, passo.x, passo.y, folha, MENOR) : mover(caixa, passo.x, passo.y, folha);
    mexer((t) => mudarArea(t, area.id, naPagina(outra)), `area ${area.id}`);
  };

  return (
    <>
      {desenhar && (
        // O clique do mouse não faz nada; o do teclado chega sem posição nenhuma.
        <button ref={papel} type="button" className={css.papel} aria-label={`Pôr uma tarja na página ${pagina.numero}`} aria-description={COMO} onPointerDown={marca} onClick={(e) => e.detail === 0 && doTeclado()} />
      )}
      {daqui.map((a) => {
        const caixa = quadroNaTela(pagina, escala, a.quadro);
        return (
          <button key={a.id} type="button" data-area="" className={css.area} style={caixa} disabled={desligada} aria-label="Tirar esta tarja" aria-description={COMO} onClick={(e) => tirar(a, e.currentTarget)} onKeyDown={tecla(a, caixa)} />
        );
      })}
      {nova && <span className={css.tarja} style={nova} />}
    </>
  );
}
