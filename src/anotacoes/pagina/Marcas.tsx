import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Anotacao, Nota } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { SoLer } from "../../leitura/ao-lado/so-ler.ts";
import { quadroNaTela, tamanhoNaTela, type Caixa } from "../../leitura/medidas.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { Icone } from "../../pecas/icones.tsx";
import { emFrases, emVoz } from "../conversas.ts";
import { focoDe } from "../foco.ts";
import { Resposta } from "../Respostas.tsx";
import { daTecla, ajustarComATecla } from "./ajuste.ts";
import { abrir, comentarioDe, eTextoNosso, seAjusta, trechoDe } from "./gestos.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { marcaDe, NOME_DA_MARCA } from "./marca.ts";
import { lugarDaNota, partesNaTela, quadrosDe, temAlcas, usarAcesas, usarComAlcas, usarDaPagina, usarRespostas } from "./na-pagina.ts";
import { lugarDoBalao, lugarDoPontinho, separar, type Balao } from "./margem.ts";
import { usarTexto } from "./usar-texto.ts";
import css from "./Marcas.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

/** O que se clica nas anotações, os pontinhos e os balões da margem. A tinta é da Pintura. */
export function Marcas(props: Props) {
  const todas = usarDaPagina(props.leitura, props.pagina.numero);
  // O que a pessoa escreveu na página se clica e se arrasta na EscritaNaFolha.
  const anotacoes = useMemo(() => todas.filter((a) => !eTextoNosso(a)), [todas]);
  return anotacoes.length ? <AsMarcas {...props} anotacoes={anotacoes} /> : null;
}

const temComentario = (a: Anotacao) => a.tipo !== "nota" && a.tipo !== "texto" && !!a.comentario.trim();

function AsMarcas({ leitura, pagina, escala, anotacoes }: Props & { anotacoes: readonly Anotacao[] }) {
  const { numero } = pagina;
  const acesas = usarAcesas(leitura, numero);
  const comAlcas = usarComAlcas(leitura);
  const respostas = usarRespostas(leitura, numero);
  // O que alguém respondeu num grifo sem comentário também está escrito em algum lugar: ele se mostra como o comentado.
  const comentadas = anotacoes.filter((a) => temComentario(a) || (a.tipo !== "nota" && a.tipo !== "texto" && respostas.has(a.id)));
  const notas = anotacoes.filter((a) => a.tipo === "nota");
  const texto = usarTexto(leitura, comentadas.length ? numero : null);
  const noArquivo = usarLugares(leitura, notas.length ? numero : null);
  const folha = tamanhoNaTela(pagina, escala);

  const baloes = useMemo(
    () => separar(comentadas.map((a) => lugarDoBalao(a, texto, pagina, escala))),
    // As comentadas vêm das duas listas, que só mudam quando algo nelas muda.
    [anotacoes, respostas, texto, pagina, escala],
  );
  const noParagrafo = useNoParagrafo(baloes);
  const olhar = (id: string | null) => focoDe(leitura).mudar((f) => (f.olhada === id ? f : { ...f, olhada: id }));
  const olhada = (id: string) => ({ onPointerEnter: () => olhar(id), onPointerLeave: () => focoDe(leitura).mudar((f) => (f.olhada === id ? { ...f, olhada: null } : f)) });
  // No lado a lado só se lê: nada abre. Os balões mostram o que está escrito, com o mouse em cima ou com o foco na anotação.
  const soLer = useContext(SoLer);
  const [lida, setLida] = useState<string | null>(null);
  const abre = (id: string) => () => void (soLer || abrir(leitura, id));
  const clicou = (id: string) => () => {
    // Arrastou por cima: é uma seleção, e não um clique.
    if (!selecaoDe(leitura.pdf).atual()) abre(id)();
  };

  // A menor por cima: um grifo dentro de uma área continua ao alcance do mouse.
  const porTamanho = anotacoes.filter((a) => a.tipo !== "nota").sort((a, b) => tamanho(b) - tamanho(a));
  const grande = (folha.largura * folha.altura) / 4;

  return (
    <div className={css.marcas} ref={noParagrafo.ligar} data-so-ler={soLer || undefined}>
      {!soLer && porTamanho.flatMap((a) =>
        quadrosDe(a).flatMap((q, i) => {
          const c = quadroNaTela(pagina, escala, q);
          // Uma área do tamanho da página cobriria tudo o que há nela: só a beirada responde.
          const pedacos = a.tipo === "area" && c.width * c.height > grande ? beiradas(c) : [c];
          return pedacos.map((p, j) => <i key={`${a.id} ${i} ${j}`} className={css.alvo} style={p} {...olhada(a.id)} onClick={clicou(a.id)} />);
        }),
      )}
      {anotacoes.map((a) => {
        const q = quadrosDe(a)[0];
        const comum = { className: css.peloTeclado, style: q && quadroNaTela(pagina, escala, q), "aria-label": nomeDe(a, respostas.get(a.id)) };
        const foco = (tem: boolean) => () => {
          olhar(tem ? a.id : null);
          setLida(tem ? a.id : null);
        };
        return soLer ? (
          <span key={a.id} {...comum} role="note" tabIndex={0} onFocus={foco(true)} onBlur={foco(false)} />
        ) : (
          <button
            key={a.id}
            type="button"
            {...comum}
            data-anotacao={a.id}
            aria-description={seAjusta(a) ? "Shift com as setas muda onde acaba, Ctrl e Shift com as setas muda onde começa." : undefined}
            onFocus={() => olhar(a.id)}
            onBlur={() => olhar(null)}
            onClick={abre(a.id)}
            onKeyDown={(e) => {
              const tecla = seAjusta(a) && daTecla(e);
              if (!tecla) return;
              e.preventDefault();
              e.stopPropagation();
              ajustarComATecla(leitura, a.id, tecla, e.currentTarget.closest<HTMLElement>("[data-foco]")!);
            }}
          />
        );
      })}
      {comentadas.map((a) => {
        // Num trecho que atravessa páginas, o pontinho fica no fim dele.
        if (partesNaTela(leitura, a).at(-1)!.id !== a.id) return null;
        // Com o cartão aberto, a alça do fim fica ali.
        if (temAlcas(leitura, comAlcas, a)) return null;
        return <i key={a.id} className={css.pontinho} style={{ ...lugarDoPontinho(a, pagina, escala), ...tracoDe(a) }} aria-hidden="true" />;
      })}
      {baloes.map((b) => (
        <OBalao key={b.anotacao.id} {...b} respostas={respostas.get(b.anotacao.id)} folha={folha} aparece={noParagrafo.quais.has(b.anotacao.id) || acesas.has(b.anotacao.id)} lido={soLer && lida === b.anotacao.id} {...olhada(b.anotacao.id)} onClick={abre(b.anotacao.id)} />
      ))}
      {separar(
        notas.map((a, i) => {
          const nome = leitura.anotacoes instanceof LojaDaAba ? leitura.anotacoes.noPdfJs(a.id) : undefined;
          const { left, top } = quadroNaTela(pagina, escala, (nome && noArquivo?.get(nome)) || lugarDaNota(pagina, i));
          return { anotacao: a, left, top, zona: { left, top, width: 0, height: 0 } };
        }),
      ).map((b) => (
        <OBalao key={b.anotacao.id} {...b} respostas={respostas.get(b.anotacao.id)} folha={folha} aparece lido={soLer && lida === b.anotacao.id} {...olhada(b.anotacao.id)} onClick={abre(b.anotacao.id)} />
      ))}
    </div>
  );
}

const tamanho = (a: Anotacao) => quadrosDe(a).reduce((s, q: Quadro) => s + (q.x2 - q.x1) * (q.y2 - q.y1), 0);

const BEIRADA = 8;
const beiradas = ({ left, top, width, height }: Caixa): Caixa[] => [
  { left, top, width, height: BEIRADA },
  { left, top: top + height - BEIRADA, width, height: BEIRADA },
  { left, top, width: BEIRADA, height },
  { left: left + width - BEIRADA, top, width: BEIRADA, height },
];

const tracoDe = (a: Anotacao) => {
  const marca = marcaDe(a);
  return { "--traco": marca ? `var(--traco-${marca})` : "var(--pg-texto-2)" } as CSSProperties;
};

/** O que o leitor de tela diz de cada uma: ela e o que responderam. */
function nomeDe(a: Anotacao, respostas: readonly Nota[] = []): string {
  const marca = marcaDe(a);
  const oque =
    a.tipo === "nota" ? "Nota" : a.tipo === "texto" ? "Texto na página" : a.tipo === "area" ? (marca ? `Área em ${NOME_DA_MARCA[marca].toLowerCase()}` : "Área") : marca === "sublinhado" ? NOME_DA_MARCA.sublinhado : marca ? `Grifo ${NOME_DA_MARCA[marca].toLowerCase()}` : "Trecho";
  const trecho = "trecho" in a ? trechoDe([a]) : "";
  const escrito = comentarioDe(a).trim();
  return emFrases([trecho ? `${oque}: ${trecho}` : oque, escrito && (a.tipo === "nota" || a.tipo === "texto" ? escrito : `Comentário: ${escrito}`), ...respostas.map(emVoz)]);
}

/** Que balões aparecem: os dos parágrafos em que o mouse está. Quem ouve é a folha, para nada cobrir o texto e os links. */
function useNoParagrafo(baloes: readonly Balao[]) {
  const [quais, setQuais] = useState<ReadonlySet<string>>(new Set());
  const camada = useRef<HTMLDivElement>(null);
  const agora = useRef(baloes);
  useEffect(() => {
    agora.current = baloes;
  });
  const algum = baloes.length > 0;
  useEffect(() => {
    const folha = camada.current?.closest<HTMLElement>("[data-folha]");
    if (!folha || !algum) return;
    const troca = (ids: string[]) => setQuais((q) => (q.size === ids.length && ids.every((id) => q.has(id)) ? q : new Set(ids)));
    const parar = new AbortController();
    const { signal } = parar;
    folha.addEventListener(
      "pointermove",
      (e) => {
        const r = folha.getBoundingClientRect();
        const [x, y] = [e.clientX - r.left, e.clientY - r.top];
        const dentro = ({ left, top, width, height }: Caixa) => x >= left && x <= left + width && y >= top && y <= top + height;
        troca(agora.current.filter((b) => dentro(b.zona)).map((b) => b.anotacao.id));
      },
      { signal, passive: true },
    );
    folha.addEventListener("pointerleave", () => troca([]), { signal });
    return () => {
      parar.abort();
      troca([]);
    };
  }, [algum]);
  return { quais, ligar: camada };
}

interface DoBalao extends Balao {
  respostas: readonly Nota[] | undefined;
  folha: { largura: number; altura: number };
  aparece: boolean;
  /** No lado a lado: o foco está na anotação dele, e o texto aparece. */
  lido: boolean;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onClick: () => void;
}

/** Parar nele mostra o que está escrito; o clique abre o cartão. O teclado chega à anotação pela peça dela. */
function OBalao({ anotacao, respostas = [], left, top, folha, aparece, lido, ...mouse }: DoBalao) {
  const marca = marcaDe(anotacao);
  const nota = anotacao.tipo === "nota";
  const cor = nota ? "var(--grifo-amarelo)" : marca && marca !== "sublinhado" ? `var(--grifo-${marca})` : "var(--selecao)";
  const escrito = comentarioDe(anotacao);
  const paraDentro = `${left > folha.largura / 2 ? css.paraEsquerda : css.paraDireita} ${top > folha.altura * 0.75 ? css.paraCima : ""}`;
  return (
    <div className={css.balao} data-nota={nota ? anotacao.id : undefined} data-aparece={aparece || lido || undefined} data-lido={lido || undefined} style={{ left, top }} aria-hidden="true" {...mouse}>
      <button type="button" tabIndex={-1} aria-label={nota ? "Ver a nota" : "Ver o comentário"} style={{ background: cor }}>
        <Icone nome="comentario" tamanho={16} />
      </button>
      <span className={`${css.escrito} ${paraDentro}`}>
        {escrito && <span>{escrito}</span>}
        {respostas.map((r) => (
          <span key={r.id} className={css.resposta}>
            <Resposta r={r} />
          </span>
        ))}
      </span>
    </div>
  );
}

/** Onde o arquivo põe cada anotação desta página, pelo nome que o PDF.js dá. */
function usarLugares(leitura: Leitura, numero: number | null): ReadonlyMap<string, Quadro> | null {
  const [lugares, setLugares] = useState<ReadonlyMap<string, Quadro> | null>(null);
  useEffect(() => {
    if (numero === null) return;
    let vale = true;
    leitura.pdf.anotacoesDoArquivo?.(numero).then(
      (lista) => vale && setLugares(new Map(lista.map((a) => [a.nome, a.quadro]))),
      () => {},
    );
    return () => void (vale = false);
  }, [leitura.pdf, numero]);
  return lugares;
}

