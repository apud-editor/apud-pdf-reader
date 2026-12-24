// UM DESENHO DO PDF COM A COR DA PÁGINA (ver "A cor da página" em tema.css): a folha, as miniaturas e o que se vê de um link.
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { CorDaPagina } from "../../tema/tema.ts";
import { folhaInteira, quadroNaTela, tamanhoNaTela, type Caixa } from "../medidas.ts";
import type { Fotos } from "./fotos.ts";
import css from "./Pintada.module.css";

interface Props {
  tela: HTMLCanvasElement;
  /** O pedaço do papel que ela mostra. Nulo: exatamente a folha. */
  parte: Quadro | null;
  pagina: Pagina;
  escala: number;
  fotos: Fotos;
  cor: CorDaPagina;
}

/** Põe no lugar a imagem já pronta, com a cor da página. Trocar uma pela outra não o deixa vazio nem por um instante. */
export function Pintada({ tela, parte, pagina, escala, fotos, cor }: Props) {
  const lugar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => lugar.current!.replaceChildren(tela), [tela]);
  const onde = parte && emPontosDeLuz(quadroNaTela(pagina, escala, parte));
  const style: CSSProperties & { "--acerto"?: string } = onde ?? { inset: 0 };
  if (fotos.tipo === "escaneada") style["--acerto"] = `brightness(${fotos.luz}) contrast(${fotos.contraste})`;
  return (
    <div className={css.imagem} style={style} data-fotos={fotos.tipo} data-escura={cor === "escura" || undefined} aria-hidden="true">
      <div ref={lugar} className={css.tinta} />
      {cor === "escura" && fotos.tipo === "no-meio" && <ComoSao pintura={tela} parte={parte ?? folhaInteira(pagina)} pagina={pagina} quadros={fotos.quadros} />}
    </div>
  );
}

/** Quantos pontos em volta da foto podem ter um resto dela, conforme a imagem se arredonda. */
const BEIRADA = 4;

/** Na página escura, as fotos por cima dela, com as cores que têm. */
function ComoSao({ pintura, parte, pagina, quadros }: { pintura: HTMLCanvasElement; parte: Quadro; pagina: Pagina; quadros: readonly Quadro[] }) {
  const tela = useRef<HTMLCanvasElement>(null);
  // O retângulo em volta de todas, em pixels da imagem. É dele o tamanho da tela de cima, e não da página.
  const lugar = useMemo(() => {
    const [largura, altura] = [pintura.width, pintura.height];
    const vista = { ...pagina, origem: { x: parte.x1, y: parte.y1 }, largura: parte.x2 - parte.x1, altura: parte.y2 - parte.y1 };
    const vezes = largura / tamanhoNaTela(vista, 1).largura;
    const caixas = quadros
      .map((q) => quadroNaTela(vista, vezes, q))
      .map((c) => ({ x1: Math.max(0, Math.ceil(c.left) + 1), y1: Math.max(0, Math.ceil(c.top) + 1), x2: Math.min(largura, Math.floor(c.left + c.width) - 1), y2: Math.min(altura, Math.floor(c.top + c.height) - 1) }))
      .filter((c) => c.x2 > c.x1 && c.y2 > c.y1)
      // Os pontos da beirada são meio foto e meio papel. Eles somem debaixo do vizinho de dentro, repetido para fora:
      // senão sairiam como um fio claro em volta da foto.
      .map((c) => ({ dentro: c, x1: Math.max(0, c.x1 - BEIRADA), y1: Math.max(0, c.y1 - BEIRADA), x2: Math.min(largura, c.x2 + BEIRADA), y2: Math.min(altura, c.y2 + BEIRADA) }));
    if (!caixas.length) return null;
    const [x, y] = [Math.min(...caixas.map((c) => c.x1)), Math.min(...caixas.map((c) => c.y1))];
    return { x, y, l: Math.max(...caixas.map((c) => c.x2)) - x, a: Math.max(...caixas.map((c) => c.y2)) - y, largura, altura, caixas };
  }, [pintura, parte, pagina, quadros]);

  useLayoutEffect(() => {
    const t = tela.current;
    if (!t || !lugar) return;
    t.width = lugar.l;
    t.height = lugar.a;
    const c = t.getContext("2d")!;
    c.translate(-lugar.x, -lugar.y);
    for (const { dentro: d, ...f } of lugar.caixas) {
      const [l, a] = [d.x2 - d.x1, d.y2 - d.y1];
      const pedaco = (x: number, y: number, l: number, a: number, px: number, py: number, pl: number, pa: number) => pl && pa && c.drawImage(pintura, x, y, l, a, px, py, pl, pa);
      pedaco(d.x1, d.y1, l, 1, f.x1, f.y1, f.x2 - f.x1, d.y1 - f.y1);
      pedaco(d.x1, d.y2 - 1, l, 1, f.x1, d.y2, f.x2 - f.x1, f.y2 - d.y2);
      pedaco(d.x1, d.y1, 1, a, f.x1, d.y1, d.x1 - f.x1, a);
      pedaco(d.x2 - 1, d.y1, 1, a, d.x2, d.y1, f.x2 - d.x2, a);
      pedaco(d.x1, d.y1, l, a, d.x1, d.y1, l, a);
    }
    // Devolve a memória na hora, sem esperar a faxina do navegador.
    return () => void (t.width = t.height = 0);
  }, [pintura, lugar]);

  if (!lugar) return null;
  const { x, y, l, a, largura, altura } = lugar;
  const por = (v: number, de: number) => `${(v / de) * 100}%`;
  return <canvas ref={tela} className={css.comoSao} style={{ left: por(x, largura), top: por(y, altura), width: por(l, largura), height: por(a, altura) }} />;
}

/** Começa e acaba num ponto de luz da tela, como a folha: senão a imagem sairia borrada. */
function emPontosDeLuz({ left, top, width, height }: Caixa): Caixa {
  const certo = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;
  const [x, y] = [certo(left), certo(top)];
  return { left: x, top: y, width: certo(left + width) - x, height: certo(top + height) - y };
}
