import { memo, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { matriz } from "../medidas.ts";
import type { Faixa, TextoDaPagina } from "./linhas.ts";
import { regua } from "./regua.ts";
import { selecaoDe } from "./selecao.ts";
import { usarVersaoDoTexto } from "./usar-versao.ts";
import css from "./CamadaDeTexto.module.css";

const LETRA = 0.9;
const emMatriz = (n: readonly number[]) => `matrix(${n.map((v) => +v.toFixed(5)).join(",")})`;

/**
 * O texto por cima da imagem da página, transparente: é nele que se seleciona, e é ele que o leitor de tela lê.
 * Está escrito nas medidas da página, e uma conta só o põe na tela: o zoom e o giro não mexem em nenhum trecho.
 */
export function CamadaDeTexto({ leitura, pagina, escala }: { leitura: Leitura; pagina: Pagina; escala: number }) {
  const selecao = selecaoDe(leitura.pdf);
  const versao = usarVersaoDoTexto(leitura.pdf, pagina.numero);
  const [texto, setTexto] = useState<TextoDaPagina | null>(null);
  const camada = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let vale = true;
    selecao.texto(pagina.numero).then(
      (t) => vale && setTexto(t),
      () => {}, // Uma página que não abriu não tem texto; quem avisa é a folha.
    );
    return () => void (vale = false);
  }, [selecao, pagina.numero, versao]);

  useLayoutEffect(() => (camada.current && texto ? selecao.registrar(pagina.numero, camada.current) : undefined), [selecao, pagina.numero, texto]);

  if (!texto?.tamanho) return null;
  const naTela = { transform: emMatriz(matriz(pagina, escala)) };
  return (
    <>
      <Selecionado numero={pagina.numero} leitura={leitura} naTela={naTela} />
      <div ref={camada} className={css.texto} style={naTela} data-texto-da-pagina={pagina.numero}>
        <Trechos texto={texto} />
      </div>
    </>
  );
}

const Trechos = memo(function Trechos({ texto }: { texto: TextoDaPagina }) {
  return texto.linhas.map((l) => {
    const altura = l.alto - l.baixo;
    const letra = altura * LETRA;
    const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
    return (
      <div key={l.desvio}>
        {l.partes.map((p) => {
          const largura = (regua(p.texto, p.letra) * letra) / 100;
          const estica = largura ? (p.ate - p.de) / largura : 1;
          const [x, y] = [p.de * cos - l.alto * sen, p.de * sen + l.alto * cos];
          return (
            <span
              key={p.desvio}
              data-desvio={p.desvio}
              style={{ fontFamily: p.letra, fontSize: letra, lineHeight: `${altura}px`, transform: emMatriz([cos * estica, sen * estica, sen, -cos, x, y]) }}
            >
              {p.texto}
            </span>
          );
        })}
      </div>
    );
  });
});

function Selecionado({ leitura, numero, naTela }: { leitura: Leitura; numero: number; naTela: { transform: string } }) {
  const selecao = selecaoDe(leitura.pdf);
  // Só as páginas em que a seleção mudou se redesenham.
  const trecho = useSyncExternalStore(selecao.ouvir, () => selecao.naPagina(numero)?.join() ?? "");
  if (!trecho) return null;
  return (
    <div className={css.faixas} style={naTela} aria-hidden="true">
      {selecao.faixas(numero).map((f, i) => (
        <i key={i} style={estiloDaFaixa(f)} />
      ))}
    </div>
  );
}

/** Um fio a mais na altura, para a tela não deixar um risco claro entre duas linhas. Uma por cima da outra não escurece. */
const FIO = 0.4;

function estiloDaFaixa(f: Faixa) {
  const a = (f.angulo * Math.PI) / 180;
  const [cos, sen] = [Math.cos(a), Math.sin(a)];
  return { width: f.comprimento, height: f.altura + FIO, transform: emMatriz([cos, sen, sen, -cos, f.x - f.altura * sen, f.y + f.altura * cos]) };
}
