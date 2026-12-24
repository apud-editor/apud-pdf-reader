import { memo, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { Pagina } from "../contratos/pdf.ts";
import { encaixesDe, type Leitura } from "../encaixes/index.ts";
import { semPdf } from "../moldura/abas.ts";
import { usarTelaCheia } from "../moldura/tela-cheia.ts";
import { usarAparencia, type CorDaPagina } from "../tema/tema.ts";
import { fotosDe, type Fotos } from "./aparencia/fotos.ts";
import { Pintada } from "./aparencia/Pintada.tsx";
import { contornoSoPeloTab } from "./foco.ts";
import { folhaInteira, type Caixa } from "./medidas.ts";
import { mesaDe, type Mesa } from "./mesa.ts";
import { ligarARoda, usarZoomPeloTeclado } from "./teclas.ts";
import { selecaoDe } from "./texto/selecao.ts";
import { AbrigoDaCamada } from "./AbrigoDaCamada.tsx";
import { CAMADAS_DE_LER, SoLer } from "./ao-lado/so-ler.ts";
import css from "./Folhas.module.css";

/**
 * As páginas do PDF, uma embaixo da outra ou de duas em duas. Ocupa todo o espaço que o pai der.
 * `aoLado`: é um dos lados da comparação. Só se lê, uma folha por linha, e as imagens ficam com metade do limite.
 */
export function Folhas({ leitura, aoLado = false }: { leitura: Leitura; aoLado?: boolean }) {
  const mesa = mesaDe(leitura.pdf);
  const janela = useRef<HTMLDivElement>(null);
  const cena = useSyncExternalStore(mesa.ouvirCena, mesa.cena);
  const { pagina: cor, margens, juntas } = usarAparencia();
  const cheia = usarTelaCheia();

  // Antes de ligar: o PDF já abre do jeito que a pessoa vê os outros.
  useLayoutEffect(() => mesa.arranjar({ margens, juntas: aoLado ? 1 : juntas, cheia }), [mesa, margens, juntas, cheia, aoLado]);
  useLayoutEffect(() => {
    const el = janela.current!;
    mesa.repartir(aoLado ? 2 : 1);
    const desliga = [mesa.ligar(el), ligarARoda(mesa, el), selecaoDe(leitura.pdf).ligar(el), contornoSoPeloTab(el)];
    return () => desliga.forEach((f) => f());
  }, [mesa, leitura.pdf, aoLado]);
  // Antes de a tela aparecer: o tamanho novo e a rolagem nova entram juntos, e nada salta.
  useLayoutEffect(() => mesa.aplicaRolagem(), [mesa, cena]);
  usarZoomPeloTeclado(mesa);
  const ultima = cena.montadas.at(-1);
  // As setas e o espaço rolam as folhas assim que o PDF abre: o foco vem, se não estiver em outra peça.
  useEffect(() => {
    if (document.activeElement?.contains(janela.current)) janela.current!.focus({ preventScroll: true });
  }, [mesa]);

  return (
    <SoLer.Provider value={aoLado}>
      <div ref={janela} className={css.mesa} tabIndex={0} data-foco="" data-cheia={cheia || undefined} role="region" aria-label={`Páginas de ${leitura.nome}`}>
        <div className={css.papel} style={{ width: cena.largura, height: cena.altura }}>
          <PaginaVizinha mesa={mesa} para={(cena.montadas[0]?.pagina.numero ?? 1) - 1} onde={cena.montadas[0]?.caixa.top} />
          {cena.montadas.map(({ pagina, inteira, caixa, presa }) => (
            <Folha key={pagina.numero} mesa={mesa} leitura={leitura} pagina={pagina} inteira={inteira} caixa={caixa} presa={presa} escala={cena.escala} cor={cor} />
          ))}
          <PaginaVizinha mesa={mesa} para={ultima ? ultima.pagina.numero + 1 : 0} onde={ultima && ultima.caixa.top + ultima.caixa.height} />
        </div>
      </div>
    </SoLer.Provider>
  );
}

/**
 * Só as folhas perto da vista existem na tela. Quem lê com as setas do leitor de tela, e não rola, encontra na beirada da
 * última (e da primeira) por onde seguir. Não se vê, e o Tab não para aqui: a página já se vira pela barra.
 */
function PaginaVizinha({ mesa, para, onde = 0 }: { mesa: Mesa; para: number; onde?: number }) {
  const botao = useRef<HTMLButtonElement>(null);
  if (para < 1 || para > mesa.pdf.paginas) return null;
  const ir = async () => {
    const papel = botao.current!.parentElement!;
    mesa.irPara({ pagina: para });
    // A leitura continua no começo da folha nova, assim que ela entra na tela.
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 16));
      const folha = papel.querySelector<HTMLElement>(`[data-folha="${para}"]`);
      if (!folha) continue;
      folha.tabIndex = -1;
      folha.addEventListener("blur", () => folha.removeAttribute("tabindex"), { once: true });
      return folha.focus({ preventScroll: true });
    }
  };
  return (
    <button ref={botao} type="button" tabIndex={-1} className={css.vizinha} style={{ top: onde }} onClick={() => void ir()}>
      Ir para a página {para}
    </button>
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
  const soLer = useContext(SoLer);
  const comCamadas = useRef(false);
  comCamadas.current ||= presa || !!desenho?.inteira;

  const fotos: Fotos = cor === "branca" || !desenho?.inteira ? { tipo: "nenhuma" } : fotosDe(desenho.inteira.tela, folhaInteira(inteira), leitura.pdf.fotos?.(numero) ?? null);
  const naFolha = { pagina, escala, fotos, cor };

  return (
    <section className={css.folha} style={caixa} aria-label={soLer ? `Página ${numero} de ${semPdf(leitura.nome)}` : `Página ${numero}`} data-folha={numero} data-foto={(cor === "escura" && fotos.tipo === "pagina-toda") || undefined}>
      {falhou ? (
        <NaoAbriu />
      ) : (
        <>
          {desenho?.inteira && <Pintada {...naFolha} tela={desenho.inteira.tela} parte={pagina === inteira ? null : folhaInteira(inteira)} />}
          {desenho?.detalhe && <Pintada {...naFolha} tela={desenho.detalhe.tela} parte={desenho.detalhe.parte} />}
          {comCamadas.current &&
            encaixesDe("folha").filter((c) => !soLer || CAMADAS_DE_LER.includes(c.id)).map(({ id, Componente }) => (
              <AbrigoDaCamada key={id} nome={id}>
                <Componente leitura={leitura} pagina={pagina} escala={escala} />
              </AbrigoDaCamada>
            ))}
        </>
      )}
    </section>
  );
});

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
