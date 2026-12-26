import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { conversasDe } from "../../anotacoes/conversas.ts";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Estrutura, Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { matriz } from "../medidas.ts";
import { usarIdioma } from "./idioma.ts";
import { partir, type Faixa, type Parte, type TextoDaPagina } from "./linhas.ts";
import { marcados } from "./marcados.ts";
import { ordemDeLeitura } from "./ordem.ts";
import { ParaOuvir } from "./ParaOuvir.tsx";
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

  const idioma = usarIdioma(leitura.pdf, !!texto?.tamanho);
  const { grifados, corta } = usarMarcados(leitura, pagina.numero, texto);
  const prefixo = useId();
  const id = useCallback((desvio: number) => `${prefixo}${desvio}`, [prefixo]);

  if (!texto?.tamanho) return null;
  const naTela = { transform: emMatriz(matriz(pagina, escala)) };
  return (
    <>
      <Selecionado numero={pagina.numero} leitura={leitura} naTela={naTela} />
      <div lang={idioma}>
        <NaOrdem leitura={leitura} pagina={pagina} texto={texto} grifados={grifados} corta={corta} id={id} />
        <div ref={camada} className={css.texto} style={naTela} data-texto-da-pagina={pagina.numero}>
          <Trechos texto={texto} corta={corta} id={id} />
        </div>
      </div>
    </>
  );
}

const SEM_ANOTACOES: readonly Anotacao[] = [];

/** Onde os grifos e os comentários começam e acabam. Um trecho em que algum começa no meio se parte ali. */
function usarMarcados({ anotacoes }: Leitura, numero: number, texto: TextoDaPagina | null) {
  const guardada = useRef(SEM_ANOTACOES);
  const daPagina = useSyncExternalStore(anotacoes.ouvir, () => {
    const agora = anotacoes.lista().filter((a) => a.pagina === numero);
    // A mesma lista enquanto nada nela muda: escrever um comentário noutra página não refaz esta.
    if (agora.length !== guardada.current.length || agora.some((a, i) => a !== guardada.current[i])) guardada.current = agora;
    return guardada.current;
  });
  const respondidas = useSyncExternalStore(anotacoes.ouvir, () => {
    const { doTrecho } = conversasDe(anotacoes.lista());
    return daPagina.filter((a) => doTrecho(a).length).map((a) => a.id).join("\n");
  });
  return useMemo(() => {
    const grifados = texto ? marcados(texto, daPagina, regua, new Set(respondidas.split("\n"))) : [];
    const cortes = grifados.flatMap((g) => [g.de, g.ate]);
    return { grifados, corta: (p: Parte) => partir(p, cortes, regua) };
  }, [texto, daPagina, respondidas]);
}

interface DaOrdem {
  leitura: Leitura;
  pagina: Pagina;
  texto: TextoDaPagina;
  grifados: ReturnType<typeof marcados>;
  corta: (p: Parte) => readonly Parte[];
  id: (desvio: number) => string;
}

/** A estrutura do PDF demora mais que o texto, e quem lê com os olhos não espera por ela: ela entra depois. */
function NaOrdem({ leitura: { pdf }, pagina, texto, grifados, corta, id }: DaOrdem) {
  const [estrutura, setEstrutura] = useState<Estrutura | null | undefined>(undefined);
  useEffect(() => {
    let vale = true;
    Promise.resolve(pdf.estrutura?.(pagina.numero) ?? null).then(
      (e) => vale && setEstrutura(e),
      () => vale && setEstrutura(null),
    );
    return () => void (vale = false);
  }, [pdf, pagina.numero]);
  const deitado = Math.abs(Math.sin(texto.linhas[0]!.angulo)) > 0.7;
  const largura = deitado ? pagina.altura : pagina.largura;
  const grupos = useMemo(() => (estrutura === undefined ? null : ordemDeLeitura(texto, estrutura, largura)), [texto, estrutura, largura]);
  return grupos && <ParaOuvir grupos={grupos} marcados={grifados} partir={corta} id={id} />;
}

const Trechos = memo(function Trechos({ texto, corta, id }: { texto: TextoDaPagina; corta: DaOrdem["corta"]; id: DaOrdem["id"] }) {
  return texto.linhas.map((l) => {
    const altura = l.alto - l.baixo;
    const letra = altura * LETRA;
    const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
    return (
      <div key={l.desvio}>
        {l.partes.flatMap(corta).map((p) => {
          const largura = (regua(p.texto, p.letra) * letra) / 100;
          const estica = largura ? (p.ate - p.de) / largura : 1;
          const [x, y] = [p.de * cos - l.alto * sen, p.de * sen + l.alto * cos];
          return (
            <span
              key={p.desvio}
              id={id(p.desvio)}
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
