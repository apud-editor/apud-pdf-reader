// OS ACHADOS NA FOLHA: cinza, e o atual com contorno. Ficam por baixo do texto, nas medidas da página.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { matriz } from "../medidas.ts";
import { faixas, type Faixa, type TextoDaPagina } from "../texto/linhas.ts";
import { regua } from "../texto/regua.ts";
import { selecaoDe } from "../texto/selecao.ts";
import { usarVersaoDoTexto } from "../texto/usar-versao.ts";
import { buscaDe } from "./busca.ts";
import css from "./Procurar.module.css";

/** A grossura do contorno, em pixels da tela. */
const CONTORNO = 2;
const emMatriz = (n: readonly number[]) => `matrix(${n.map((v) => +v.toFixed(5)).join(",")})`;

export function Achados({ leitura, pagina, escala }: { leitura: Leitura; pagina: Pagina; escala: number }) {
  const busca = buscaDe(leitura.pdf);
  const { numero } = pagina;
  // Só as páginas em que algo mudou se redesenham.
  const chave = useSyncExternalStore(busca.ouvir, () => {
    const { achados, atual } = busca.naPagina(numero);
    return achados.length ? `${atual} ${achados.map((a) => `${a.de}-${a.ate}`).join()}` : "";
  });
  const versao = usarVersaoDoTexto(leitura.pdf, numero);
  const [texto, setTexto] = useState<TextoDaPagina | null>(null);
  const camada = useRef<HTMLDivElement>(null);
  const tem = chave !== "";

  useEffect(() => {
    if (!tem) return;
    let vale = true;
    selecaoDe(leitura.pdf)
      .texto(numero)
      .then(
        (t) => vale && setTexto(t),
        () => {},
      );
    return () => void (vale = false);
  }, [leitura.pdf, numero, tem, versao]);

  // A tela vai até a altura do achado sozinha. Numa folha mais larga que a janela, falta ir para o lado.
  useLayoutEffect(() => {
    const atual = camada.current?.querySelector("[data-atual]");
    const janela = camada.current?.closest<HTMLElement>("[data-foco]");
    if (!atual || !janela || !busca.revelar(numero)) return;
    const [a, j] = [atual.getBoundingClientRect(), janela.getBoundingClientRect()];
    if (a.left < j.left || a.right > j.right) janela.scrollLeft += a.left - j.left - (j.width - a.width) / 2;
  }, [busca, numero, chave, texto]);

  if (!tem || !texto) return null;
  const { achados, atual } = busca.naPagina(numero);
  const fio = { "--fio-do-achado": `${CONTORNO / (escala * (pagina.unidade ?? 1))}px` } as CSSProperties;
  return (
    <div ref={camada} className={css.achados} style={{ transform: emMatriz(matriz(pagina, escala)), ...fio }} aria-hidden="true">
      {achados.flatMap((a, i) =>
        faixas(texto, a.de, a.ate, regua).map((f, k) => <i key={`${a.de}-${k}`} style={estilo(f)} data-atual={i === atual || undefined} />),
      )}
    </div>
  );
}

function estilo(f: Faixa) {
  const a = (f.angulo * Math.PI) / 180;
  const [cos, sen] = [Math.cos(a), Math.sin(a)];
  return { width: f.comprimento, height: f.altura, transform: emMatriz([cos, sen, sen, -cos, f.x - f.altura * sen, f.y + f.altura * cos]) };
}
