import { memo, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { Pagina } from "../contratos/pdf.ts";
import { encaixesDe, type Leitura } from "../encaixes/index.ts";
import { contornoSoPeloTab } from "./foco.ts";
import { quadroNaTela, type Caixa } from "./medidas.ts";
import { mesaDe, type Mesa } from "./mesa.ts";
import { ligarARoda, usarZoomPeloTeclado } from "./teclas.ts";
import { selecaoDe } from "./texto/selecao.ts";
import { AbrigoDaCamada } from "./AbrigoDaCamada.tsx";
import type { Imagem } from "./desenhista.ts";
import css from "./Folhas.module.css";

/** As páginas do PDF, uma embaixo da outra. Ocupa todo o espaço que o pai der. */
export function Folhas({ leitura }: { leitura: Leitura }) {
  const mesa = mesaDe(leitura.pdf);
  const janela = useRef<HTMLDivElement>(null);
  const cena = useSyncExternalStore(mesa.ouvirCena, mesa.cena);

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
    <div ref={janela} className={css.mesa} tabIndex={0} data-foco="" role="region" aria-label={`Páginas de ${leitura.nome}`}>
      <div className={css.papel} style={{ width: cena.largura, height: cena.altura }}>
        {cena.montadas.map(({ pagina, caixa, presa }) => (
          <Folha key={pagina.numero} mesa={mesa} leitura={leitura} pagina={pagina} caixa={caixa} presa={presa} escala={cena.escala} />
        ))}
      </div>
    </div>
  );
}

interface PropsDaFolha {
  mesa: Mesa;
  leitura: Leitura;
  pagina: Pagina;
  caixa: Caixa;
  presa: boolean;
  escala: number;
}

const Folha = memo(function Folha({ mesa, leitura, pagina, caixa, presa, escala }: PropsDaFolha) {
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

  return (
    <section className={css.folha} style={caixa} aria-label={`Página ${numero}`} data-folha={numero}>
      {falhou ? (
        <NaoAbriu />
      ) : (
        <>
          {desenho?.inteira && <Tela imagem={desenho.inteira} style={{ left: 0, top: 0, width: caixa.width, height: caixa.height }} />}
          {desenho?.detalhe && <Tela imagem={desenho.detalhe} style={quadroNaTela(pagina, escala, desenho.detalhe.parte!)} />}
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

/** Põe na folha a imagem já pronta. Trocar uma pela outra não deixa a folha vazia nem por um instante. */
function Tela({ imagem, style }: { imagem: Imagem; style: Caixa }) {
  const lugar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => lugar.current!.replaceChildren(imagem.tela), [imagem]);
  return <div ref={lugar} className={css.imagem} style={style} aria-hidden="true" />;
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
