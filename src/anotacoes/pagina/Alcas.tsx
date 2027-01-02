import { useContext, useSyncExternalStore, type PointerEvent } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { SoLer } from "../../leitura/ao-lado/so-ler.ts";
import { pontoNaTela } from "../../leitura/medidas.ts";
import { faixas, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { regua } from "../../leitura/texto/regua.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { arrastar } from "../area/arrastar.ts";
import { focoDe } from "../foco.ts";
import { ondeAponta, puxar, type Ponta } from "./ajuste.ts";
import { partesDe, seAjusta } from "./gestos.ts";
import { usarPuxada } from "./na-pagina.ts";
import { letrasDoTrecho, type ParteDoTrecho } from "./trecho.ts";
import { usarTexto } from "./usar-texto.ts";
import css from "./Alcas.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

/** Com o cartão de um trecho aberto, as duas pontas dele se puxam. Sem o mouse, quem muda é o Shift com as setas (Marcas). */
export function Alcas(props: Props) {
  const foco = focoDe(props.leitura);
  const id = useSyncExternalStore(foco.ouvir, () => {
    const { escrevendo } = foco.ler();
    return escrevendo?.onde === "pagina" ? escrevendo.id : null;
  });
  const soLer = useContext(SoLer);
  return id === null || soLer ? null : <AsAlcas {...props} id={id} />;
}

function AsAlcas({ leitura, pagina, escala, id }: Props & { id: string }) {
  useSyncExternalStore(leitura.anotacoes.ouvir, leitura.anotacoes.lista);
  const puxada = usarPuxada(leitura);
  const partes = (puxada?.partes ?? partesDe(leitura, id)).filter(seAjusta);
  const [comeco, fim] = [partes[0], partes.at(-1)].map((a) => (a?.pagina === pagina.numero ? a : undefined));
  const texto = usarTexto(leitura, comeco || fim ? pagina.numero : null);
  if (!texto) return null;
  return (
    <>
      {comeco && <Alca ponta="comeco" parte={comeco} leitura={leitura} pagina={pagina} escala={escala} texto={texto} id={id} />}
      {fim && <Alca ponta="fim" parte={fim} leitura={leitura} pagina={pagina} escala={escala} texto={texto} id={id} />}
    </>
  );
}

interface DaAlca extends Props {
  ponta: Ponta;
  parte: Pick<ParteDoTrecho, "quadros">;
  texto: TextoDaPagina;
  id: string;
}

function Alca({ leitura, pagina, escala, ponta, parte, texto, id }: DaAlca) {
  const letras = letrasDoTrecho(texto, parte.quadros);
  const faixa = letras && faixas(texto, ...letras, regua).at(ponta === "fim" ? -1 : 0);
  if (!faixa) return null;

  // A beirada da primeira letra, ou da última: do alto ao pé dela na tela, com a página girada e o texto deitado ou torto.
  const [cos, sen] = [Math.cos((faixa.angulo * Math.PI) / 180), Math.sin((faixa.angulo * Math.PI) / 180)];
  const longe = ponta === "fim" ? faixa.comprimento : 0;
  const naTela = (acima: number) => pontoNaTela(pagina, escala, { x: faixa.x + longe * cos - acima * sen, y: faixa.y + longe * sen + acima * cos });
  const [alto, pe] = [naTela(faixa.altura), naTela(0)];
  const giro = Math.atan2(alto.x - pe.x, pe.y - alto.y);

  const altura = Math.hypot(alto.x - pe.x, alto.y - pe.y);

  const puxa = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // O comentário não perde o foco, e nenhuma seleção começa.
    e.preventDefault();
    e.stopPropagation();
    // Assim o que está no caminho não acende.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const folha = e.currentTarget.closest("[data-folha]")!.getBoundingClientRect();
    const pegou = { x: e.clientX, y: e.clientY };
    const meio = { x: folha.left + (alto.x + pe.x) / 2, y: folha.top + (alto.y + pe.y) / 2 };
    const mao = puxar(leitura, id, ponta);
    arrastar(e.nativeEvent, e.currentTarget, {
      entreFolhas: true,
      move: (_, m) => {
        const { x, y } = ondeAponta(meio, pegou, { x: m.clientX, y: m.clientY }, giro, altura);
        mao.leva(selecaoDe(leitura.pdf).posicaoEm({ clientX: x, clientY: y }));
      },
      fim: (desistiu) => void mao.solta(desistiu),
    });
  };

  return (
    <div className={css.lugar} style={{ left: alto.x, top: alto.y, height: altura, transform: `rotate(${giro}rad)` }} aria-hidden="true">
      <i className={css.alca} data-alca-do-trecho={ponta} data-deitada={Math.abs(Math.sin(giro)) > 0.7 || undefined} onPointerDown={puxa} />
    </div>
  );
}
