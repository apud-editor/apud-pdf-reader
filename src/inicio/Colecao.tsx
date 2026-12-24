import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { abrirPdf } from "../moldura/abas.ts";
import { FioDeMel } from "../pecas/FioDeMel.tsx";
import { usarCapa, type Capas } from "./capas.ts";
import { Capa } from "./Capa.tsx";
import type { Modo } from "./escolhas.ts";
import { Estrela } from "./Estrela.tsx";
import type { PdfNoInicio } from "./estante.ts";
import { colunasEm, faixaVisivel, linhasDe, lugarDe, MEDIDAS } from "./grade.ts";
import type { AoPedirMenu } from "./MenuDoPdf.tsx";
import { andou, emDia, ondeParou } from "./palavras.ts";
import css from "./Colecao.module.css";

interface Props {
  /** Para o leitor de tela. */
  nome: string;
  pdfs: readonly PdfNoInicio[];
  modo: Modo;
  capas: Capas;
  /** O que rola: a grade só desenha o que está perto da vista. */
  rolo: RefObject<HTMLElement | null>;
  /** Na busca, a página em que o texto foi achado. */
  paginas?: ReadonlyMap<string, number>;
  eFavorito: (chave: string) => boolean;
  aoFavoritar: (pdf: PdfNoInicio) => void;
  aoPedirMenu: AoPedirMenu;
}

/** Os PDFs em miniaturas ou em lista. As setas andam por eles; o Tab passa por um só. */
export function Colecao({ nome, pdfs, modo, capas, rolo, paginas, eFavorito, aoFavoritar, aoPedirMenu }: Props) {
  const lista = useRef<HTMLUListElement>(null);
  const [vista, setVista] = useState({ largura: 0, de: 0, ate: 0 });
  const [foco, setFoco] = useState(0);
  /** O que tem de receber o foco assim que estiver na tela. */
  const querFoco = useRef(-1);
  const medidas = MEDIDAS[modo];
  const colunas = colunasEm(vista.largura, modo);
  const atual = Math.min(foco, pdfs.length - 1);

  const medir = useCallback(() => {
    const l = lista.current;
    const r = rolo.current;
    if (!l || !r) return;
    const largura = l.clientWidth;
    const { de, ate } = faixaVisivel(r.getBoundingClientRect().top - l.getBoundingClientRect().top, r.clientHeight, colunasEm(largura, modo), modo);
    setVista((v) => (v.largura === largura && v.de === de && v.ate === ate ? v : { largura, de, ate }));
  }, [rolo, modo]);

  // O que está em cima da grade muda de altura (o destaque chega, a busca começa): mede de novo a cada mudança.
  useLayoutEffect(medir);
  useEffect(() => {
    const r = rolo.current!;
    r.addEventListener("scroll", medir, { passive: true });
    const olha = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    olha?.observe(r);
    olha?.observe(lista.current!);
    return () => {
      r.removeEventListener("scroll", medir);
      olha?.disconnect();
    };
  }, [rolo, medir]);

  const peca = (i: number) => lista.current?.querySelector<HTMLElement>(`[data-indice="${i}"]`);

  useLayoutEffect(() => {
    const p = querFoco.current < 0 ? null : peca(querFoco.current);
    if (!p) return;
    querFoco.current = -1;
    p.focus({ preventScroll: true });
  });

  function irPara(i: number) {
    const alvo = Math.max(0, Math.min(pdfs.length - 1, i));
    const r = rolo.current!;
    const caixa = r.getBoundingClientRect();
    const topo = lista.current!.getBoundingClientRect().top + lugarDe(alvo, vista.largura, modo).y - caixa.top;
    const folga = 24;
    if (topo < folga) r.scrollTop += topo - folga;
    else if (topo + medidas.altura > r.clientHeight - folga) r.scrollTop += topo + medidas.altura - r.clientHeight + folga;
    querFoco.current = alvo;
    setFoco(alvo);
    // Se já era o da vez, o estado não muda e ninguém redesenha: o foco vai direto.
    peca(alvo)?.focus({ preventScroll: true });
  }

  // O que tinha o foco saiu da lista (tirado do Início, por exemplo): o foco vai para quem ficou no lugar dele.
  const tinhaFoco = useRef(false);
  useEffect(() => {
    if (tinhaFoco.current && pdfs.length && document.activeElement === document.body) irPara(atual);
  }, [pdfs]);

  const tecla = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const porTela = Math.max(1, Math.floor((rolo.current?.clientHeight ?? 0) / medidas.passo)) * colunas;
    const passos: Record<string, number> = {
      ArrowDown: atual + colunas,
      ArrowUp: atual - colunas,
      ArrowRight: atual + 1,
      ArrowLeft: atual - 1,
      Home: 0,
      End: pdfs.length - 1,
      PageDown: atual + porTela,
      PageUp: atual - porTela,
    };
    const para = passos[e.key];
    if (para === undefined || (modo === "lista" && (e.key === "ArrowRight" || e.key === "ArrowLeft"))) return;
    e.preventDefault();
    // Numa grade, a seta para cima na primeira linha e a para baixo na última não vão para outro canto.
    if (e.key === "ArrowUp" && para < 0) return;
    if (e.key === "ArrowDown" && para >= pdfs.length && Math.floor(atual / colunas) === linhasDe(pdfs.length, colunas) - 1) return;
    irPara(para);
  };

  const visiveis = [];
  for (let i = vista.de; i < Math.min(vista.ate, pdfs.length); i++) visiveis.push(i);
  // Quem tem o foco continua na página mesmo longe da vista: sem isto, rolar com o mouse perderia o lugar do teclado.
  if (atual >= 0 && (atual < vista.de || atual >= vista.ate)) visiveis.push(atual);
  const Peca = modo === "lista" ? Linha : Cartao;

  return (
    <ul
      ref={lista}
      aria-label={nome}
      className={css.colecao}
      style={{ height: linhasDe(pdfs.length, colunas) * medidas.passo - medidas.passo + medidas.altura }}
      onKeyDown={tecla}
      onFocus={() => (tinhaFoco.current = true)}
      onBlur={(e) => {
        // Quem some da página não avisa para onde o foco foi: só conta como saída o que foi para outro lugar.
        if (e.relatedTarget) tinhaFoco.current = e.currentTarget.contains(e.relatedTarget);
      }}
    >
      {visiveis.map((i) => {
        const pdf = pdfs[i]!;
        return (
          <Peca
            key={pdf.chave}
            pdf={pdf}
            indice={i}
            quantos={pdfs.length}
            onde={lugarDe(i, vista.largura, modo)}
            naVez={i === atual}
            capas={capas}
            pagina={paginas?.get(pdf.chave)}
            favorito={eFavorito(pdf.chave)}
            aoFocar={setFoco}
            aoFavoritar={aoFavoritar}
            aoPedirMenu={aoPedirMenu}
          />
        );
      })}
    </ul>
  );
}

interface DaPeca {
  pdf: PdfNoInicio;
  indice: number;
  quantos: number;
  onde: { x: number; y: number };
  /** O Tab para neste. */
  naVez: boolean;
  capas: Capas;
  pagina?: number;
  favorito: boolean;
  aoFocar: (indice: number) => void;
  aoFavoritar: (pdf: PdfNoInicio) => void;
  aoPedirMenu: AoPedirMenu;
}

const igual = (a: DaPeca, b: DaPeca) =>
  (Object.keys(a) as (keyof DaPeca)[]).every((k) => a[k] === b[k] || (k === "onde" && a.onde.x === b.onde.x && a.onde.y === b.onde.y));

const abrir = (pdf: PdfNoInicio) => abrirPdf(pdf.caminho, pdf.arquivo);

/** O que as duas formas têm em comum: o lugar, o nome para o leitor de tela, a tecla Tab e o menu. */
function usarPeca({ pdf, indice, quantos, onde, naVez, pagina, favorito, aoFocar, aoFavoritar, aoPedirMenu, capas }: DaPeca) {
  const capa = usarCapa(capas, pdf);
  const situacao = pagina ? `No texto, p. ${pagina}` : ondeParou(pdf, capa.paginas);
  return {
    capa,
    situacao,
    item: {
      style: { transform: `translate(${onde.x}px, ${onde.y}px)` } as CSSProperties,
      "aria-setsize": quantos,
      "aria-posinset": indice + 1,
      onFocus: () => aoFocar(indice),
      onContextMenu: (e: React.MouseEvent<HTMLElement>) => aoPedirMenu(e, pdf),
    },
    botao: {
      type: "button" as const,
      "data-indice": indice,
      tabIndex: naVez ? 0 : -1,
      // As mesmas palavras que se veem: quem comanda por voz diz o que lê.
      "aria-label": [pdf.nome, situacao].filter(Boolean).join(". "),
      onClick: () => abrir(pdf),
    },
    estrela: { pdf: pdf.nome, cheia: favorito, tabIndex: naVez ? 0 : -1, aoClicar: () => aoFavoritar(pdf), className: css.estrela },
  };
}

const Cartao = memo((props: DaPeca) => {
  const { pdf, pagina } = props;
  const { capa, situacao, item, botao, estrela } = usarPeca(props);
  return (
    <li className={css.item} {...item}>
      <button className={css.cartao} {...botao}>
        <span className={css.prateleira}>
          <Capa capa={capa} nome={pdf.nome} className={css.capa} />
        </span>
        <span className={css.nome}>{pdf.nome}</span>
        {pdf.parada && !pagina && <FioDeMel solto onde={andou(pdf.parada)} />}
        <span className={css.situacao}>{situacao}</span>
      </button>
      {/* A capa mais baixa que as outras (uma página deitada) fica no chão da prateleira, e a estrela desce com ela. */}
      <span className={css.canto} style={{ top: 200 - 150 / (capa.imagem ? Math.max(0.75, capa.proporcao ?? 0.75) : 0.75) }}>
        <Estrela {...estrela} />
      </span>
    </li>
  );
}, igual);

const Linha = memo((props: DaPeca) => {
  const { pdf } = props;
  const { situacao, item, botao, estrela } = usarPeca(props);
  return (
    <li className={`${css.item} ${css.daLista}`} {...item}>
      <button className={css.linha} {...botao} aria-label={[botao["aria-label"], pdf.pasta, emDia(pdf.quando)].filter(Boolean).join(". ")}>
        <strong>{pdf.nome}</strong>
        <span>{situacao}</span>
        <span>{pdf.pasta}</span>
        <span>{emDia(pdf.quando)}</span>
      </button>
      <Estrela {...estrela} />
    </li>
  );
}, igual);
