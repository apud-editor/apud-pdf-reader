import { memo, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import type { Pagina, Quadro } from "../contratos/pdf.ts";
import { encaixesDe, type Leitura } from "../encaixes/index.ts";
import { usarTelaCheia } from "../moldura/tela-cheia.ts";
import { usarAparencia, type CorDaPagina } from "../tema/tema.ts";
import { fotosDe, type Fotos } from "./aparencia/fotos.ts";
import { contornoSoPeloTab } from "./foco.ts";
import { folhaInteira, quadroNaTela, tamanhoNaTela, type Caixa } from "./medidas.ts";
import { mesaDe, type Mesa } from "./mesa.ts";
import { ligarARoda, usarZoomPeloTeclado } from "./teclas.ts";
import { selecaoDe } from "./texto/selecao.ts";
import { AbrigoDaCamada } from "./AbrigoDaCamada.tsx";
import type { Imagem } from "./desenhista.ts";
import css from "./Folhas.module.css";

/** As páginas do PDF, uma embaixo da outra ou de duas em duas. Ocupa todo o espaço que o pai der. */
export function Folhas({ leitura }: { leitura: Leitura }) {
  const mesa = mesaDe(leitura.pdf);
  const janela = useRef<HTMLDivElement>(null);
  const cena = useSyncExternalStore(mesa.ouvirCena, mesa.cena);
  const { pagina: cor, margens, juntas } = usarAparencia();
  const cheia = usarTelaCheia();

  // Antes de ligar: o PDF já abre do jeito que a pessoa vê os outros.
  useLayoutEffect(() => mesa.arranjar({ margens, juntas, cheia }), [mesa, margens, juntas, cheia]);
  useLayoutEffect(() => {
    const el = janela.current!;
    const desliga = [mesa.ligar(el), ligarARoda(mesa, el), selecaoDe(leitura.pdf).ligar(el), contornoSoPeloTab(el)];
    return () => desliga.forEach((f) => f());
  }, [mesa, leitura.pdf]);
  // Antes de a tela aparecer: o tamanho novo e a rolagem nova entram juntos, e nada salta.
  useLayoutEffect(() => mesa.aplicaRolagem(), [mesa, cena]);
  usarZoomPeloTeclado(mesa);
  // As setas e o espaço rolam as folhas assim que o PDF abre: o foco vem, se não estiver em outra peça.
  useEffect(() => {
    if (document.activeElement?.contains(janela.current)) janela.current!.focus({ preventScroll: true });
  }, [mesa]);

  return (
    <div ref={janela} className={css.mesa} tabIndex={0} data-foco="" data-cheia={cheia || undefined} role="region" aria-label={`Páginas de ${leitura.nome}`}>
      <div className={css.papel} style={{ width: cena.largura, height: cena.altura }}>
        {cena.montadas.map(({ pagina, inteira, caixa, presa }) => (
          <Folha key={pagina.numero} mesa={mesa} leitura={leitura} pagina={pagina} inteira={inteira} caixa={caixa} presa={presa} escala={cena.escala} cor={cor} />
        ))}
      </div>
    </div>
  );
}

interface PropsDaFolha {
  mesa: Mesa;
  leitura: Leitura;
  /** Como se vê: sem as margens, se a pessoa as cortou. */
  pagina: Pagina;
  inteira: Pagina;
  caixa: Caixa;
  presa: boolean;
  escala: number;
  cor: CorDaPagina;
}

const Folha = memo(function Folha({ mesa, leitura, pagina, inteira, caixa, presa, escala, cor }: PropsDaFolha) {
  const { numero } = pagina;
  const desenho = useSyncExternalStore(
    (aviso) => mesa.ouvirFolha(numero, aviso),
    () => mesa.folha(numero),
  );
  const falhou = useSyncExternalStore(mesa.ouvir, () => mesa.vista().falhas.includes(numero));
  // O texto e as outras camadas esperam a imagem: rolando depressa, só o desenho disputa o computador. A folha presa
  // longe da vista não tem imagem, e é do texto dela que a seleção precisa.
  const comCamadas = useRef(false);
  comCamadas.current ||= presa || !!desenho?.inteira;

  const fotos: Fotos = cor === "branca" || !desenho?.inteira ? { tipo: "nenhuma" } : fotosDe(desenho.inteira.tela, folhaInteira(inteira), leitura.pdf.fotos?.(numero) ?? null);
  const naFolha = { pagina, escala, fotos, cor };

  return (
    <section className={css.folha} style={caixa} aria-label={`Página ${numero}`} data-folha={numero} data-foto={(cor === "escura" && fotos.tipo === "pagina-toda") || undefined}>
      {falhou ? (
        <NaoAbriu />
      ) : (
        <>
          {desenho?.inteira && <Tela {...naFolha} imagem={desenho.inteira} parte={pagina === inteira ? null : folhaInteira(inteira)} />}
          {desenho?.detalhe && <Tela {...naFolha} imagem={desenho.detalhe} parte={desenho.detalhe.parte} />}
          {comCamadas.current &&
            encaixesDe("folha").map(({ id, Componente }) => (
              <AbrigoDaCamada key={id} nome={id}>
                <Componente leitura={leitura} pagina={pagina} escala={escala} />
              </AbrigoDaCamada>
            ))}
        </>
      )}
    </section>
  );
});

interface PropsDaTela {
  imagem: Imagem;
  /** O pedaço do papel que ela mostra. Nulo: exatamente a folha. */
  parte: Quadro | null;
  pagina: Pagina;
  escala: number;
  fotos: Fotos;
  cor: CorDaPagina;
}

/** Põe na folha a imagem já pronta. Trocar uma pela outra não deixa a folha vazia nem por um instante. */
function Tela({ imagem, parte, pagina, escala, fotos, cor }: PropsDaTela) {
  const lugar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => lugar.current!.replaceChildren(imagem.tela), [imagem]);
  const onde = parte && emPontosDeLuz(quadroNaTela(pagina, escala, parte));
  const style: CSSProperties & { "--acerto"?: string } = onde ?? { inset: 0 };
  if (fotos.tipo === "escaneada") style["--acerto"] = `brightness(${fotos.luz}) contrast(${fotos.contraste})`;
  return (
    <div className={css.imagem} style={style} data-fotos={fotos.tipo} aria-hidden="true">
      <div ref={lugar} className={css.tinta} />
      {cor === "escura" && fotos.tipo === "no-meio" && <ComoSao imagem={imagem} parte={parte ?? folhaInteira(pagina)} pagina={pagina} quadros={fotos.quadros} />}
    </div>
  );
}

/** Quantos pontos em volta da foto podem ter um resto dela, conforme a imagem se arredonda. */
const BEIRADA = 4;

/** Na página escura, as fotos por cima dela, com as cores que têm. */
function ComoSao({ imagem, parte, pagina, quadros }: { imagem: Imagem; parte: Quadro; pagina: Pagina; quadros: readonly Quadro[] }) {
  const tela = useRef<HTMLCanvasElement>(null);
  // O retângulo em volta de todas, em pixels da imagem. É dele o tamanho da tela de cima, e não da página.
  const lugar = useMemo(() => {
    const [largura, altura] = [imagem.tela.width, imagem.tela.height];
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
  }, [imagem, parte, pagina, quadros]);

  useLayoutEffect(() => {
    const t = tela.current;
    if (!t || !lugar) return;
    t.width = lugar.l;
    t.height = lugar.a;
    const c = t.getContext("2d")!;
    c.translate(-lugar.x, -lugar.y);
    for (const { dentro: d, ...f } of lugar.caixas) {
      const [l, a] = [d.x2 - d.x1, d.y2 - d.y1];
      const pedaco = (x: number, y: number, l: number, a: number, px: number, py: number, pl: number, pa: number) => pl && pa && c.drawImage(imagem.tela, x, y, l, a, px, py, pl, pa);
      pedaco(d.x1, d.y1, l, 1, f.x1, f.y1, f.x2 - f.x1, d.y1 - f.y1);
      pedaco(d.x1, d.y2 - 1, l, 1, f.x1, d.y2, f.x2 - f.x1, f.y2 - d.y2);
      pedaco(d.x1, d.y1, 1, a, f.x1, d.y1, d.x1 - f.x1, a);
      pedaco(d.x2 - 1, d.y1, 1, a, d.x2, d.y1, f.x2 - d.x2, a);
      pedaco(d.x1, d.y1, l, a, d.x1, d.y1, l, a);
    }
    // Devolve a memória na hora, sem esperar a faxina do navegador.
    return () => void (t.width = t.height = 0);
  }, [imagem, lugar]);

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

function NaoAbriu() {
  return (
    <div className={css.naoAbriu}>
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 7V13M12 17.01L12.01 16.99M12 22a10 10 0 1 0 0-20a10 10 0 1 0 0 20" />
      </svg>
      <strong>Esta página não abriu</strong>
      <span>O arquivo está estragado neste ponto</span>
    </div>
  );
}
