import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { quadroNaPagina, quadroNaTela, tamanhoNaTela, type Caixa } from "../../leitura/medidas.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { arredondar } from "../pagina/quadros.ts";
import { sessaoDe, type AreaNova } from "../pagina/sessao.ts";
import { arrastar, pontoNaFolha } from "./arrastar.ts";
import { ALCAS, entrePontos, esticar, MENOR, mover, passoDaSeta, type Alca } from "./quadro-novo.ts";
import css from "./AreaNaFolha.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

/** Com "Selecionar área" ligado, o mouse marca um pedaço da folha em vez de selecionar o texto. */
export function AreaNaFolha({ leitura, pagina, escala }: Props) {
  const sessao = sessaoDe(leitura);
  const { ferramenta, area } = usarLoja(sessao);
  if (ferramenta !== "area") return null;

  const folha = tamanhoNaTela(pagina, escala);
  const guarda = (c: Caixa | null, pronta: boolean) => {
    const quadro = c && arredondar(quadroNaPagina(pagina, escala, { x: c.left, y: c.top }, { x: c.left + c.width, y: c.top + c.height }));
    // Esc no meio do caminho já desligou tudo.
    sessao.mudar((s) => (s.ferramenta === "area" ? { ...s, area: quadro && { pagina: pagina.numero, quadro, pronta } } : s));
  };
  const marca = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // Sem isto, começaria também uma seleção de texto.
    e.preventDefault();
    const de = pontoNaFolha(e.currentTarget, e);
    let caixa: Caixa | null = null;
    guarda(null, false);
    arrastar(e.nativeEvent, e.currentTarget, {
      move: (p) => guarda((caixa = entrePontos(de, p, folha)), false),
      fim: (desistiu) => guarda(!desistiu && caixa && caixa.width >= MENOR && caixa.height >= MENOR ? caixa : null, true),
    });
  };

  return (
    <>
      <div className={css.papel} onPointerDown={marca} />
      {area?.pagina === pagina.numero && <Moldura area={area} caixa={quadroNaTela(pagina, escala, area.quadro)} folha={folha} aoMudar={guarda} />}
    </>
  );
}

interface DaMoldura {
  area: AreaNova;
  caixa: Caixa;
  folha: { largura: number; altura: number };
  aoMudar: (caixa: Caixa, pronta: boolean) => void;
}

/** Metade do desenho da alça: na beirada da folha, ela encosta em vez de sair cortada. */
const MEIA_ALCA = 5;

function Moldura({ area, caixa, folha, aoMudar }: DaMoldura) {
  const peca = useRef<HTMLDivElement>(null);
  const { pronta } = area;
  // O teclado continua de onde o mouse parou.
  useEffect(() => {
    if (pronta) peca.current?.focus({ preventScroll: true });
  }, [pronta]);
  const andou = useRef(false);
  useLayoutEffect(() => {
    if (andou.current) peca.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    andou.current = false;
  }, [caixa.left, caixa.top, caixa.width, caixa.height]);

  /** `alca` nula: a área toda anda. */
  const puxa = (alca: Alca | null) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const de = pontoNaFolha(e.currentTarget.closest("[data-folha]")!, e);
    let nova = caixa;
    arrastar(e.nativeEvent, e.currentTarget, {
      move: (p) => aoMudar((nova = alca ? esticar(caixa, alca, p.x - de.x, p.y - de.y, folha) : mover(caixa, p.x - de.x, p.y - de.y, folha)), false),
      fim: (desistiu) => aoMudar(desistiu ? caixa : nova, true),
    });
  };
  const tecla = (e: KeyboardEvent) => {
    const passo = passoDaSeta(e);
    if (!passo || e.altKey) return;
    e.preventDefault();
    andou.current = true;
    aoMudar(e.shiftKey ? esticar(caixa, { x: 1, y: 1 }, passo.x, passo.y, folha) : mover(caixa, passo.x, passo.y, folha), true);
  };

  // Numa área estreita, as alças do meio cobririam as dos cantos.
  const cabe = ({ x, y }: Alca) => (x !== 0 || caixa.width >= 56) && (y !== 0 || caixa.height >= 56);
  const lugar = (lado: number, de: number, tamanho: number, fim: number) => Math.min(Math.max(de + ((lado + 1) / 2) * tamanho, MEIA_ALCA), fim - MEIA_ALCA) - de;

  return (
    <div
      ref={peca}
      className={css.area}
      style={caixa}
      tabIndex={-1}
      data-area-nova=""
      role="application"
      aria-label="Área selecionada"
      aria-description="As setas movem, Shift com as setas estica, Enter vai para as cores, Esc desliga."
      onPointerDown={puxa(null)}
      onKeyDown={tecla}
    >
      {pronta &&
        ALCAS.filter(cabe).map((a) => (
          <i key={`${a.x} ${a.y}`} className={css.alca} data-alca={`${a.x} ${a.y}`} style={{ left: lugar(a.x, caixa.left, caixa.width, folha.largura), top: lugar(a.y, caixa.top, caixa.height, folha.altura) }} onPointerDown={puxa(a)} />
        ))}
    </div>
  );
}
