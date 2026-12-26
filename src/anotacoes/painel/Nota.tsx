import { memo, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { Anotacao, Nota as Resposta } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { Icone } from "../../pecas/icones.tsx";
import type { Loja } from "../../pecas/loja.ts";
import { emVoz } from "../conversas.ts";
import { focoDe, type Foco } from "../foco.ts";
import { Resposta as Dita } from "../Respostas.tsx";
import { comEscrito, escreverEm, escritoEm, mudar, podeMudar } from "./acoes.ts";
import { Escrever } from "./Escrever.tsx";
import { NOME_DO_FILTRO } from "./filtro.ts";
import { Miniatura } from "./Miniatura.tsx";
import type { DaPagina } from "./ordem.ts";
import { trechoDe } from "./paginas.ts";
import css from "./Painel.module.css";

export type MenuAberto = { id: string; trecho: string; ancora: HTMLElement } | null;

/** O que as notas pedem à lista. É sempre o mesmo objeto: mudar uma anotação não redesenha as outras. */
export interface DaListaParaANota {
  ir(a: Anotacao): void;
  menu: Loja<MenuAberto>;
  /** A dica dos três pontos, uma só para a lista inteira. */
  dica: object;
}

interface Props {
  leitura: Leitura;
  a: Anotacao;
  /** Vêm embaixo dela. A mesma lista enquanto nada muda nelas. */
  respostas: readonly Resposta[];
  da: DaPagina | null;
  lista: DaListaParaANota;
}

/** Só redesenha quando a resposta muda. */
function usarFoco(leitura: Leitura, qual: (f: Foco) => boolean) {
  const loja = focoDe(leitura);
  return useSyncExternalStore(loja.ouvir, () => qual(loja.ler()));
}

const tracoDe = (a: Anotacao) =>
  a.tipo === "sublinhado" ? "var(--traco-sublinhado)" : "cor" in a && a.cor ? `var(--traco-${a.cor})` : "var(--linha-forte)";

/** A cor não pode ser dita só pela cor. */
function nomeDoTraco(a: Anotacao): string {
  if (a.tipo === "sublinhado") return "Sublinhado";
  const cor = "cor" in a && a.cor ? ` ${NOME_DO_FILTRO[a.cor].toLowerCase()}` : "";
  return a.tipo === "area" ? `Área marcada${cor && ` em${cor}`}` : cor ? `Grifo${cor}` : "Trecho comentado";
}

export const Nota = memo(function Nota({ leitura, a, respostas, da, lista }: Props) {
  const escolhida = usarFoco(leitura, (f) => f.escolhida === a.id);
  const escrevendo = usarFoco(leitura, (f) => f.escrevendo?.id === a.id && f.escrevendo.onde === "painel") && podeMudar(a);
  const peca = useRef<HTMLLIElement>(null);
  const voltar = useRef(false);

  const comMenu = usarMenu(lista, a.id);

  // Terminou de escrever pelo teclado: o foco fica no que se escreveu, ou no trecho, se o comentário ficou vazio.
  useEffect(() => {
    if (escrevendo || !voltar.current) return;
    voltar.current = false;
    (peca.current?.querySelector<HTMLElement>("[data-escrito]") ?? peca.current?.querySelector<HTMLElement>("[data-principal]"))?.focus({ preventScroll: true });
  }, [escrevendo]);

  const foco = focoDe(leitura);
  const escrito = escritoEm(a);
  const solta = a.tipo === "nota" || a.tipo === "texto";
  const trecho = trechoDe(a, da);
  const editar = () => escreverEm(leitura, a.id);
  const ir = () => lista.ir(a);

  const caixa = (nome: string, convite: string | undefined, className: string) => (
    <Escrever
      nome={nome}
      convite={convite}
      valor={escrito}
      className={className}
      aoGuardar={(texto) => mudar(leitura, a.id, (x) => comEscrito(x, texto))}
      aoSair={(teclado) => {
        voltar.current = teclado;
        foco.mudar((f) => (f.escrevendo?.id === a.id ? { ...f, escrevendo: null, escolhida: teclado ? null : f.escolhida } : f));
      }}
    />
  );

  let principal: ReactNode;
  if (solta) {
    const icone = <Icone nome={a.tipo === "nota" ? "anotacoes" : "escrever"} tamanho={18} />;
    const muda = a.tipo === "nota" && podeMudar(a);
    principal = escrevendo ? (
      caixa("Anotação", undefined, css.caixa)
    ) : (
      <button type="button" data-principal="" className={css.solta} data-escreve={muda || undefined} aria-current={escolhida || undefined} aria-label={`${a.tipo === "nota" ? "Anotação" : "Texto na página"}: ${escrito}`} onClick={muda ? editar : ir}>
        {icone}
        <span>{escrito}</span>
      </button>
    );
  } else {
    principal = (
      <button type="button" data-principal="" className={css.trecho} style={{ borderLeftColor: tracoDe(a) }} aria-current={escolhida || undefined} aria-label={trecho ? `${nomeDoTraco(a)}: ${trecho}` : nomeDoTraco(a)} onClick={ir}>
        {a.tipo === "area" ? <Miniatura pdf={leitura.pdf} area={a} da={da} /> : <span className={a.tipo === "sublinhado" ? `${css.texto} ${css.sublinhado}` : css.texto}>{trecho || "Trecho da página"}</span>}
      </button>
    );
  }

  let comentario: ReactNode = null;
  if (!solta) {
    const dentro = (texto: string) => (
      <>
        <Icone nome="comentario" tamanho={18} />
        <span>{texto}</span>
      </>
    );
    if (escrevendo) comentario = caixa("Comentário", "Escreva um comentário", `${css.caixa} ${css.recuada}`);
    else if (escrito.trim())
      comentario = (
        <button type="button" data-escrito="" className={css.comentario} data-escreve={podeMudar(a) || undefined} aria-label={`Comentário: ${escrito}`} onClick={podeMudar(a) ? editar : ir}>
          {dentro(escrito)}
        </button>
      );
    else if (escolhida && podeMudar(a))
      comentario = (
        <button type="button" className={`${css.comentario} ${css.convite}`} onClick={editar}>
          {dentro("Comentar")}
        </button>
      );
  }

  return (
    <li
      ref={peca}
      className={css.nota}
      data-nota={a.id}
      data-acesa={escolhida || escrevendo || comMenu || undefined}
      onPointerEnter={() => foco.mudar((f) => ({ ...f, olhada: a.id }))}
      onPointerLeave={() => foco.mudar((f) => (f.olhada === a.id ? { ...f, olhada: null } : f))}
    >
      {principal}
      {comentario}
      {!escrevendo && <Mais nome="Mais opções da anotação" id={a.id} trecho={trecho} aberto={comMenu} lista={lista} />}
      {respostas.length > 0 && (
        <ul aria-label="Respostas" className={css.respostas} data-comentada={(!solta && !!escrito.trim()) || escrevendo || undefined}>
          {respostas.map((r) => (
            <DaConversa key={r.id} r={r} lista={lista} aoIr={ir} />
          ))}
        </ul>
      )}
    </li>
  );
});

const usarMenu = (lista: DaListaParaANota, id: string) => useSyncExternalStore(lista.menu.ouvir, () => lista.menu.ler()?.id === id);

/** Uma resposta. Quem tem lugar na página é a anotação que começou a conversa: o clique leva a ela. */
function DaConversa({ r, lista, aoIr }: { r: Resposta; lista: DaListaParaANota; aoIr: () => void }) {
  const comMenu = usarMenu(lista, r.id);
  return (
    <li className={css.resposta} data-nota={r.id} data-acesa={comMenu || undefined}>
      <button type="button" data-principal="" className={css.dita} aria-label={emVoz(r)} onClick={aoIr}>
        <Dita r={r} />
      </button>
      <Mais nome="Mais opções da resposta" id={r.id} trecho="" aberto={comMenu} lista={lista} />
    </li>
  );
}

function Mais({ nome, id, trecho, aberto, lista }: { nome: string; id: string; trecho: string; aberto: boolean; lista: DaListaParaANota }) {
  return (
    <button
      type="button"
      className={css.mais}
      aria-label={nome}
      aria-haspopup="menu"
      aria-expanded={aberto}
      {...lista.dica}
      onClick={(e) => {
        const ancora = e.currentTarget;
        lista.menu.mudar((m) => (m?.id === id ? null : { id, trecho, ancora }));
      }}
    >
      <Icone nome="mais" tamanho={18} />
    </button>
  );
}
