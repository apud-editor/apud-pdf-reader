import { useEffect, useRef, type RefObject } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe, useVista } from "../../leitura/comandos.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { anotar } from "./acoes.ts";
import { rascunhoDe, SEM_RASCUNHO } from "./rascunho.ts";
import css from "./Painel.module.css";

interface Props {
  leitura: Leitura;
  /** O "+ Anotar", para onde o foco volta. */
  botao: RefObject<HTMLButtonElement | null>;
}

/** A caixa do "+ Anotar". Aqui o Enter pula linha, porque uma anotação solta costuma ter mais de uma; Ctrl+Enter salva. */
export function Anotar({ leitura, botao }: Props) {
  const loja = rascunhoDe(leitura);
  const { texto, onde } = usarLoja(loja);
  const pagina = useVista(leitura, (v) => v.pagina);
  const campo = useRef<HTMLTextAreaElement>(null);
  const voltar = useRef(false);

  useEffect(() => {
    const c = campo.current!;
    c.focus({ preventScroll: true });
    c.setSelectionRange(c.value.length, c.value.length);
    const b = botao;
    return () => {
      // O botão reaparece quando a caixa sai: só então ele pode receber o foco.
      if (voltar.current) queueMicrotask(() => b.current?.focus({ preventScroll: true }));
    };
  }, [botao]);

  const fechar = (guardando: string) => {
    voltar.current = true;
    loja.mudar((r) => (guardando ? { ...r, aberto: false, texto: guardando } : SEM_RASCUNHO));
  };
  const salvar = () => {
    const limpo = texto.trim();
    if (!limpo) return campo.current?.focus();
    anotar(leitura, limpo, onde === "pdf" ? null : comandosDe(leitura).vista().pagina);
    fechar("");
  };
  const lugar = (qual: typeof onde, nome: string) => (
    <button type="button" aria-pressed={onde === qual} onClick={() => loja.mudar((r) => ({ ...r, onde: qual }))}>
      {nome}
    </button>
  );

  return (
    <div className={css.nova}>
      <textarea
        ref={campo}
        aria-label="Nova anotação"
        placeholder="Escreva uma anotação"
        rows={3}
        value={texto}
        onChange={(e) => loja.mudar((r) => ({ ...r, texto: e.target.value }))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) salvar();
          // O Esc recolhe a caixa, mas o que estava escrito espera por ela.
          else if (e.key === "Escape") fechar(texto.trim() && texto);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <div className={css.peDaNova}>
        <div role="group" aria-label="Onde fica" className={css.onde}>
          {lugar("pagina", `Página ${pagina}`)}
          {lugar("pdf", "PDF todo")}
        </div>
        <button type="button" className={css.cancelar} onClick={() => fechar("")}>
          Cancelar
        </button>
        <button type="button" className={css.salvar} onClick={salvar}>
          Salvar
        </button>
      </div>
    </div>
  );
}
