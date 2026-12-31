// OS ARQUIVOS ESCOLHIDOS, em cima da mesa. Quando a ordem importa, eles têm número e mudam de lugar, com o mouse ou com
// Ctrl e as setas. O arrastar é feito aqui, e não com o do navegador, porque a janela já usa aquele para os arquivos de fora.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { tamanhoDoArquivo } from "../../informacoes/dizer.ts";
import { semFinal } from "../../ponte/salvar.ts";
import { Icone } from "../../pecas/icones.tsx";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { usarSessao } from "./contexto.ts";
import { noCartao } from "./motivos.ts";
import { temVarias, trancado as estaTrancado } from "./sessao.ts";
import { Papel, Pilha } from "./Pagina.tsx";
import { SenhaDoArquivo } from "./SenhaDoArquivo.tsx";
import type { ArquivoDaLista, Problema } from "./tipos.ts";
import type { TipoDeArquivo } from "../../ponte/escolher.ts";
import css from "./Arquivos.module.css";

const LARGURA = 180;

export const quantasPaginas = ({ paginas, escaneado }: Pick<ArquivoDaLista, "paginas" | "escaneado">) =>
  !paginas ? "Não abre" : paginas === 1 ? (escaneado ? "1 página escaneada" : "1 página") : `${paginas} páginas${escaneado ? " escaneadas" : ""}`;

/** O lugar vazio do próximo arquivo. */
export const Adicionar = ({ aoClicar }: { aoClicar: () => void }) => (
  <button type="button" className={css.adicionar} onClick={aoClicar}>
    <Icone nome="adicionar" tamanho={24} />
    Adicionar
  </button>
);

const embaixoDoNome = (a: ArquivoDaLista, tipo: TipoDeArquivo) => {
  if (a.word) return `Word, ${tamanhoDoArquivo(a.word.tamanho)}`;
  return tipo === "pdf" && a.estado === "pronto" ? quantasPaginas(a) : "\u00a0";
};

/** A primeira página do arquivo, na mesa. */
export function CapaDoArquivo({ arquivo: a }: { arquivo: ArquivoDaLista }) {
  const sessao = usarSessao();
  const Folha = a.estado === "pronto" ? sessao.molde.Papel : undefined;
  return <Pilha varias={temVarias(a)}>{Folha ? <Folha arquivo={a} opcoes={sessao.estado.opcoes} capa={sessao.capa(a.id)} largura={LARGURA} /> : <Papel imagem={sessao.capa(a.id)} largura={LARGURA} />}</Pilha>;
}

/** Não serve como está. O que só pede a senha no painel não é um problema do cartão. */
const temProblema = (a: ArquivoDaLista, senhaNoPainel: boolean) => a.estado !== "pronto" && a.estado !== "lendo" && !(estaTrancado(a) && senhaNoPainel);

/** Embaixo da capa: o nome, e quantas páginas tem, o que há de errado ou o campo da senha. */
export function DizeresDoArquivo({ arquivo: a }: { arquivo: ArquivoDaLista }) {
  const sessao = usarSessao();
  const { senhaNoPainel, aceita } = sessao.molde;
  const ruim = temProblema(a, !!senhaNoPainel);
  return (
    <span className={css.dizeres}>
      <strong>{semFinal(a.nome)}</strong>
      {/* Enquanto a senha é conferida, o campo continua ali, com o que a pessoa escreveu. */}
      {estaTrancado(a) && !senhaNoPainel ? (
        <SenhaDoArquivo arquivo={a} aoDar={(senha) => sessao.darSenha(a.id, senha)} />
      ) : (
        <span className={ruim ? css.problema : css.paginas}>{ruim ? noCartao(a.estado as Problema, aceita.tipo) : embaixoDoNome(a, aceita.tipo)}</span>
      )}
    </span>
  );
}

export const Cadeado = () => (
  <span className={css.cadeado} aria-hidden="true">
    <Icone nome="senha" tamanho={22} />
  </span>
);

export const BotaoDeTirar = ({ arquivo, aoTirar }: { arquivo: ArquivoDaLista; aoTirar: () => void }) => (
  <button type="button" data-tirar="" className={css.tirar} aria-label={`Tirar ${semFinal(arquivo.nome)} da lista`} onClick={aoTirar}>
    <Icone nome="fechar" tamanho={16} />
  </button>
);

export const classesDoCartao = (a: ArquivoDaLista, senhaNoPainel: boolean) => [css.cartao, temProblema(a, senhaNoPainel) && css.ruim, estaTrancado(a) && css.trancado].filter(Boolean).join(" ");

interface Arrasto {
  id: string;
  x: number;
  y: number;
  de: number;
  para: number;
}
interface Pegou {
  id: string;
  de: number;
  x: number;
  y: number;
  rolagem: number;
  /** Onde cada um estava quando se pegou, a partir do alto da lista. */
  lugares: { x: number; y: number }[];
}

/** A distância da beirada em que a lista começa a rolar, e quanto rola de cada vez. */
const BEIRADA = 48;
const PASSO = 14;

interface Props {
  arquivos: readonly ArquivoDaLista[];
  aoAdicionar: (() => void) | null;
  /** Para o leitor de tela. */
  aoDizer: (texto: string) => void;
}

export function Arquivos({ arquivos, aoAdicionar, aoDizer }: Props) {
  const sessao = usarSessao();
  const { ordem } = sessao.molde.aceita;
  const lista = useRef<HTMLUListElement>(null);
  const pegou = useRef<Pegou | null>(null);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [focar, setFocar] = useState<number | null>(null);
  const ajuda = useId();
  usarAtalhos({ Esc: () => solta(false) }, !!arrasto);

  // Quem tirou ou moveu pelo teclado continua onde estava.
  useLayoutEffect(() => {
    if (focar === null) return;
    const alvos = lista.current!.querySelectorAll<HTMLElement>(ordem ? "[data-mover]" : "[data-tirar]");
    (alvos[Math.min(focar, alvos.length - 1)] ?? null)?.focus();
    setFocar(null);
  }, [focar, ordem]);

  const rolo = () => lista.current!.closest<HTMLElement>("[data-rola]");

  const pega = (e: PointerEvent, id: string, de: number) => {
    if (!ordem || e.button !== 0 || arquivos.length < 2) return;
    const { left, top } = lista.current!.getBoundingClientRect();
    const lugares = [...lista.current!.querySelectorAll("[data-cartao]")].map((x) => {
      const q = x.getBoundingClientRect();
      return { x: q.left - left, y: q.top - top };
    });
    pegou.current = { id, de, x: e.clientX, y: e.clientY, rolagem: rolo()?.scrollTop ?? 0, lugares };
  };

  const arrasta = (e: PointerEvent) => {
    const p = pegou.current;
    if (!p) return;
    const r = rolo();
    if (!arrasto) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (r) {
      const { top, bottom } = r.getBoundingClientRect();
      if (e.clientY < top + BEIRADA) r.scrollTop -= PASSO;
      else if (e.clientY > bottom - BEIRADA) r.scrollTop += PASSO;
    }
    const x = e.clientX - p.x;
    const y = e.clientY - p.y + (r?.scrollTop ?? 0) - p.rolagem;
    const daqui = p.lugares[p.de]!;
    const longe = (l: { x: number; y: number }) => Math.hypot(l.x - daqui.x - x, l.y - daqui.y - y);
    const para = p.lugares.reduce((melhor, l, i) => (longe(l) < longe(p.lugares[melhor]!) ? i : melhor), p.de);
    setArrasto({ id: p.id, x, y, de: p.de, para });
  };

  function solta(vale: boolean) {
    pegou.current = null;
    if (arrasto && vale) sessao.mover(arrasto.id, arrasto.para);
    setArrasto(null);
  }

  /** O lugar de cada um enquanto um deles está na mão. */
  const lugarDe = (i: number) => {
    if (!arrasto) return i;
    if (i === arrasto.de) return arrasto.para;
    if (i > arrasto.de && i <= arrasto.para) return i - 1;
    if (i < arrasto.de && i >= arrasto.para) return i + 1;
    return i;
  };
  const desvio = (i: number) => {
    if (!arrasto) return undefined;
    if (i === arrasto.de) return `translate(${arrasto.x}px, ${arrasto.y}px)`;
    const { lugares } = pegou.current!;
    const [de, para] = [lugares[i]!, lugares[lugarDe(i)]!];
    return `translate(${para.x - de.x}px, ${para.y - de.y}px)`;
  };

  const tirar = (a: ArquivoDaLista, i: number) => {
    sessao.tirar(a.id);
    setFocar(i);
    aoDizer(`${semFinal(a.nome)} saiu da lista`);
  };

  const tecla = (e: KeyboardEvent, a: ArquivoDaLista, i: number) => {
    const passo = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (e.key === "Delete") tirar(a, i);
    else if (passo && e.ctrlKey) {
      const para = i + passo;
      if (para >= 0 && para < arquivos.length) {
        sessao.mover(a.id, para);
        setFocar(para);
        aoDizer(`${semFinal(a.nome)}: ${para + 1} de ${arquivos.length}`);
      }
    } else if (passo) lista.current!.querySelectorAll<HTMLElement>("[data-mover]")[i + passo]?.focus();
    else return;
    e.preventDefault();
  };

  /** O número é o lugar no arquivo novo: quem tem problema não conta. */
  const numeroDe = (i: number) => {
    const antes = arquivos.filter((a, j) => (a.estado === "pronto" || a.estado === "lendo") && lugarDe(j) < lugarDe(i));
    return antes.length + 1;
  };

  const cartao = (a: ArquivoDaLista, i: number) => {
    const nome = semFinal(a.nome);
    const senhaNoPainel = !!sessao.molde.senhaNoPainel;
    const pilha = <CapaDoArquivo arquivo={a} />;
    return (
      <li
        key={a.id}
        data-cartao=""
        className={`${classesDoCartao(a, senhaNoPainel)} ${arrasto?.id === a.id ? css.naMao : ""}`}
        style={{ transform: desvio(i) }}
        aria-busy={a.estado === "lendo"}
      >
        <span className={css.alto}>
          {ordem ? (
            <button
              type="button"
              data-mover=""
              className={css.pegador}
              aria-label={`${nome}, ${i + 1} de ${arquivos.length}`}
              aria-describedby={ajuda}
              aria-keyshortcuts="Control+ArrowLeft Control+ArrowRight Delete"
              onKeyDown={(e) => tecla(e, a, i)}
              onPointerDown={(e) => pega(e, a.id, i)}
              onPointerMove={arrasta}
              onPointerUp={() => solta(true)}
              onPointerCancel={() => solta(false)}
            >
              {pilha}
            </button>
          ) : (
            pilha
          )}
          {(estaTrancado(a) || (senhaNoPainel && a.temSenha)) && <Cadeado />}
          {ordem && !temProblema(a, senhaNoPainel) && (
            <span className={css.numero} aria-hidden="true">
              {numeroDe(i)}
            </span>
          )}
          <BotaoDeTirar arquivo={a} aoTirar={() => tirar(a, i)} />
        </span>
        <DizeresDoArquivo arquivo={a} />
      </li>
    );
  };

  return (
    <>
      {ordem && (
        <span id={ajuda} hidden>
          Ctrl e as setas mudam de lugar. Delete tira da lista.
        </span>
      )}
      <ul ref={lista} aria-label="Arquivos" className={`${css.lista} ${arrasto ? css.arrastando : ""}`}>
        {arquivos.map(cartao)}
        {aoAdicionar && (
          <li>
            <Adicionar aoClicar={aoAdicionar} />
          </li>
        )}
      </ul>
    </>
  );
}
